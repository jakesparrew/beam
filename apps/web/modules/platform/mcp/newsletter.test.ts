/**
 * The newsletter tools of the Claude connector: platform content, drafts, the preview and the
 * test mail to oneself. Per tool: the happy path, the permission, refusals a model can act on and
 * no person in a result. And the owner's rules: a draft is never published, a published version
 * and a system template are never written, and the test mail goes to the staff member only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, makeProduct, makeSession, makeUser } from "@beam/db/testing";
import { makeWebinar } from "@beam/db/testing/webinar-factories";
import type { DbHandle } from "@beam/db";
import { auditLog, campaigns, emailMessages, emailTemplates, emailTemplateVersions, jobs } from "@beam/db/schema";
import { insertSystemTemplate } from "@beam/db/seed/email";
import { BLOCK_ID_PATTERN } from "@beam/core/email";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));

const { and, eq, isNull, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { completeCompany, COMPANY } = await import("@/modules/email/email-p3.fixtures");
const { campaignRow, publishedTemplate } = await import("@/modules/email/email-p6.fixtures");
const { connectStaff, expectNoPerson, keysOf, toolRunner } = await import("./test-helpers");
const { describeTool, mayUse } = await import("./registry");
const { TOOLS } = await import("./tools");

const NEWSLETTER_TOOLS = ["search_content", "create_newsletter_draft", "update_newsletter_draft", "preview_newsletter", "send_test_to_me"];
const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";
const HOUR = 3_600_000;
const LOCALES = ["nl-BE", "fr-BE", "en"] as const;

let h: DbHandle;
let me: Awaited<ReturnType<typeof connectStaff>>;
const id: Record<string, string> = {};
const t = toolRunner(
  () => h.db,
  () => me.identity,
);
const no = (name: string, data: unknown) => expectNoPerson(name, data, [me.user.id, me.user.email]);

/** A block list as a model writes it: no ids. */
const blocks = (word: string) => [
  { type: "heading", level: 1, text: `${word} news` },
  { type: "text", markdown: `Hello {{first_name|friend}}, this is the ${word} edition.` },
  { type: "button", label: `Read the ${word} programme`, href: "https://beam.be/en/events", style: "primary" },
];
const allLocales = <T>(value: (locale: string) => T) => Object.fromEntries(LOCALES.map((l) => [l, value(l)]));
const fullDraft = (name: string) => ({
  name,
  purpose: "newsletter",
  subject: allLocales((l) => `Subject ${l}`),
  preheader: allLocales((l) => `Preheader ${l}`),
  document: { locales: allLocales((l) => blocks(l)) },
});

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  await completeCompany(h.db);
  me = await connectStaff(h.db, ["email.write", "persons.read"]);
  const soon = (hours: number) => new Date(Date.now() + hours * HOUR);
  id.concert = (await makeSession(h.db, { publishedAt: soon(-48), kind: "event", startsAt: soon(48), title: { "nl-BE": "Klankconcert", "fr-BE": "Concert sonore", en: "Sound concert" } })).id;
  id.started = (await makeSession(h.db, { publishedAt: soon(-48), kind: "event", startsAt: soon(-1) })).id;
  id.pack = (await makeProduct(h.db, { kind: "package", priceCents: 22000, isShopVisible: true })).id;
  id.webinar = (await makeWebinar(h.db, { startsAt: soon(72) }, { published: true })).id;
  id.published = await publishedTemplate(h.db);
  id.system = (await insertSystemTemplate(h.db, { slug: "platform.magic_link", name: "Platform: magic link", copy: {}, subject: allLocales((l) => `Sign in ${l}`) })).templateId;
}, 120_000);
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const templateRow = async (templateId: string) => (await h.db.select().from(emailTemplates).where(eq(emailTemplates.id, templateId)))[0]!;
const versionsOf = (templateId: string) => h.db.select().from(emailTemplateVersions).where(eq(emailTemplateVersions.templateId, templateId)).orderBy(emailTemplateVersions.version);
const draftOf = async (templateId: string) => (await h.db.select().from(emailTemplateVersions).where(and(eq(emailTemplateVersions.templateId, templateId), isNull(emailTemplateVersions.publishedAt))))[0];
const templateCount = async () => (await h.db.select({ id: emailTemplates.id }).from(emailTemplates)).length;
const testMails = () => h.db.select().from(emailMessages);

