/**
 * The tools of the Claude connector return counts, settings and content, never a person: no
 * person-level key in any result, and no seeded name, email, phone or person id in any value.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { persons, segments } from "@beam/db/schema";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));

const { eq, inArray, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { bulkPersons, campaignRow, publishedTemplate, staff, staticSegment } = await import("@/modules/email/email-p6.fixtures");
const { connect } = await import("../oauth/test-helpers");
const { resolveAccessToken } = await import("../oauth/server");
const { callTool } = await import("./protocol");
const { describeTool } = await import("./registry");
const { TOOLS } = await import("./tools");

/** Keys that would carry a person or a staff identity. `name` and `recipients` (a count) are checked by value. */
const PERSON_KEY = /^(e-?mail|first_?name|last_?name|full_?name|phone(_?e164)?|address|birth.*|person_?ids?|members?|user_?id|created_?by_?user_?id|updated_?by_?user_?id)$/i;

let h: DbHandle;
let identity: NonNullable<Awaited<ReturnType<typeof resolveAccessToken>>>;
let staffEmail: string;
const seeded = { needles: [] as string[], segmentId: "", excludedId: "", campaignId: "", draftCampaignId: "", templateId: "" };

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  const c = await connect(h.db, ["email.write", "persons.read", "reports.read"]);
  identity = (await resolveAccessToken(h.db, c.accessToken))!;
  staffEmail = c.user.email;

  const reachable = [...(await bulkPersons(h.db, 2, { tag: "zzsecretnl", locale: "nl-BE" })), ...(await bulkPersons(h.db, 1, { tag: "zzsecretfr", locale: "fr-BE" }))];
  const unreachable = await bulkPersons(h.db, 1, { tag: "zzsecretno", consent: false });
  const excluded = await bulkPersons(h.db, 1, { tag: "zzsecretex" });
  const everyone = [...reachable, ...unreachable, ...excluded];
  await h.db.update(persons).set({ phone: "+32 470 12 34 56", phoneE164: "+32470123456" }).where(inArray(persons.id, everyone));
  seeded.excludedId = await staticSegment(h.db, "Already members", excluded);
  seeded.segmentId = await staticSegment(h.db, "Newsletter readers", everyone);
  await h.db.update(segments).set({ excludeSegmentIds: [seeded.excludedId], lastCount: 4, lastCountedAt: new Date(), description: "People who asked for the newsletter" }).where(eq(segments.id, seeded.segmentId));
  seeded.templateId = await publishedTemplate(h.db);
  const author = await staff(h.db);
  const sent = await campaignRow(h.db, { templateId: seeded.templateId, createdByUserId: author.id, segmentId: seeded.segmentId, excludeSegmentIds: [seeded.excludedId], status: "sent", startedAt: new Date(), finishedAt: new Date(), recipientsCount: 3, sentCount: 3 });
  const draft = await campaignRow(h.db, { templateId: seeded.templateId, createdByUserId: author.id, segmentId: seeded.segmentId });
  seeded.campaignId = sent.id;
  seeded.draftCampaignId = draft.id;

  const rows = await h.db.select({ id: persons.id, email: persons.email, lastName: persons.lastName }).from(persons).where(inArray(persons.id, everyone));
  seeded.needles = [...rows.flatMap((r) => [r.id, r.email!, r.lastName!]), "zzsecret", "+32470123456", "+32 470 12 34 56", author.id, author.email];
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

async function run(name: string, args: Record<string, unknown> = {}) {
  const result = await callTool(h.db, identity, name, args, { requestId: "req_test", ip: null });
  expect(result, name).not.toBeNull();
  expect(result!.isError, `${name}: ${result!.content[0]?.text}`).toBe(false);
  return result!.structuredContent as Record<string, unknown>;
}

function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysOf(v, out);
    }
  }
  return out;
}

/** No person-level key and no seeded person or staff value anywhere in the result. */
function expectNoPerson(name: string, data: unknown) {
  const personKeys = [...keysOf(data)].filter((k) => PERSON_KEY.test(k));
  expect(personKeys, `${name} keys`).toEqual([]);
  const text = JSON.stringify(data);
  for (const needle of [...seeded.needles, identity.user.id, staffEmail]) expect(text.includes(needle), `${name} leaks ${needle}`).toBe(false);
}

describe("the registry", () => {
  it("every tool declares read or write, its permissions and a description; this set only reads", () => {
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
    for (const tool of TOOLS) {
      expect(tool.name, tool.name).toMatch(/^[A-Za-z0-9_.-]{1,64}$/);
      expect(["read", "write"], tool.name).toContain(tool.access);
      expect(Array.isArray(tool.permissions), tool.name).toBe(true);
      const listed = describeTool(tool);
      expect(listed.inputSchema, tool.name).toMatchObject({ type: "object" });
      expect(listed.annotations.readOnlyHint, tool.name).toBe(tool.access === "read");
      expect(listed.annotations.destructiveHint, tool.name).toBe(tool.access === "write");
    }
    for (const name of ["whoami", "list_segments", "get_segment", "list_campaigns", "get_campaign", "list_templates", "get_template", "describe_email_blocks"]) {
      expect(TOOLS.find((t) => t.name === name)?.access, name).toBe("read");
    }
  });

  it("no tool is named for sending, scheduling or publishing", () => {
    for (const tool of TOOLS) expect(tool.name, tool.name).not.toMatch(/send|schedule|publish|dispatch|deliver/i);
  });
});

