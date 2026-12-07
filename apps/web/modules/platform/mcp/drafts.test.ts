/**
 * The rest of BEAM through the Claude connector: website pages, forms, events, products and
 * figures. What customers see or book never changes by a tool call; the one live text is a
 * product's description, and a call changes nothing else of that product.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, makePerson, makeProduct, makeSession } from "@beam/db/testing";
import { makePaidOrder } from "@beam/db/testing/commerce-factories";
import type { DbHandle } from "@beam/db";
import { bookings, forms, formVersions, pageRoutes, pages, pageVersions, priceVersions, products, sessions } from "@beam/db/schema";
import { paragraphDoc } from "@beam/core/site";

process.env.APP_URL = "https://beam.test";
const jar = new Map<string, string>();
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("next/cache", () => ({ revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined), set: () => undefined, delete: () => undefined }),
  headers: () => Promise.resolve(new Headers({ "x-forwarded-for": "192.0.2.52" })),
}));

const { eq, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const pageActions = await import("@/modules/site/actions/pages");
const { publishable, slug, staffSession } = await import("@/modules/site/site-p3.fixtures");
const { createForm, lead } = await import("@/modules/forms/forms-p3.fixtures");
const { connectStaff, expectNoPerson, toolRunner } = await import("./test-helpers");

const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";
const HOUR = 3_600_000;

let h: DbHandle;
let me: Awaited<ReturnType<typeof connectStaff>>;
const needles: string[] = [];
const t = toolRunner(
  () => h.db,
  () => me.identity,
);
const no = (name: string, data: unknown) => expectNoPerson(name, data, [...needles, me.user.id, me.user.email]);
const all = (text: string) => ({ "nl-BE": `${text} nl`, "fr-BE": `${text} fr`, en: text });

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  me = await connectStaff(h.db, ["email.write", "site.edit", "forms.write", "bookings.read", "bookings.override", "pricing.write", "reports.read"], "management");
  await staffSession(h.db, jar, ["site.edit", "site.publish"]);
}, 120_000);
afterAll(async () => {
  resetRuntime();
  await h.close();
});

describe("website pages", () => {
  const text = (word: string) => [{ type: "rich_text", doc: paragraphDoc(word) }];

  async function livePage(kind: "standard" | "legal" = "standard") {
    const base = slug("live");
    const created = await pageActions.createPage({ kind, slug: base, title: { en: base }, locales: ["nl-BE", "fr-BE", "en"], ...(kind === "legal" ? { legalKey: "terms" } : {}) });
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    const saved = await pageActions.saveDraft({ pageId: created.data.pageId, versionId: created.data.versionId, ...publishable(base) });
    if (!saved.ok) throw new Error(JSON.stringify(saved.error));
    const published = await pageActions.publishVersion({ versionId: saved.data.versionId });
    if (!published.ok) throw new Error(JSON.stringify(published.error));
    return { pageId: created.data.pageId, versionId: saved.data.versionId, base };
  }
  const live = async (pageId: string) => {
    const [page] = await h.db.select().from(pages).where(eq(pages.id, pageId));
    return { status: page!.status, current: page!.currentVersionId, version: await h.db.select().from(pageVersions).where(eq(pageVersions.id, page!.currentVersionId!)), routes: await h.db.select().from(pageRoutes).where(eq(pageRoutes.pageId, pageId)) };
  };

  it("a new page is a draft without an address; what is still open comes back", async () => {
    const made = await t.run("create_page_draft", { kind: "standard", title: { en: "Rest and warmth" }, blocks: { en: text("Come and rest.") } });
    expect(made).toMatchObject({ state: "draft", languages: ["en"], editorLink: `https://beam.test/admin/site/pages/${String(made.id)}` });
    expect((made.openPoints as unknown[]).length).toBeGreaterThan(0);
    const [page] = await h.db.select().from(pages).where(eq(pages.id, String(made.id)));
    expect(page).toMatchObject({ status: "draft", currentVersionId: null, slug: "rest-and-warmth" });
    expect(await h.db.select().from(pageRoutes).where(eq(pageRoutes.pageId, page!.id))).toEqual([]);

    const read = await t.run("get_page", { pageId: made.id, locale: "en" });
    expect(read).toMatchObject({ version: "draft", title: "Rest and warmth", path: "rest-and-warmth", blocks: [{ type: "rich_text" }] });
    no("get_page", read);
    expect(await t.refused("create_page_draft", { kind: "legal", title: { en: "Terms" } })).toMatch(/Invalid arguments/);
    expect(await t.refused("create_page_draft", { kind: "standard", title: { en: "Bad" }, blocks: { en: [{ type: "script", html: "<script>" }] } })).toMatch(/describe_page_blocks/);
  });

  it("a change to a live page waits in its draft: visitors keep the version they see", async () => {
    const { pageId, base } = await livePage();
    const before = await live(pageId);
    const changed = await t.run("update_page_draft", { pageId, blocks: { en: text("A new text.") }, changeSummary: "Clearer" });
    expect(changed).toMatchObject({ id: pageId, state: "draft", languages: ["nl-BE", "fr-BE", "en"], readyToGoLive: true });
    expect(await live(pageId)).toEqual(before);
    // The languages that were not given keep what the live version says.
    expect(JSON.stringify((await t.run("get_page", { pageId, locale: "en" })).blocks)).toContain("A new text.");
    expect(JSON.stringify((await t.run("get_page", { pageId, locale: "nl-BE" })).blocks)).toContain("Welkom bij BEAM.");
    expect(JSON.stringify((await t.run("get_page", { pageId, locale: "en", version: "live" })).blocks)).not.toContain("A new text.");
    expect((await t.run("list_pages", { q: base })).pages).toMatchObject([{ id: pageId, isLive: true, hasDraft: true }]);

    // With a date to go live, a change would reach visitors unseen.
    await h.db.update(pageVersions).set({ scheduledPublishAt: new Date(Date.now() + HOUR) }).where(eq(pageVersions.state, "draft"));
    expect(await t.refused("update_page_draft", { pageId, title: { en: "Again" } })).toMatch(/date to go live/);
    await h.db.update(pageVersions).set({ scheduledPublishAt: null }).where(eq(pageVersions.state, "draft"));
  });

  it("legal pages and invented testimonials are refused", async () => {
    const legal = await livePage("legal");
    expect(await t.refused("update_page_draft", { pageId: legal.pageId, title: { en: "New terms" } })).toMatch(/legal page/);
    const { pageId } = await livePage();
    const quote = { type: "testimonial", quote: "Best week of my life", authorName: "Somebody", consentConfirmed: true };
    expect(await t.refused("update_page_draft", { pageId, blocks: { en: [quote] } })).toMatch(/testimonial|describe_page_blocks/);
    expect(await t.refused("update_page_draft", { pageId: UNKNOWN, title: { en: "x" } })).toMatch(/^Not found/);
  });
});

describe("forms", () => {
  it("a new form is a draft nobody can open, and it builds on what was read", async () => {
    const made = await t.run("create_form_draft", { name: all("Feedback"), slug: "mcp-feedback", kind: "lead", locales: ["nl-BE", "fr-BE", "en"], template: "lead" });
    const [row] = await h.db.select().from(forms).where(eq(forms.id, String(made.id)));
    expect(row).toMatchObject({ status: "draft", currentVersionId: null });
    const read = await t.run("get_form", { formId: made.id });
    expect(read).toMatchObject({ version: "draft", contentHash: made.contentHash, status: "draft" });

    const definition = { ...(read.definition as Record<string, unknown>), title: all("How was it?") };
    const changed = await t.run("update_form_draft", { formId: made.id, contentHash: made.contentHash, definition });
    expect(changed.contentHash).not.toBe(made.contentHash);
    // The hash of before that change: somebody else's work would be lost.
    expect(await t.refused("update_form_draft", { formId: made.id, contentHash: made.contentHash, definition })).toMatch(/changed since you read it/);
    expect(await t.refused("update_form_draft", { formId: made.id, contentHash: changed.contentHash, definition: { fields: {} } })).toMatch(/describe_form_fields/);
    expect(await t.refused("create_form_draft", { name: all("Again"), slug: "mcp-feedback", kind: "lead", locales: ["en"] })).toMatch(/already in use/);
  });

  it("a change to a live form waits in a draft version", async () => {
    const f = await createForm(h.db, lead());
    const before = await h.db.select().from(formVersions).where(eq(formVersions.id, f.versionId));
    const read = await t.run("get_form", { formId: f.formId });
    expect(read).toMatchObject({ status: "published", version: "live", hasDraft: false, last7Days: { views: null, started: null, completed: null } });
    const changed = await t.run("update_form_draft", { formId: f.formId, contentHash: read.contentHash, definition: { ...(read.definition as object), title: all("New title") } });
    expect(changed).toMatchObject({ id: f.formId, state: "draft" });
    expect(await h.db.select().from(formVersions).where(eq(formVersions.id, f.versionId))).toEqual(before);
    expect((await h.db.select().from(forms).where(eq(forms.id, f.formId)))[0]).toMatchObject({ status: "published", currentVersionId: f.versionId });
    expect((await t.run("get_form", { formId: f.formId, version: "live" })).definition).toEqual(read.definition);
  });
});

describe("events", () => {
  const event = { title: all("Gong evening"), eventCategory: "concert", startsAt: "2027-03-14T19:30", endsAt: "2027-03-14T21:00", capacitySeats: 20 };
  const row = async (id: unknown) => (await h.db.select().from(sessions).where(eq(sessions.id, String(id))))[0]!;

  it("a new event is not published, has no price and cannot be booked; its content can still change", async () => {
    const made = await t.run("create_event_draft", event);
    // Half past seven in Brussels, in winter time.
    expect(await row(made.id)).toMatchObject({ kind: "event", publishedAt: null, productId: null, creditKind: null, isMemberOnly: false, startsAt: new Date("2027-03-14T18:30:00Z") });
    expect(await t.run("get_session", { sessionId: made.id })).toMatchObject({ isEditableDraft: true, hasPrice: false, capacity: 20, booked: 0, available: 20 });

    await t.run("update_event_draft", { sessionId: made.id, title: { en: "Gong night" }, startsAt: "2027-04-14T20:00" });
    expect(await row(made.id)).toMatchObject({ title: { en: "Gong night", "nl-BE": "Gong evening nl" }, startsAt: new Date("2027-04-14T18:00:00Z"), endsAt: new Date("2027-04-14T19:30:00Z"), publishedAt: null });
    expect(await t.refused("create_event_draft", { ...event, startsAt: "2027-02-31T10:00", endsAt: "2027-02-31T11:00" })).toMatch(/invalid_date/);
    expect(await t.refused("create_event_draft", { ...event, endsAt: "2027-03-14T19:00" })).toMatch(/after_start/);
    expect(await t.refused("create_event_draft", { ...event, imageFileId: UNKNOWN })).toMatch(/not in BEAM's library/);
    for (const extra of [{ priceCents: 1000 }, { publishedAt: "2027-01-01" }, { creditCost: 1 }, { productId: UNKNOWN }]) expect(await t.refused("create_event_draft", { ...event, ...extra })).toMatch(/Invalid arguments/);
  });

  it("refuses an event that is published, cancelled or booked, and a day session", async () => {
    const person = await makePerson(h.db, { firstName: "Zzguest", lastName: "Zzbooked", email: "zzguest@example.com" });
    needles.push(person.id, "Zzguest", "Zzbooked", "zzguest@example.com");
    const published = await makeSession(h.db, { kind: "event", publishedAt: new Date() });
    const cancelled = await makeSession(h.db, { kind: "event", status: "cancelled", cancelledAt: new Date(), cancelReason: "test" });
    const booked = await makeSession(h.db, { kind: "event" });
    const day = await makeSession(h.db);
    await h.db.insert(bookings).values({ sessionId: booked.id, personId: person.id, status: "confirmed", paidWith: "free", source: "portal" });
    for (const s of [published, cancelled, booked, day]) {
      const before = await row(s.id);
      expect(await t.refused("update_event_draft", { sessionId: s.id, title: { en: "Changed" } })).toMatch(/only an event that is not published/);
      expect(await row(s.id)).toEqual(before);
      const read = await t.run("get_session", { sessionId: s.id });
      expect(read).toMatchObject({ isEditableDraft: false });
      no("get_session", read);
    }
    const list = await t.run("list_sessions");
    expect(list.sessions).toEqual(expect.arrayContaining([expect.objectContaining({ id: booked.id, booked: 1, capacity: 10, available: 9, isPublished: false })]));
    no("list_sessions", list);
  });
});

describe("products", () => {
  it("changes the description and nothing else", async () => {
    const product = await makeProduct(h.db, { priceCents: 22_000, description: all("Old") });
    const snapshot = async () => {
      const [{ description, updatedAt: _updatedAt, ...rest }] = (await h.db.select().from(products).where(eq(products.id, product.id))) as [typeof products.$inferSelect];
      return { description, rest, prices: await h.db.select().from(priceVersions).where(eq(priceVersions.productId, product.id)) };
    };
    const before = await snapshot();
    expect(await t.run("get_product", { productId: product.id })).toMatchObject({ id: product.id, description: all("Old"), prices: [{ audience: "public", cents: 22_000 }] });
    expect(await t.run("update_product_description", { productId: product.id, description: { en: "Five days of rest" } })).toMatchObject({ id: product.id, shownAtOnce: true });
    const after = await snapshot();
    expect(after).toEqual({ ...before, description: { ...all("Old"), en: "Five days of rest" } });
    for (const extra of [{ name: { en: "x" } }, { priceCents: 1 }, { vatRatePct: "0" }, { isActive: false }, { stock: 5 }]) expect(await t.refused("update_product_description", { productId: product.id, description: { en: "x" }, ...extra })).toMatch(/Invalid arguments/);
    // Selling opens the catalogue, not its texts.
    const seller = await connectStaff(h.db, ["email.write", "commerce.sell"], "sales");
    expect(await t.run("list_products", {}, seller.identity)).toHaveProperty("products");
    expect(await t.raw("update_product_description", { productId: product.id, description: { en: "x" } }, seller.identity)).toBeNull();
  });
});

describe("figures", () => {
  const order = async (paidAt: string, kind: "item" | "package" | "voucher", cents: number) => {
    const person = await makePerson(h.db, { isTester: false });
    needles.push(person.id);
    await makePaidOrder(h.db, { personId: person.id, lines: [{ productKind: kind, unitAmountCents: cents }], order: { paidAt: new Date(paidAt) } });
  };
  type Figures = { revenue: { orders: number | null; netCents?: number; byKind?: unknown[] }; sessions: Record<string, unknown>; newsletters: Record<string, unknown> };

  it("gives totals, no amounts for a handful of orders, and no split that singles a few out", async () => {
    for (let i = 0; i < 4; i += 1) await order("2022-05-10T10:00:00Z", "item", 1000);
    const few = (await t.run("get_figures", { period: "month", date: "2022-05-20" })) as Figures;
    expect(few.revenue).toEqual({ orders: null, note: expect.stringMatching(/Fewer than 5/) as string });

    for (let i = 0; i < 8; i += 1) await order("2022-07-10T10:00:00Z", "item", 1000);
    for (let i = 0; i < 6; i += 1) await order("2022-07-10T10:00:00Z", "package", 20_000);
    await order("2022-07-11T10:00:00Z", "voucher", 7777);
    const month = (await t.run("get_figures", { period: "month", date: "2022-07-20" })) as Figures;
    expect(month.revenue).toMatchObject({ orders: 15, netCents: 135_777 });
    // One voucher: shown apart, or left out of a full list, it would be that customer's amount.
    expect(month.revenue.byKind).toEqual([
      { name: "item", orders: 8, amountCents: 8000 },
      { name: "other", orders: 7, amountCents: 127_777 },
    ]);
    expect(JSON.stringify(month)).not.toContain("7777,");
    expect(month.newsletters).toEqual({ campaigns: 0, recipients: 0 });
    no("get_figures", month);
    const viewer = await connectStaff(h.db, ["email.write", "bookings.read"], "reception");
    expect(await t.raw("get_figures", { period: "month" }, viewer.identity)).toBeNull();
  });
});