describe("permissions", () => {
  it("without email.write no newsletter tool is listed or callable", async () => {
    const viewer = await connectStaff(h.db, ["persons.read", "reports.read"], "finance");
    const listed = TOOLS.filter((tool) => mayUse(viewer.identity.actor, tool)).map((tool) => tool.name);
    const before = await templateCount();
    for (const name of NEWSLETTER_TOOLS) {
      expect(listed, name).not.toContain(name);
      expect(await t.raw(name, { ...fullDraft("No"), templateId: id.published, locale: "en", locales: ["en"] }, viewer.identity), name).toBeNull();
    }
    expect(await templateCount()).toBe(before);
    expect(await testMails()).toHaveLength(0);
  });

  it("the hints: reads read, drafts write without destroying, and only the test mail leaves BEAM", () => {
    const hints = Object.fromEntries(TOOLS.filter((tool) => NEWSLETTER_TOOLS.includes(tool.name)).map((tool) => [tool.name, describeTool(tool).annotations]));
    expect(hints.search_content).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    expect(hints.preview_newsletter).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    expect(hints.create_newsletter_draft).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: false });
    expect(hints.update_newsletter_draft).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: false });
    expect(hints.send_test_to_me).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: true });
  });
});

describe("search_content", () => {
  it("upcoming events, products and webinars with the id a block needs, in the language asked", async () => {
    const data = await t.run("search_content", { locale: "en" });
    const items = data.items as { block: string; group: string; id: string; title: string; startsAt: string | null; priceCents: number | null }[];
    expect(items.map((x) => x.id)).toEqual(expect.arrayContaining([id.concert, id.pack, id.webinar]));
    expect(items.map((x) => x.id)).not.toContain(id.started);
    expect(items.find((x) => x.id === id.concert)).toMatchObject({ block: "event", group: "events", title: "Sound concert", priceCents: null });
    expect(items.find((x) => x.id === id.pack)).toMatchObject({ block: "product", group: "packages", startsAt: null, priceCents: 22000 });
    expect(items.find((x) => x.id === id.webinar)).toMatchObject({ block: "webinar", group: "webinars" });
    expect(Object.keys(items[0]!).sort()).toEqual(["block", "group", "id", "priceCents", "startsAt", "title"]);
    expect(Object.keys(data.howToUse as object).sort()).toEqual(["event", "product", "webinar"]);
    no("search_content", data);

    // The staff member's language when none is asked; search and kind narrow on the server.
    expect((await t.run("search_content")).locale).toBe("nl-BE");
    expect(((await t.run("search_content", { locale: "fr-BE", q: "sonore" })).items as { id: string }[]).map((x) => x.id)).toEqual([id.concert]);
    expect(new Set(((await t.run("search_content", { kind: "product" })).items as { block: string }[]).map((x) => x.block))).toEqual(new Set(["product"]));
    expect(await t.refused("search_content", { kind: "person" })).toMatch(/Invalid arguments/);
  });

  it("shows a few per group and says how many more there are", async () => {
    for (let i = 0; i < 14; i++) await makeSession(h.db, { publishedAt: new Date(Date.now() - HOUR), kind: "event", startsAt: new Date(Date.now() + (100 + i) * HOUR) });
    const data = await t.run("search_content", { kind: "event", limit: 5 });
    expect((data.items as { group: string }[]).filter((x) => x.group === "events")).toHaveLength(5);
    expect(data.cut).toEqual([expect.stringMatching(/^events: 10 more found/)]);
    expect(await t.run("search_content", { kind: "event", limit: 50 })).not.toHaveProperty("cut");
  });
});