describe("the first tools", () => {
  it("whoami: the staff member's own name, role and newsletter capabilities", async () => {
    const data = await run("whoami");
    expect(data).toMatchObject({
      name: "Test User",
      role: { key: "marketing" },
      capabilities: { read_segments: true, read_campaigns: true, read_and_prepare_templates: true, may_publish_templates_in_beam: false, may_send_campaigns_in_beam: false },
    });
    expectNoPerson("whoami", data);
  });

  it("list_segments and get_segment: the rule, counts and the reachability breakdown, no members", async () => {
    const list = await run("list_segments");
    expect(list.segments).toEqual(expect.arrayContaining([expect.objectContaining({ id: seeded.segmentId, name: "Newsletter readers", kind: "static", memberCount: 4 })]));
    expectNoPerson("list_segments", list);

    const one = await run("get_segment", { segmentId: seeded.segmentId, purpose: "newsletter" });
    expect(one).toMatchObject({
      id: seeded.segmentId,
      kind: "static",
      definition: { op: "and", rules: [] },
      excludeSegmentIds: [seeded.excludedId],
      memberCount: 4,
      // Four members: under five the breakdown would describe single people, so only the totals come back.
      reachability: [{ purpose: "newsletter", total: 4, reachable: 3 }],
    });
    expect((one.reachability as Record<string, unknown>[])[0]).not.toHaveProperty("blockedByReason");
    expect((one.reachability as Record<string, unknown>[])[0]).not.toHaveProperty("reachableByLocale");
    expectNoPerson("get_segment", one);

    const all = await run("get_segment", { segmentId: seeded.segmentId });
    expect((all.reachability as { purpose: string }[]).map((r) => r.purpose).sort()).toEqual(["b2b", "events", "member_comms", "newsletter"]);
    expectNoPerson("get_segment (all purposes)", all);
  });

  it("list_campaigns and get_campaign: settings and report totals, no recipients", async () => {
    const list = await run("list_campaigns", { status: "sent" });
    const row = (list.campaigns as Record<string, unknown>[]).find((x) => x.id === seeded.campaignId);
    expect(row).toMatchObject({ status: "sent", purpose: "newsletter", segment: { id: seeded.segmentId, name: "Newsletter readers" }, recipients: 3 });
    expectNoPerson("list_campaigns", list);

    const sent = await run("get_campaign", { campaignId: seeded.campaignId });
    expect(sent).toMatchObject({
      id: seeded.campaignId,
      status: "sent",
      template: { id: seeded.templateId },
      segment: { id: seeded.segmentId, name: "Newsletter readers" },
      excludedSegments: [{ id: seeded.excludedId, name: "Already members" }],
      recipientsCount: 3,
    });
    expect(Object.keys(sent.report as object).sort()).toEqual(["bounces", "clicks", "complaints", "delivered", "opens", "recipients", "sent", "unsubscribes"]);
    for (const value of Object.values(sent.report as object)) expect(typeof value).toBe("number");
    expectNoPerson("get_campaign", sent);

    const draft = await run("get_campaign", { campaignId: seeded.draftCampaignId });
    expect(draft).toMatchObject({ status: "draft", report: null });
    expectNoPerson("get_campaign (draft)", draft);
  });

  it("list_templates and get_template: kind, purpose, status, languages and the block document per language", async () => {
    const list = await run("list_templates", { kind: "marketing" });
    const row = (list.templates as Record<string, unknown>[]).find((x) => x.id === seeded.templateId);
    expect(row).toMatchObject({ kind: "marketing", purpose: "newsletter", status: "published", locales: ["nl-BE", "fr-BE", "en"], hasDraft: false });
    expectNoPerson("list_templates", list);

    const one = await run("get_template", { templateId: seeded.templateId });
    expect(one).toMatchObject({ id: seeded.templateId, kind: "marketing", status: "published", draft: null, current: { version: 1, document: { schemaVersion: 1 } } });
    const current = one.current as { document: { locales: Record<string, { type: string }[]> }; subject: Record<string, string> };
    expect(Object.keys(current.document.locales).sort()).toEqual(["en", "fr-BE", "nl-BE"]);
    expect(current.document.locales.en!.map((b) => b.type)).toEqual(["heading", "text"]);
    expect(current.subject.en).toContain("Subject");
    // Compiled HTML is a rendering, not content to read back.
    expect([...keysOf(one)].filter((k) => /html|textByLocale/i.test(k))).toEqual([]);
    expectNoPerson("get_template", one);
  });

  it("describe_email_blocks: block types, their fields, tokens and limits", async () => {
    const core = await import("@beam/core/email");
    const data = await run("describe_email_blocks");
    const document = data.document as { blockTypes: string[]; limits: Record<string, number>; jsonSchema: Record<string, unknown> };
    expect(document.blockTypes).toEqual([...core.BLOCK_TYPES]);
    expect(document.limits).toEqual({ maxBlocksPerLocale: core.MAX_BLOCKS_PER_LOCALE, maxDocumentBytes: core.MAX_DOCUMENT_BYTES });
    const schema = JSON.stringify(document.jsonSchema);
    for (const field of ["schemaVersion", "markdown", "fileId", "ctaLabel", "stackOnMobile", "fallback", "assessmentOutcome"]) expect(schema, field).toContain(`"${field}"`);
    expect((data.tokens as { names: string[] }).names).toEqual([...core.EMAIL_TOKENS]);
    expectNoPerson("describe_email_blocks", data);
  });
});
