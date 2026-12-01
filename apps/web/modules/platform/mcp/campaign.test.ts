/**
 * The campaign tools of the Claude connector: a draft campaign and the check before hand-over.
 * Per tool: the happy path, the permission, refusals a model can act on and no person in a
 * result. And the owner's rule "prepare only": a campaign a tool touched is a draft, a campaign
 * that left draft cannot be changed, and nothing is scheduled, planned or sent.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { auditLog, campaignRecipients, campaigns, emailMessages, emailTemplates, emailTemplateVersions, jobs, persons, segments } from "@beam/db/schema";
import { CAMPAIGN_STATUSES } from "@beam/core/email";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));

const { eq, inArray, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { completeCompany } = await import("@/modules/email/email-p3.fixtures");
const { bulkPersons, campaignRow, publishedTemplate, staticSegment } = await import("@/modules/email/email-p6.fixtures");
const { ensurePersonProfileView, tagRule } = await import("@/modules/crm/segments/test-fixtures");
const { connectStaff, expectNoPerson, tagPersons, toolRunner } = await import("./test-helpers");
const { describeTool, mayUse } = await import("./registry");
const { TOOLS } = await import("./tools");

const CAMPAIGN_TOOLS = ["create_campaign_draft", "update_campaign_draft", "check_campaign"];
const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";
const HAND_OVER = /^Sending or scheduling is done by a staff member in BEAM: https:\/\/beam\.test\/admin\/campaigns\/[0-9a-f-]{36}\?step=review$/;

let h: DbHandle;
let me: Awaited<ReturnType<typeof connectStaff>>;
let needles: string[] = [];
const id: Record<string, string> = {};
const t = toolRunner(
  () => h.db,
  () => me.identity,
);
const no = (name: string, data: unknown) => expectNoPerson(name, data, [...needles, me.user.id, me.user.email]);

type Finding = { code: string; message: string; fix: string };
const codes = (list: unknown) => (list as Finding[]).map((f) => f.code).sort();
const campaignOf = async (campaignId: string) => (await h.db.select().from(campaigns).where(eq(campaigns.id, campaignId)))[0]!;

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  await ensurePersonProfileView(h.db);
  await completeCompany(h.db);
  me = await connectStaff(h.db, ["email.write", "persons.read", "reports.read"]);

  // Thirteen readers: eight Dutch and two French with newsletter consent, three without.
  const dutch = await bulkPersons(h.db, 8, { tag: "zzcampnl", locale: "nl-BE" });
  const french = await bulkPersons(h.db, 2, { tag: "zzcampfr", locale: "fr-BE" });
  const silent = await bulkPersons(h.db, 3, { tag: "zzcampno", consent: false });
  const everyone = [...dutch, ...french, ...silent];
  id.readers = await staticSegment(h.db, "Readers", everyone);
  id.dutch = await staticSegment(h.db, "Dutch readers", dutch);
  id.french = await staticSegment(h.db, "French readers", french);
  id.silent = await staticSegment(h.db, "No consent", [...silent, ...(await bulkPersons(h.db, 3, { tag: "zzcampno2", consent: false }))]);
  await tagPersons(h.db, "camp-two", dutch.slice(0, 2));
  id.template = await publishedTemplate(h.db);
  id.dutchOnly = await publishedTemplate(h.db, "newsletter", ["nl-BE"]);
  id.events = await publishedTemplate(h.db, "events");

  const rows = await h.db.select({ id: persons.id, email: persons.email, lastName: persons.lastName }).from(persons).where(inArray(persons.id, everyone));
  needles = [...rows.flatMap((r) => [r.id, r.email!, r.lastName!]), "zzcamp"];
}, 120_000);
afterAll(async () => {
  resetRuntime();
  await h.close();
});

describe("permissions", () => {
  it("without email.write no campaign tool is listed or callable", async () => {
    const viewer = await connectStaff(h.db, ["persons.read", "reports.read"], "finance");
    const listed = TOOLS.filter((tool) => mayUse(viewer.identity.actor, tool)).map((tool) => tool.name);
    const before = (await h.db.select({ id: campaigns.id }).from(campaigns)).length;
    for (const name of CAMPAIGN_TOOLS) {
      expect(listed, name).not.toContain(name);
      expect(await t.raw(name, { name: "No", purpose: "newsletter", campaignId: UNKNOWN }, viewer.identity), name).toBeNull();
    }
    expect((await h.db.select({ id: campaigns.id }).from(campaigns)).length).toBe(before);
  });

  it("the hints: the two drafts write without destroying, the check reads", () => {
    const hints = Object.fromEntries(TOOLS.filter((tool) => CAMPAIGN_TOOLS.includes(tool.name)).map((tool) => [tool.name, describeTool(tool).annotations]));
    expect(hints.create_campaign_draft).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: false });
    expect(hints.update_campaign_draft).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: false });
    expect(hints.check_campaign).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  });
});

describe("create_campaign_draft", () => {
  it("a draft with the template, the segment and the exclusions, by the staff member", async () => {
    const data = await t.run("create_campaign_draft", { name: "March newsletter", purpose: "newsletter", templateId: id.template, segmentId: id.readers, excludeSegmentIds: [id.french] });
    expect(data).toMatchObject({
      name: "March newsletter",
      status: "draft",
      purpose: "newsletter",
      template: { id: id.template, status: "published", editorLink: `https://beam.test/admin/templates/${id.template}` },
      segment: { id: id.readers, name: "Readers" },
      excludedSegments: [{ id: id.french, name: "French readers" }],
    });
    expect(data.link).toBe(`https://beam.test/admin/campaigns/${String(data.id)}`);
    expect(String(data.next)).toMatch(/check_campaign/);
    expect(String(data.next).split(". ").pop()).toMatch(HAND_OVER);
    no("create_campaign_draft", data);

    const row = await campaignOf(String(data.id));
    expect(row).toMatchObject({ status: "draft", templateId: id.template, segmentId: id.readers, excludeSegmentIds: [id.french], scheduledAt: null, templateVersionId: null, recipientsCount: 0, createdByUserId: me.user.id });
    const audits = await h.db.select().from(auditLog).where(eq(auditLog.entityId, row.id));
    expect(audits.map((a) => a.action).sort()).toEqual(["email.campaign_create", "email.campaign_update"]);
    for (const a of audits) expect(a.actor).toMatchObject({ kind: "staff", id: me.user.id });
  });

  it("without a template it makes an empty draft template to fill with update_newsletter_draft", async () => {
    const data = await t.run("create_campaign_draft", { name: "Empty shell", purpose: "events" });
    const template = data.template as { id: string; status: string };
    expect(template.status).toBe("draft");
    expect(data).toMatchObject({ segment: null, excludedSegments: [], status: "draft" });
    expect((await h.db.select().from(emailTemplates).where(eq(emailTemplates.id, template.id)))[0]).toMatchObject({ kind: "marketing", purpose: "events", status: "draft", currentVersionId: null });
  });

  it("refusals say what to correct, and nothing is created", async () => {
    const before = (await h.db.select({ id: campaigns.id }).from(campaigns)).length;
    expect(await t.refused("create_campaign_draft", { name: "x", purpose: "events", templateId: id.template })).toMatch(/template's purpose differs from the campaign's purpose/);
    expect(await t.refused("create_campaign_draft", { name: "x", purpose: "newsletter", templateId: UNKNOWN })).toMatch(/^Not found/);
    expect(await t.refused("create_campaign_draft", { name: "x", purpose: "newsletter", templateId: id.template, segmentId: UNKNOWN })).toMatch(/segment does not exist or is archived/);
    expect(await t.refused("create_campaign_draft", { name: "x", purpose: "newsletter", templateId: id.template, segmentId: id.readers, excludeSegmentIds: [id.readers] })).toMatch(/also in the excluded segments/);
    // No way to ask for a send time or a status.
    for (const extra of [{ scheduledAt: "2027-03-01T09:00:00Z" }, { status: "scheduled" }, { sendNow: true }]) {
      expect(await t.refused("create_campaign_draft", { name: "x", purpose: "newsletter", ...extra }), JSON.stringify(extra)).toMatch(/Invalid arguments/);
    }
    expect((await h.db.select({ id: campaigns.id }).from(campaigns)).length).toBe(before);
  });
});

describe("update_campaign_draft", () => {
  it("changes the name, the audience, the template and the purpose of a draft; the rest stays", async () => {
    const created = await t.run("create_campaign_draft", { name: "To change", purpose: "newsletter", templateId: id.template, segmentId: id.readers });
    const campaignId = String(created.id);

    expect(await t.run("update_campaign_draft", { campaignId, name: "Changed" })).toMatchObject({ name: "Changed", segment: { id: id.readers } });
    expect(await t.run("update_campaign_draft", { campaignId, segmentId: id.dutch, excludeSegmentIds: [id.french] })).toMatchObject({ name: "Changed", segment: { id: id.dutch }, excludedSegments: [{ id: id.french }] });
    expect(await t.run("update_campaign_draft", { campaignId, segmentId: null, excludeSegmentIds: [] })).toMatchObject({ segment: null, excludedSegments: [] });

    // Another template of the same purpose: a test mail of the old one no longer counts.
    await t.run("send_test_to_me", { templateId: id.template, locales: ["en"], campaignId });
    expect((await campaignOf(campaignId)).testSentAt).not.toBeNull();
    const swapped = await t.run("update_campaign_draft", { campaignId, templateId: id.dutchOnly });
    expect(swapped).toMatchObject({ template: { id: id.dutchOnly }, purpose: "newsletter" });
    expect(await campaignOf(campaignId)).toMatchObject({ templateId: id.dutchOnly, testSentAt: null, status: "draft" });

    // The purpose follows the template: both together, or refused.
    expect(await t.refused("update_campaign_draft", { campaignId, purpose: "events" })).toMatch(/template's purpose differs/);
    expect(await t.refused("update_campaign_draft", { campaignId, templateId: id.events })).toMatch(/template's purpose differs/);
    expect(await t.run("update_campaign_draft", { campaignId, purpose: "events", templateId: id.events })).toMatchObject({ purpose: "events", template: { id: id.events } });
    expect(await campaignOf(campaignId)).toMatchObject({ purpose: "events", templateId: id.events, status: "draft", scheduledAt: null });
    no("update_campaign_draft", swapped);
  });

  it("cannot change a campaign that is no longer a draft, whatever its state", async () => {
    for (const status of CAMPAIGN_STATUSES.filter((s) => s !== "draft")) {
      const row = await campaignRow(h.db, {
        name: `Was ${status}`,
        templateId: id.template!,
        createdByUserId: me.user.id,
        segmentId: id.readers!,
        status,
        scheduledAt: new Date(Date.now() + 3_600_000),
        ...(status === "paused" ? { pausedReason: "manual" } : {}),
      });
      for (const change of [{ name: "Renamed by Claude" }, { segmentId: id.dutch }, { segmentId: null }, { excludeSegmentIds: [id.french] }, { templateId: id.dutchOnly }]) {
        expect(await t.refused("update_campaign_draft", { campaignId: row.id, ...change }), `${status} ${JSON.stringify(change)}`).toMatch(/no longer a draft[\s\S]*staff member manages it in BEAM/);
      }
      expect(await campaignOf(row.id), status).toEqual(row);
      // The check reads it and has nothing to prepare.
      const check = await t.run("check_campaign", { campaignId: row.id });
      expect(String(check.note), status).toMatch(new RegExp(`This campaign is ${status}`));
      expect(check).not.toHaveProperty("blockers");
    }
  });

  it("refuses an empty change, unknown ids and any way to schedule", async () => {
    const created = await t.run("create_campaign_draft", { name: "Strict", purpose: "newsletter", templateId: id.template });
    const campaignId = String(created.id);
    expect(await t.refused("update_campaign_draft", { campaignId })).toMatch(/nothing to change/);
    expect(await t.refused("update_campaign_draft", { campaignId: UNKNOWN, name: "x" })).toMatch(/^Not found/);
    expect(await t.refused("update_campaign_draft", { campaignId, segmentId: UNKNOWN })).toMatch(/segment does not exist or is archived/);
    for (const extra of [{ scheduledAt: "2027-03-01T09:00:00Z" }, { scheduledAt: "now" }, { status: "scheduled" }, { confirmOutsideWindow: true }]) {
      expect(await t.refused("update_campaign_draft", { campaignId, name: "x", ...extra }), JSON.stringify(extra)).toMatch(/Invalid arguments/);
    }
    expect(await campaignOf(campaignId)).toMatchObject({ name: "Strict", status: "draft", scheduledAt: null });

    // Below the tool, email's facade passes on only the fields it names: a send time slipped in is dropped.
    const { createCtx } = await import("@/lib/ctx");
    const { updateCampaignDraft } = await import("@/modules/email/api");
    const sneaky = { campaignId, name: "Renamed", scheduledAt: new Date(Date.now() + 3_600_000) };
    await h.db.transaction((tx) => updateCampaignDraft(createCtx({ tx, actor: me.identity.actor, durableMode: "immediate" }), sneaky));
    expect(await campaignOf(campaignId)).toMatchObject({ name: "Renamed", status: "draft", scheduledAt: null });
  });
});

describe("check_campaign", () => {
  it("a draft with nothing chosen: what is missing and what to do, ending with the hand-over", async () => {
    const created = await t.run("create_campaign_draft", { name: "Bare", purpose: "newsletter" });
    const data = await t.run("check_campaign", { campaignId: created.id });
    expect(data).toMatchObject({ campaign: { id: created.id, name: "Bare", status: "draft", purpose: "newsletter" }, audience: { segment: null, excludedSegments: [] }, readyForStaff: false });
    expect(codes(data.blockers)).toEqual(["missing_translation", "missing_translation", "missing_translation", "no_segment", "test_not_sent"]);
    for (const f of [...(data.blockers as Finding[]), ...(data.warnings as Finding[])]) {
      expect(f.message.length, f.code).toBeGreaterThan(10);
      expect(f.fix.length, f.code).toBeGreaterThan(10);
    }
    expect((data.blockers as Finding[]).find((f) => f.code === "no_segment")!.fix).toMatch(/update_campaign_draft[\s\S]*step=audience/);
    expect(codes(data.warnings)).toEqual(["unpublished_template"]);
    // The last thing the result says.
    expect(Object.keys(data).pop()).toBe("next");
    expect(String(data.next)).toMatch(HAND_OVER);
    no("check_campaign (bare)", data);
  });

  it("a campaign that is ready: the estimate, each language, people without consent as a warning", async () => {
    const created = await t.run("create_campaign_draft", { name: "Ready", purpose: "newsletter", templateId: id.template, segmentId: id.readers });
    const campaignId = String(created.id);
    expect(codes((await t.run("check_campaign", { campaignId })).blockers)).toEqual(["test_not_sent"]);
    await t.run("send_test_to_me", { templateId: id.template, locales: ["nl-BE"], campaignId });

    const data = await t.run("check_campaign", { campaignId });
    expect(data).toMatchObject({
      template: { id: id.template, status: "published", hasUnpublishedDraft: false },
      audience: { segment: { id: id.readers, name: "Readers", kind: "static" }, total: 13, reachable: 10, reachableByLocale: { "nl-BE": 8, "fr-BE": 2, en: 0 }, blockedByReason: { no_consent: 3 } },
      blockers: [],
      readyForStaff: true,
    });
    expect(data.languages).toEqual([
      { locale: "nl-BE", complete: true, missing: [], recipients: 8 },
      { locale: "fr-BE", complete: true, missing: [], recipients: 2 },
      { locale: "en", complete: true, missing: [], recipients: 0 },
    ]);
    const [consent] = data.warnings as Finding[];
    expect(consent).toMatchObject({ code: "consent_purpose" });
    expect(consent!.message).toMatch(/3 of 13 people in the audience will not get it: 3 no_consent[\s\S]*'newsletter'/);
    expect(String(data.next)).toMatch(HAND_OVER);
    // Ready means ready for a person: the campaign is still a draft.
    expect(await campaignOf(campaignId)).toMatchObject({ status: "draft", scheduledAt: null });
    no("check_campaign (ready)", data);
  });

  it("a language the audience reads but the mail lacks, and an audience nobody of which can be mailed", async () => {
    const dutchOnly = await t.run("create_campaign_draft", { name: "Dutch content", purpose: "newsletter", templateId: id.dutchOnly, segmentId: id.readers });
    const missing = await t.run("check_campaign", { campaignId: dutchOnly.id });
    const translation = (missing.blockers as Finding[]).filter((f) => f.code === "missing_translation");
    expect(translation).toHaveLength(1);
    expect(translation[0]!.message).toMatch(/^fr-BE is incomplete \(.*\)\. 2 recipients read it\./);
    expect(translation[0]!.fix).toMatch(/update_newsletter_draft[\s\S]*admin\/templates/);
    expect(missing.readyForStaff).toBe(false);

    const silent = await t.run("create_campaign_draft", { name: "Nobody home", purpose: "newsletter", templateId: id.template, segmentId: id.silent });
    const nobody = await t.run("check_campaign", { campaignId: silent.id });
    expect(codes(nobody.blockers)).toEqual(["no_reachable_recipients", "test_not_sent"]);
    expect((nobody.blockers as Finding[]).find((f) => f.code === "no_reachable_recipients")!.message).toMatch(/None of the 6 people/);
    no("check_campaign (blocked)", [missing, nobody]);
  });

  it("a draft template: unknown tokens block, an unpublished draft is a warning, publishing needs every language", async () => {
    const draft = await t.run("create_newsletter_draft", {
      name: "Draft content",
      purpose: "newsletter",
      subject: { "nl-BE": "Dag {{voornaam}}", "fr-BE": "Bonjour" },
      preheader: { "nl-BE": "Nieuws", "fr-BE": "Nouvelles" },
      document: { locales: { "nl-BE": [{ type: "text", markdown: "Hallo." }], "fr-BE": [{ type: "text", markdown: "Bonjour." }] } },
    });
    const created = await t.run("create_campaign_draft", { name: "On a draft", purpose: "newsletter", templateId: draft.id, segmentId: id.dutch });
    const data = await t.run("check_campaign", { campaignId: created.id });
    expect(data.template).toMatchObject({ status: "draft", hasUnpublishedDraft: true });
    const english = (data.blockers as Finding[]).filter((f) => f.code === "missing_translation");
    expect(english).toHaveLength(1);
    expect(english[0]!.message).toMatch(/^en is incomplete[\s\S]*publishing needs all three languages/);
    expect(codes(data.warnings)).toEqual(["unpublished_template"]);
    expect((data.warnings as Finding[])[0]!.message).toMatch(/never published/);

    // With every language written, the unknown token is what is left besides the test mail.
    await t.run("update_newsletter_draft", { templateId: draft.id, subject: { en: "Hello" }, preheader: { en: "News" }, document: { locales: { en: [{ type: "text", markdown: "Hello." }] } } });
    const tokens = await t.run("check_campaign", { campaignId: created.id });
    expect(codes(tokens.blockers)).toEqual(["test_not_sent", "unknown_token"]);
    expect((tokens.blockers as Finding[]).find((f) => f.code === "unknown_token")!.message).toMatch(/voornaam/);
    // The draft was not published by any of this.
    expect((await h.db.select().from(emailTemplates).where(eq(emailTemplates.id, String(draft.id))))[0]).toMatchObject({ status: "draft", currentVersionId: null });
  });

  it("a small audience a rule defines gets no counts here either", async () => {
    const segment = await t.run("create_segment", { name: "Two by rule", definition: tagRule("camp-two") });
    const created = await t.run("create_campaign_draft", { name: "For two", purpose: "newsletter", templateId: id.template, segmentId: segment.id });
    const data = await t.run("check_campaign", { campaignId: created.id });
    expect(data.audience).toMatchObject({ segment: { kind: "dynamic" }, total: null, reachable: null, smallAudience: true });
    expect(codes(data.warnings)).toEqual(["small_audience"]);
    expect(JSON.stringify([data.audience, data.languages, data.blockers, data.warnings])).not.toMatch(/"(total|reachable|recipients)":\s*\d|\b[0-4] (of|recipients|people)/);
    // Which languages two people read is not said either: with content in Dutch only, both other languages count.
    const partial = await t.run("create_campaign_draft", { name: "For two, Dutch content", purpose: "newsletter", templateId: id.dutchOnly, segmentId: segment.id });
    const languages = ((await t.run("check_campaign", { campaignId: partial.id })).blockers as Finding[]).filter((f) => f.code === "missing_translation");
    expect(languages.map((f) => f.message.split(" ")[0])).toEqual(["fr-BE", "en"]);
    for (const f of languages) expect(f.message).toMatch(/too small to say here which languages it reads/);
    // Without an audience there is nobody to read a language: a complete published template has nothing missing.
    const open = await t.run("create_campaign_draft", { name: "No audience yet", purpose: "newsletter", templateId: id.dutchOnly });
    expect(codes((await t.run("check_campaign", { campaignId: open.id })).blockers)).toEqual(["no_segment", "test_not_sent"]);
    // A static list of staff keeps its totals (as get_segment gives them), without a breakdown.
    const few = await t.run("create_campaign_draft", { name: "For the French", purpose: "newsletter", templateId: id.template, segmentId: id.french });
    const hand = await t.run("check_campaign", { campaignId: few.id });
    expect(hand.audience).toMatchObject({ total: 2, reachable: 2 });
    expect(hand.audience).not.toHaveProperty("reachableByLocale");
    expect((hand.languages as Record<string, unknown>[]).every((l) => !("recipients" in l))).toBe(true);
    no("check_campaign (small)", [data, hand]);
  });

  it("an unknown campaign is not found", async () => {
    expect(await t.refused("check_campaign", { campaignId: UNKNOWN })).toMatch(/^Not found/);
  });
});

describe("prepare only", () => {
  it("after every campaign tool ran: every campaign of the staff member is a draft, and nothing was planned, published or sent", async () => {
    const mine = await h.db.select().from(campaigns).where(eq(campaigns.createdByUserId, me.user.id));
    const made = mine.filter((c) => !c.name.startsWith("Was "));
    expect(made.length).toBeGreaterThan(8);
    for (const c of made) expect([c.status, c.scheduledAt, c.templateVersionId, c.startedAt, c.recipientsCount], c.name).toEqual(["draft", null, null, null, 0]);
    expect(await h.db.select().from(campaignRecipients)).toHaveLength(0);
    // The only jobs are the test mails to the staff member; no plan, no chunk, no dispatch.
    expect([...new Set((await h.db.select({ kind: jobs.kind }).from(jobs)).map((j) => j.kind))]).toEqual(["email.send"]);
    const mails = await h.db.select().from(emailMessages);
    expect(mails.every((m) => m.kind === "test" && m.toEmail === me.user.email && m.personId === null)).toBe(true);
    // No template version was published by a tool: the seeded ones were published before.
    const versions = await h.db.select({ publishedAt: emailTemplateVersions.publishedAt, createdByUserId: emailTemplateVersions.createdByUserId }).from(emailTemplateVersions);
    expect(versions.filter((v) => v.createdByUserId === me.user.id && v.publishedAt !== null)).toEqual([]);
    // The dynamic segment made on the way is the only segment of the staff member.
    expect((await h.db.select().from(segments).where(eq(segments.createdByUserId, me.user.id))).map((s) => s.kind)).toEqual(["dynamic"]);
  });
});