describe("create_newsletter_draft", () => {
  it("creates a marketing template with a draft in every language, ids generated, never published", async () => {
    const data = await t.run("create_newsletter_draft", fullDraft("March newsletter"));
    expect(data).toMatchObject({ name: "March newsletter", purpose: "newsletter", status: "draft", unknownTokens: [], readyToPublish: true });
    expect(data.languages).toEqual(LOCALES.map((locale) => ({ locale, complete: true, missing: [] })));
    expect(data.editorLink).toBe(`https://beam.test/admin/templates/${String(data.id)}`);
    expect(String(data.next)).toMatch(/staff member publishes or schedules in BEAM/);
    no("create_newsletter_draft", data);

    const template = await templateRow(String(data.id));
    expect(template).toMatchObject({ name: "March newsletter", kind: "marketing", purpose: "newsletter", status: "draft", isSystem: false, currentVersionId: null, createdByUserId: me.user.id });
    const versions = await versionsOf(template.id);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ version: 1, publishedAt: null, htmlByLocale: null, subject: { en: "Subject en" }, preheader: { "fr-BE": "Preheader fr-BE" } });
    const saved = versions[0]!.document!.locales;
    for (const locale of LOCALES) {
      expect(saved[locale]!.map((b) => b.type)).toEqual(["heading", "text", "button"]);
      for (const b of saved[locale]!) expect(b.id).toMatch(BLOCK_ID_PATTERN);
    }
    // Audited as the staff member, like "New template" in the back-office.
    const [audit] = await h.db.select().from(auditLog).where(eq(auditLog.entityId, template.id));
    expect(audit).toMatchObject({ action: "email.template_create", actor: { kind: "staff", id: me.user.id } });
    // The draft reads back through get_template.
    expect(await t.run("get_template", { templateId: template.id })).toMatchObject({ status: "draft", current: null, draft: { version: 1, subject: { en: "Subject en" } } });
  });

  it("reports what is missing per language, unknown tokens and accessibility warnings; none of them blocks a draft", async () => {
    const data = await t.run("create_newsletter_draft", {
      name: "Half done",
      purpose: "events",
      subject: { "nl-BE": "Alleen Nederlands" },
      document: {
        locales: {
          "nl-BE": [
            { type: "heading", level: 3, text: "Dag {{voornaam}}" },
            { type: "button", label: "Klik hier", href: "https://beam.be/nl", style: "primary" },
          ],
        },
      },
    });
    expect(data).toMatchObject({ status: "draft", readyToPublish: false, unknownTokens: ["voornaam"] });
    const languages = Object.fromEntries((data.languages as { locale: string; complete: boolean; missing: string[] }[]).map((l) => [l.locale, l]));
    expect(languages["nl-BE"]).toMatchObject({ complete: false, missing: ["preheader"] });
    expect(languages["fr-BE"]).toMatchObject({ complete: false, missing: ["subject", "preheader", "document"] });
    expect((data.warnings as { code: string; locale: string }[]).map((w) => `${w.locale}:${w.code}`)).toEqual(expect.arrayContaining(["nl-BE:vague_link_text", "nl-BE:heading_order"]));
    expect((await templateRow(String(data.id))).status).toBe("draft");
  });

  it("refuses a document the editor would refuse, with the place of each problem, and saves nothing", async () => {
    const before = await templateCount();
    const bad = await t.refused("create_newsletter_draft", {
      ...fullDraft("Bad"),
      document: {
        locales: {
          en: [
            { type: "heading", level: 1, text: "Fine" },
            { type: "button", label: "Go", href: "http://insecure.example", style: "primary" },
            { type: "carousel", slides: [] },
            { type: "columns", columns: [{ width: 60, blocks: [] }, { width: 60, blocks: [] }] },
          ],
        },
      },
    });
    expect(bad).toMatch(/describe_email_blocks/);
    expect(bad).toMatch(/- locales\.en\.1: button href must start with https:\/\/ or a token/);
    expect(bad).toMatch(/- locales\.en\.2: unknown block type carousel/);
    expect(bad).toMatch(/- locales\.en\.3: column widths sum to 120, not 100/);
    expect(await t.refused("create_newsletter_draft", { ...fullDraft("Bad"), purpose: "spam" })).toMatch(/Invalid arguments/);
    expect(await t.refused("create_newsletter_draft", { ...fullDraft("Bad"), publish: true })).toMatch(/Invalid arguments/);
    expect(await t.refused("create_newsletter_draft", { ...fullDraft("Bad"), document: { locales: { de: [] } } })).toMatch(/Invalid arguments/);
    expect(await templateCount()).toBe(before);
  });
});

