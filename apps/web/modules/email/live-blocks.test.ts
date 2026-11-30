/**
 * The two live-data blocks on the server: `resolveUpcoming` (the rule of an `upcoming` block),
 * commerce's `listPromotionOptions` (the code of a `promotion` block), `resolveCardsFor` (what
 * previews and publish compile with) and the send-time recompile: a stored version with either
 * block is compiled again when it is sent, so the list shows what is really coming then and a
 * code that ended is left out. A version without them keeps the html compiled at publish.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, makeSession, makeUser } from "@beam/db/testing";
import type { DbHandle, Tx } from "@beam/db";
import { emailTemplateVersions, promotions, sessions } from "@beam/db/schema";
import type { Block, BlockDocument } from "@beam/core/email";
import { LOCALES } from "@beam/core/i18n";
import { eq } from "@/lib/ctx";
import { createFakeIntegrations, makeCtx, makeJobCtx, resetRuntime, type FakeIntegrations } from "@/lib/testing";
import { listPromotionOptions } from "@/modules/commerce/api";
import { seedTemplate, sendTransactional } from "./api";
import { completeCompany, personWith, resetEmailTables } from "./email-p3.fixtures";
import { sendEmailMessage } from "./jobs";
import { resolveUpcoming } from "./server/content-library";
import { needsLiveCards, resolveCardsFor } from "./server/preview";

// webinar's api in the shape of its contract; no `importOriginal` (webinar's api imports email's).
const DAY = 86_400_000;
const W1 = "44444444-4444-4444-8444-444444444441";
const W2 = "44444444-4444-4444-8444-444444444442";
vi.mock("@/modules/webinar/api", () => {
  const all = [
    { webinarId: "44444444-4444-4444-8444-444444444441", title: "Sleep better", startsAt: new Date(Date.now() + 2 * 86_400_000) },
    { webinarId: "44444444-4444-4444-8444-444444444442", title: "Breathe", startsAt: new Date(Date.now() + 40 * 86_400_000) },
  ];
  return {
    listWebinarOptions: vi.fn(() => Promise.resolve(all)),
    getWebinarCards: vi.fn((_tx: unknown, ids: string[], locale: string) =>
      Promise.resolve(all.filter((w) => ids.includes(w.webinarId)).map((w) => ({ id: w.webinarId, title: `${w.title} (${locale})`, startsAt: w.startsAt, landingUrl: `https://beam.be/${locale}/webinars/${w.webinarId}` }))),
    ),
  };
});

let h: DbHandle;
let fakes: FakeIntegrations;
let userId: string;
let n = 0;
const uniq = () => `${++n}${Date.now().toString(36)}`.toUpperCase();
const at = (days: number) => new Date(Date.now() + days * DAY);
const titled = (en: string) => ({ "nl-BE": `${en} nl`, "fr-BE": `${en} fr`, en });

beforeAll(async () => {
  h = await createTestDb();
  await completeCompany(h.db);
  userId = (await makeUser(h.db, { roleKey: "marketing" })).id;
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});
beforeEach(async () => {
  await resetEmailTables(h.db);
  await h.db.delete(sessions);
  fakes = createFakeIntegrations();
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("EMAIL_SINK", "");
  vi.stubEnv("INTEGRATIONS", "fake");
  vi.stubEnv("APP_URL", "https://beam.be");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const session = (title: string, kind: "event" | "day" | "night", days: number, extra: Partial<typeof sessions.$inferInsert> = {}) =>
  makeSession(h.db, { kind, startsAt: at(days), publishedAt: at(-5), title: titled(title), ...extra });

async function promotion(code: string, extra: Partial<typeof promotions.$inferInsert> = {}) {
  const [row] = await h.db
    .insert(promotions)
    .values({ code, name: titled(`${code} name`), kind: "percent", value: 10, startsAt: at(-1), createdByUserId: userId, ...extra })
    .returning();
  return row!;
}

describe("resolveUpcoming: the rule of an upcoming list", () => {
  it("lists the next `count` of one kind, soonest first, without started, full or unpublished sessions", async () => {
    await session("Started", "event", -0.01);
    const closed = await session("Closed", "event", 1, { status: "closed" });
    await session("Unpublished", "event", 1.5, { publishedAt: null });
    const a = await session("Concert", "event", 2);
    const b = await session("Lecture", "event", 3);
    await session("Fourth", "event", 4);
    await session("A day", "day", 1);
    const rows = await resolveUpcoming(h.db, { locale: "en", kind: "events", count: 2 });
    expect(rows.map((r) => r.title)).toEqual(["Concert", "Lecture"]);
    expect(rows[0]).toMatchObject({ id: a.id, startsAt: a.startsAt });
    expect(rows.map((r) => r.id)).not.toContain(closed.id);
    // Where the single event card links: the event page, or the booking page when the site has none.
    expect(rows[1]!.url).toMatch(/^https?:\/\//);
    expect(rows[1]!.url).toContain(b.id);
    expect((await resolveUpcoming(h.db, { locale: "nl-BE", kind: "events", count: 1 }))[0]!.title).toBe("Concert nl");
  });

  it("keeps day and night sessions apart, honours the window and gives nothing when nothing matches", async () => {
    const day = await session("Day", "day", 1);
    await session("Night", "night", 2);
    await session("Later day", "day", 20);
    expect((await resolveUpcoming(h.db, { locale: "en", kind: "day_sessions", count: 6 })).map((r) => r.title)).toEqual(["Day", "Later day"]);
    expect((await resolveUpcoming(h.db, { locale: "en", kind: "day_sessions", count: 6, withinDays: 7 })).map((r) => r.title)).toEqual(["Day"]);
    expect((await resolveUpcoming(h.db, { locale: "en", kind: "night_sessions", count: 6 })).map((r) => r.title)).toEqual(["Night"]);
    expect(await resolveUpcoming(h.db, { locale: "en", kind: "events", count: 3 })).toEqual([]);
    // A day session has no event page: the button leads to its booking page.
    expect((await resolveUpcoming(h.db, { locale: "en", kind: "day_sessions", count: 1 }))[0]!.url).toBe(`https://beam.be/en/account/book/${day.id}`);
  });

  it("lists webinars by their landing page", async () => {
    expect(await resolveUpcoming(h.db, { locale: "fr-BE", kind: "webinars", count: 6, withinDays: 30 })).toEqual([
      { id: W1, title: "Sleep better (fr-BE)", startsAt: expect.any(Date), url: `https://beam.be/fr-BE/webinars/${W1}` },
    ]);
    expect((await resolveUpcoming(h.db, { locale: "en", kind: "webinars", count: 6 })).map((r) => r.id)).toEqual([W1, W2]);
  });
});

describe("listPromotionOptions: the codes a promotion block can show", () => {
  it("offers only codes that can be used now, and with ids exactly those that can", async () => {
    const live = await promotion(`LIVE${uniq()}`, { endsAt: at(10) });
    const open = await promotion(`OPEN${uniq()}`);
    const off = await promotion(`OFF${uniq()}`, { isActive: false });
    const ended = await promotion(`ENDED${uniq()}`, { endsAt: at(-0.1) });
    const future = await promotion(`SOON${uniq()}`, { startsAt: at(1) });
    const used = await promotion(`USED${uniq()}`, { maxUses: 1, usesCount: 1 });
    await promotion(null as never);
    const now = new Date();
    const listed = (await listPromotionOptions(h.db, { locale: "en", now, limit: 100 })).map((p) => p.promotionId);
    expect(listed).toEqual(expect.arrayContaining([live.id, open.id]));
    for (const p of [off, ended, future, used]) expect(listed).not.toContain(p.id);
    // The one that ends first comes first; the name is in the asked language.
    expect(listed.indexOf(live.id)).toBeLessThan(listed.indexOf(open.id));
    const byIds = await listPromotionOptions(h.db, { locale: "nl-BE", now, limit: 100, ids: [live.id, off.id, ended.id] });
    expect(byIds).toEqual([{ promotionId: live.id, code: live.code, name: `${live.code} name nl`, kind: "percent", value: 10, endsAt: live.endsAt }]);
    expect(await listPromotionOptions(h.db, { locale: "en", now, limit: 100, ids: [] })).toEqual([]);
    expect((await listPromotionOptions(h.db, { locale: "en", now, limit: 100, q: live.code!.slice(0, 6).toLowerCase() })).map((p) => p.promotionId)).toContain(live.id);
  });
});

describe("resolveCardsFor: what previews and publish compile with", () => {
  it("fills the rows of every upcoming block and the promotions that can be used", async () => {
    await session("Concert", "event", 2);
    const live = await promotion(`CARD${uniq()}`, { endsAt: at(10) });
    const off = await promotion(`GONE${uniq()}`, { isActive: false });
    const cards = await resolveCardsFor(h.db, "en")({ productIds: [], sessionIds: [], webinarIds: [], upcoming: [{ blockId: "up00000001", kind: "events", count: 3 }], promotionIds: [live.id, off.id] });
    expect(cards.upcoming?.up00000001?.map((r) => r.title)).toEqual(["Concert"]);
    expect(cards.promotions).toEqual({ [live.id]: { id: live.id, code: live.code, endsAt: live.endsAt } });
  });
});

describe("send time: a version with a live block is compiled again", () => {
  const CTA = "Reserve your place";
  const docWith = (blocks: Block[]): BlockDocument => ({
    schemaVersion: 1,
    locales: Object.fromEntries(LOCALES.map((l) => [l, [{ id: "tx00000001", type: "text", markdown: `This month at BEAM (${l}).` }, ...blocks]])),
  });

  async function sendWith(document: BlockDocument) {
    const slug = `live.blocks_${uniq().toLowerCase()}`;
    const { templateId } = await seedTemplate(h.db as unknown as Tx, { slug, name: slug, kind: "transactional", purpose: null, subject: Object.fromEntries(LOCALES.map((l) => [l, `News ${l}`])), preheader: Object.fromEntries(LOCALES.map((l) => [l, `News ${l}`])), document });
    // As if publish had compiled it long ago.
    const [v] = await h.db.select({ id: emailTemplateVersions.id }).from(emailTemplateVersions).where(eq(emailTemplateVersions.templateId, templateId));
    const stale = Object.fromEntries(LOCALES.map((l) => [l, { default: "<html><body>STALE PRECOMPILED</body></html>" }]));
    await h.db.update(emailTemplateVersions).set({ htmlByLocale: stale, textByLocale: Object.fromEntries(LOCALES.map((l) => [l, { default: "STALE PRECOMPILED" }])) }).where(eq(emailTemplateVersions.id, v!.id));
    const p = await personWith(h.db);
    const { emailMessageId } = await sendTransactional(makeCtx(h.db), { template: slug, personId: p.id, locale: "en", data: {}, key: `live:${uniq()}` });
    await sendEmailMessage(makeJobCtx(h.db, "email.send", { integrations: fakes }), { emailMessageId, template: slug });
    return fakes.resend.sent.find((m) => m.to === p.email || (Array.isArray(m.to) && m.to.includes(p.email!)));
  }

  it("the upcoming list shows what is coming at the moment of sending, not at publish", async () => {
    const doc = docWith([{ id: "up00000001", type: "upcoming", kind: "events", count: 3, ctaLabel: CTA }]);
    expect(needsLiveCards(doc, "en")).toBe(true);
    // Planned after the version was stored: the send still finds it.
    await session("Planned after publish", "event", 3);
    const out = await sendWith(doc);
    expect(out?.html).not.toContain("STALE PRECOMPILED");
    expect(out?.html).toContain("Planned after publish");
    expect(out?.html).toContain(CTA);
    expect(out?.text).toContain("Planned after publish");
  });

  it("a promotion that ended before the send is left out; the rest of the email goes", async () => {
    const promo = await promotion(`LATE${uniq()}`, { endsAt: at(5) });
    const doc = docWith([{ id: "pr00000001", type: "promotion", promotionId: promo.id, text: "Ten percent off." }]);
    await h.db.update(promotions).set({ isActive: false }).where(eq(promotions.id, promo.id));
    const out = await sendWith(doc);
    expect(out?.html).not.toContain("STALE PRECOMPILED");
    expect(out?.html).toContain("This month at BEAM (en).");
    expect(out?.html).not.toContain(promo.code!);
    expect(out?.html).not.toContain("Ten percent off.");
  });

  it("a version without either block keeps the html compiled at publish", async () => {
    const doc = docWith([]);
    expect(needsLiveCards(doc, "en")).toBe(false);
    expect((await sendWith(doc))?.html).toContain("STALE PRECOMPILED");
  });
});