describe("update_newsletter_draft", () => {
  it("replaces the languages given and keeps the others", async () => {
    const created = await t.run("create_newsletter_draft", fullDraft("To edit"));
    const templateId = String(created.id);
    const before = (await draftOf(templateId))!;
    const data = await t.run("update_newsletter_draft", { templateId, subject: { en: "A better subject" }, document: { locales: { en: [{ type: "text", markdown: "Only this now." }] } } });
    expect(data).toMatchObject({ id: templateId, status: "draft", readyToPublish: true });
    const after = (await draftOf(templateId))!;
    expect(after.id).toBe(before.id);
    expect(after.subject).toEqual({ ...before.subject, en: "A better subject" });
    expect(after.preheader).toEqual(before.preheader);
    expect(after.document!.locales["nl-BE"]).toEqual(before.document!.locales["nl-BE"]);
    expect(after.document!.locales.en!.map((b) => b.type)).toEqual(["text"]);
    expect(await versionsOf(templateId)).toHaveLength(1);
    no("update_newsletter_draft", data);
  });

  it("never alters a published version: the change goes into a draft, and the template stays published", async () => {
    const published = await templateRow(id.published!);
    const [current] = await versionsOf(id.published!);
    expect(current!.publishedAt).not.toBeNull();

    const first = await t.run("update_newsletter_draft", { templateId: id.published, subject: { en: "Changed by Claude" } });
    expect(first).toMatchObject({ status: "draft" });
    await t.run("update_newsletter_draft", { templateId: id.published, document: { locales: { "fr-BE": blocks("deuxième") } } });

    const versions = await versionsOf(id.published!);
    expect(versions).toHaveLength(2);
    // The published row is byte for byte what it was.
    expect(versions[0]).toEqual(current);
    expect(versions[1]).toMatchObject({ version: 2, publishedAt: null, htmlByLocale: null, subject: { ...current!.subject, en: "Changed by Claude" } });
    expect(versions[1]!.document!.locales["nl-BE"]).toEqual(current!.document!.locales["nl-BE"]);
    expect(versions[1]!.document!.locales["fr-BE"]!.map((b) => b.type)).toEqual(["heading", "text", "button"]);
    expect(await templateRow(id.published!)).toMatchObject({ status: "published", currentVersionId: published.currentVersionId });
    // What customers get is still the published version.
    expect(await t.run("get_template", { templateId: id.published, version: "current", locale: "en" })).toMatchObject({ current: { version: 1, subject: { en: current!.subject.en } } });
  });

  it("refuses system mails built in code, archived templates, unknown ids and an empty change", async () => {
    const [system] = await versionsOf(id.system!);
    expect(await t.refused("update_newsletter_draft", { templateId: id.system, subject: { en: "Hacked" } })).toMatch(/system mail built in code/);
    expect(await t.refused("update_newsletter_draft", { templateId: id.system, document: { locales: { en: blocks("x") } } })).toMatch(/system mail built in code/);
    expect(await versionsOf(id.system!)).toEqual([system]);

    const created = await t.run("create_newsletter_draft", fullDraft("Soon archived"));
    await h.db.update(emailTemplates).set({ status: "archived" }).where(eq(emailTemplates.id, String(created.id)));
    expect(await t.refused("update_newsletter_draft", { templateId: created.id, subject: { en: "x" } })).toMatch(/archived/);
    expect(await t.refused("update_newsletter_draft", { templateId: UNKNOWN, subject: { en: "x" } })).toMatch(/^Not found/);
    expect(await t.refused("update_newsletter_draft", { templateId: id.published })).toMatch(/nothing to change/);
    expect(await t.refused("update_newsletter_draft", { templateId: id.published, document: { locales: { en: [{ type: "image", fileId: "not-a-file" }] } } })).toMatch(/- locales\.en\.0/);
    expect(await t.refused("update_newsletter_draft", { templateId: id.published, status: "published" })).toMatch(/Invalid arguments/);
  });
});

describe("preview_newsletter", () => {
  it("the subject, preheader and plain text a recipient gets, with the link to the visual preview, without the HTML", async () => {
    const created = await t.run("create_newsletter_draft", fullDraft("To preview"));
    const data = await t.run("preview_newsletter", { templateId: created.id, locale: "en", as: "member" });
    expect(data).toMatchObject({ templateId: created.id, locale: "en", as: "member", subject: "Subject en", preheader: "Preheader en", variant: "default" });
    const text = String(data.text);
    expect(text).toContain("en news");
    // The sample member's name fills the token, and the legal footer is part of the mail.
    expect(text).toContain("Hello Mia");
    expect(text).toContain(COMPANY.legal_name);
    expect(data.previewLink).toBe(`https://beam.test/admin/templates/${String(created.id)}/preview?locale=en&as=member&use=draft`);
    expect([...keysOf(data)].filter((k) => /^html$|htmlByLocale/i.test(k))).toEqual([]);
    expect(text).not.toMatch(/<table|<html|<div/i);
    expect(typeof data.htmlSizeBytes).toBe("number");
    no("preview_newsletter", data);

    // Default persona, a language without content and an unknown template.
    expect(await t.run("preview_newsletter", { templateId: created.id, locale: "nl-BE" })).toMatchObject({ as: "lead", subject: "Subject nl-BE" });
    const half = await t.run("create_newsletter_draft", { name: "Dutch only", purpose: "newsletter", subject: { "nl-BE": "NL" }, document: { locales: { "nl-BE": blocks("nl") } } });
    expect(await t.run("preview_newsletter", { templateId: half.id, locale: "fr-BE" })).toMatchObject({ subject: "", text: "" });
    expect(await t.refused("preview_newsletter", { templateId: UNKNOWN, locale: "en" })).toMatch(/^Not found/);
    expect(await t.refused("preview_newsletter", { templateId: created.id, locale: "en", as: { personId: UNKNOWN } })).toMatch(/Invalid arguments/);
  });

  it("cuts a very long text and says so", async () => {
    const long = Array.from({ length: 60 }, (_, i) => ({ type: "text", markdown: `Paragraph ${i}. ${"Lorem ipsum dolor sit amet. ".repeat(40)}` }));
    const created = await t.run("create_newsletter_draft", { name: "Long read", purpose: "newsletter", subject: { en: "Long" }, preheader: { en: "Long" }, document: { locales: { en: long } } });
    const data = await t.run("preview_newsletter", { templateId: created.id, locale: "en" });
    expect(String(data.text).length).toBeLessThanOrEqual(36_000);
    expect(String(data.textCut)).toMatch(/cut after 36000 of \d+ characters/);
  });
});

describe("send_test_to_me", () => {
  it("queues the test mail to the signed-in staff member's own address, and to nobody else", async () => {
    const other = await makeUser(h.db, { roleKey: "marketing", email: "colleague.mcp@demo.beam.be" });
    const created = await t.run("create_newsletter_draft", fullDraft("To test"));
    const data = await t.run("send_test_to_me", { templateId: created.id, locales: ["nl-BE", "en"], as: "customer" });
    expect(data).toMatchObject({ sent: 2, version: "draft", locales: ["nl-BE", "en"] });
    // The result does not repeat the address.
    no("send_test_to_me", data);

    const mails = await testMails();
    expect(mails).toHaveLength(2);
    for (const m of mails) expect(m).toMatchObject({ kind: "test", toEmail: me.user.email, personId: null, campaignId: null, status: "queued" });
    expect(mails.map((m) => m.locale).sort()).toEqual(["en", "nl-BE"]);
    // One `email.send` job per test mail, nothing else queued.
    const queued = await h.db.select({ kind: jobs.kind, key: jobs.idempotencyKey }).from(jobs);
    expect(queued.map((j) => j.kind)).toEqual(["email.send", "email.send"]);
    expect(queued.map((j) => j.key).sort()).toEqual(mails.map((m) => `email:${m.id}`).sort());
    const [audit] = await h.db.select().from(auditLog).where(and(eq(auditLog.action, "email.test_send"), eq(auditLog.entityId, String(created.id))));
    expect(audit).toMatchObject({ actor: { kind: "staff", id: me.user.id }, newValue: { recipients: 1, use: "draft" } });

    // There is no way to name a recipient: any such argument is refused before anything is queued.
    for (const extra of [{ to: [other.email] }, { to: other.email }, { email: other.email }, { recipients: [other.email] }, { userId: other.id }, { cc: [other.email] }]) {
      expect(await t.refused("send_test_to_me", { templateId: created.id, locales: ["en"], ...extra }), JSON.stringify(extra)).toMatch(/Invalid arguments/);
    }
    expect(await t.refused("send_test_to_me", { templateId: created.id, locales: ["en"], as: { personId: UNKNOWN } })).toMatch(/Invalid arguments/);
    expect(await testMails()).toHaveLength(2);
    expect((await testMails()).some((m) => m.toEmail === other.email)).toBe(false);
  });

  it("sends the published version when there is no draft, and each staff member only reaches themselves", async () => {
    const template = await publishedTemplate(h.db);
    const colleague = await connectStaff(h.db, ["email.write"], "sales");
    const before = (await testMails()).length;
    expect(await t.run("send_test_to_me", { templateId: template, locales: ["fr-BE"] }, colleague.identity)).toMatchObject({ sent: 1, version: "published" });
    const mine = (await testMails()).slice(before);
    expect(mine.map((m) => m.toEmail)).toEqual([colleague.user.email]);
    expect(colleague.user.email).not.toBe(me.user.email);
  });

  it("ticks the test on a draft campaign, refuses a campaign that left draft and a language without content", async () => {
    const created = await t.run("create_newsletter_draft", fullDraft("Campaign content"));
    const templateId = String(created.id);
    const draft = await campaignRow(h.db, { templateId, createdByUserId: me.user.id });
    expect(await t.run("send_test_to_me", { templateId, locales: ["en"], campaignId: draft.id })).toMatchObject({ sent: 1 });
    expect((await h.db.select().from(campaigns).where(eq(campaigns.id, draft.id)))[0]!.testSentAt).not.toBeNull();

    const before = (await testMails()).length;
    const sent = await campaignRow(h.db, { templateId, createdByUserId: me.user.id, status: "sent", startedAt: new Date(), finishedAt: new Date() });
    expect(await t.refused("send_test_to_me", { templateId, locales: ["en"], campaignId: sent.id })).toMatch(/no longer a draft/);
    expect((await h.db.select().from(campaigns).where(eq(campaigns.id, sent.id)))[0]!.testSentAt).toBeNull();
    expect(await t.refused("send_test_to_me", { templateId, locales: ["en"], campaignId: (await campaignRow(h.db, { templateId: id.published!, createdByUserId: me.user.id })).id })).toMatch(/another template/);

    const half = await t.run("create_newsletter_draft", { name: "Dutch only test", purpose: "newsletter", subject: { "nl-BE": "NL" }, document: { locales: { "nl-BE": blocks("nl") } } });
    expect(await t.refused("send_test_to_me", { templateId: half.id, locales: ["nl-BE", "fr-BE"] })).toMatch(/no subject or no content yet[\s\S]*fr-BE/);
    expect(await t.refused("send_test_to_me", { templateId: UNKNOWN, locales: ["en"] })).toMatch(/^Not found/);
    expect(await t.refused("send_test_to_me", { templateId, locales: [] })).toMatch(/Invalid arguments/);
    expect((await testMails()).length).toBe(before);
  });
});

describe("prepare only", () => {
  it("after every newsletter tool ran, nothing was published and no mail is addressed to anyone but staff who asked", async () => {
    const mails = await testMails();
    expect(mails.length).toBeGreaterThan(0);
    expect(mails.every((m) => m.kind === "test" && m.personId === null)).toBe(true);
    // Every template a tool made is still a draft without a published version.
    const mine = await h.db.select().from(emailTemplates).where(eq(emailTemplates.createdByUserId, me.user.id));
    expect(mine.length).toBeGreaterThan(5);
    for (const template of mine) expect([template.status === "published", template.currentVersionId], template.name).toEqual([false, null]);
    // No job but the test mails.
    expect([...new Set((await h.db.select({ kind: jobs.kind }).from(jobs)).map((j) => j.kind))]).toEqual(["email.send"]);
  });
});
