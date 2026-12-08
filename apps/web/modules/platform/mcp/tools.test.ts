/**
 * The tools of the Claude connector return counts, settings and content, never a person: no
 * person-level key in any result, and no seeded name, email, phone or person id in any value.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, makeProduct, makeSession } from "@beam/db/testing";
import { makePaidOrder } from "@beam/db/testing/commerce-factories";
import type { DbHandle } from "@beam/db";
import { bookings, emailTemplateVersions, emailTemplates, persons, segmentMembers, segments } from "@beam/db/schema";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));
// The network of `add_image_from_url`; what it accepts is tested in images.test.ts.
vi.mock("./fetch-image", async () => {
  const { PNG_1X1 } = await import("@/modules/site/site-p3.fixtures");
  return { fetchImage: () => Promise.resolve({ bytes: PNG_1X1, name: "pool.png" }) };
});

const { eq, inArray, setAppDb, sql } = await import("@/lib/ctx");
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
let accessToken: string;
const seeded = { personIds: [] as string[], needles: [] as string[], segmentId: "", excludedId: "", campaignId: "", draftCampaignId: "", templateId: "" };

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  const c = await connect(h.db, ["email.write", "persons.read", "reports.read"]);
  identity = (await resolveAccessToken(h.db, c.accessToken))!;
  staffEmail = c.user.email;
  accessToken = c.accessToken;

  const reachable = [...(await bulkPersons(h.db, 2, { tag: "zzsecretnl", locale: "nl-BE" })), ...(await bulkPersons(h.db, 1, { tag: "zzsecretfr", locale: "fr-BE" }))];
  const unreachable = await bulkPersons(h.db, 1, { tag: "zzsecretno", consent: false });
  const excluded = await bulkPersons(h.db, 1, { tag: "zzsecretex" });
  const everyone = [...reachable, ...unreachable, ...excluded];
  seeded.personIds = everyone;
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

async function run(name: string, args: Record<string, unknown> = {}, as = identity) {
  const result = await callTool(h.db, as, name, args, { requestId: "req_test", ip: null });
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
  // The form format has an `email` property (the text of the result mail): a JSON Schema, not a value.
  const personKeys = [...keysOf(data)].filter((k) => PERSON_KEY.test(k) && !(name === "describe_form_fields" && k === "email"));
  expect(personKeys, `${name} keys`).toEqual([]);
  const text = JSON.stringify(data);
  for (const needle of [...seeded.needles, identity.user.id, staffEmail]) expect(text.includes(needle), `${name} leaks ${needle}`).toBe(false);
}

/** The one tool that makes a mail leave: to the signed-in staff member's own address. */
const MAILS_SELF = "send_test_to_me";

describe("the registry", () => {
  it("every tool declares read or write, its permissions and a description, and the hints say the same", () => {
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
    for (const tool of TOOLS) {
      expect(tool.name, tool.name).toMatch(/^[A-Za-z0-9_.-]{1,64}$/);
      expect(["read", "write"], tool.name).toContain(tool.access);
      expect(Array.isArray(tool.permissions), tool.name).toBe(true);
      expect(tool.description.length, tool.name).toBeGreaterThan(80);
      const listed = describeTool(tool);
      expect(listed.inputSchema, tool.name).toMatchObject({ type: "object" });
      expect(listed.annotations.readOnlyHint, tool.name).toBe(tool.access === "read");
      expect(listed.annotations.destructiveHint, tool.name).toBe(tool.destructive === true);
      // A read is never destructive and never reaches outside BEAM.
      if (tool.access === "read") expect([tool.destructive, tool.openWorld], tool.name).toEqual([undefined, undefined]);
    }
    for (const name of ["whoami", "list_segments", "get_segment", "list_campaigns", "get_campaign", "list_templates", "get_template", "describe_email_blocks"]) {
      expect(TOOLS.find((t) => t.name === name)?.access, name).toBe("read");
    }
  });

  it("no tool is named for sending, scheduling, publishing or cancelling, and none takes a recipient or a send time", () => {
    for (const tool of TOOLS) {
      if (tool.name !== MAILS_SELF) expect(tool.name, tool.name).not.toMatch(/send|schedule|publish|dispatch|deliver|cancel|pause|resume|activate|delete|remove/i);
      const properties = Object.keys((describeTool(tool).inputSchema as { properties?: Record<string, unknown> }).properties ?? {});
      const forbidden = /^(to|cc|bcc|recipients?|e-?mail|address|personIds?|scheduledAt|sendAt|publish)$/i;
      // `status` filters a list; on a write it would be a way to move a campaign or a template.
      expect(properties.filter((p) => forbidden.test(p) || (tool.access === "write" && p === "status")), tool.name).toEqual([]);
    }
  });

  it("a tool with `requires` needs those permissions on top of one of `permissions`", async () => {
    const { mayUse } = await import("./registry");
    const { staffActor } = await import("@/lib/testing");
    const tool = TOOLS.find((t) => t.name === "create_segment")!;
    expect(mayUse(staffActor({ permissions: ["persons.read", "email.write"] }), tool)).toBe(true);
    expect(mayUse(staffActor({ permissions: ["persons.read"] }), tool)).toBe(false);
    expect(mayUse(staffActor({ permissions: ["email.write"] }), tool)).toBe(false);
  });
});

describe("the first tools", () => {
  it("whoami: the staff member's own name, role and newsletter capabilities", async () => {
    const data = await run("whoami");
    expect(data).toMatchObject({
      name: "Test User",
      role: { key: "marketing" },
      capabilities: {
        read_segments: true,
        estimate_audiences: true,
        build_segments: true,
        read_campaigns: true,
        read_and_prepare_templates: true,
        prepare_campaign_drafts: true,
        send_test_mail_to_self: true,
        read_automations: true,
        may_publish_templates_in_beam: false,
        may_send_campaigns_in_beam: false,
      },
    });
    // The order of work names tools that exist, and the limits say what never happens.
    const text = JSON.stringify([data.workflow, data.otherWork, data.limits]);
    for (const name of text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) expect(TOOLS.some((t) => t.name === name), `whoami names ${name}`).toBe(true);
    expect(text).toMatch(/Nothing can be sent, scheduled, published or cancelled/);
    expect(JSON.stringify(data.onlyStaffInBeam)).toMatch(/send or schedule[\s\S]*book, move or cancel[\s\S]*customer[\s\S]*prices/);
    expectNoPerson("whoami", data);

    // What it says matches the tools the role opens: persons.read alone estimates but does not build.
    const viewer = (await resolveAccessToken(h.db, (await connect(h.db, ["persons.read"], "finance")).accessToken))!;
    const seen = await callTool(h.db, viewer, "whoami", {}, { requestId: "req_viewer", ip: null });
    expect((seen!.structuredContent as { capabilities: Record<string, boolean> }).capabilities).toMatchObject({ read_segments: true, estimate_audiences: true, build_segments: false, prepare_campaign_drafts: false });
  });

  it("the server's instructions name tools that exist and the hard limits", async () => {
    const { handleMcp } = await import("./protocol");
    const { setConnectorFlag } = await import("../oauth/test-helpers");
    await setConnectorFlag(h.db, "on");
    const res = await handleMcp(
      new Request("https://beam.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {} } }),
      }),
    );
    const { instructions } = ((await res.json()) as { result: { instructions: string } }).result;
    for (const name of instructions.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) expect(TOOLS.some((t) => t.name === name), `instructions name ${name}`).toBe(true);
    for (const step of ["search_content", "estimate_audience", "create_newsletter_draft", "preview_newsletter", "send_test_to_me", "create_campaign_draft", "check_campaign"]) expect(instructions).toContain(step);
    expect(instructions).toMatch(/nothing here can send, schedule, publish or cancel/i);
    expect(instructions).toMatch(/own address/);
  });

  it("a dynamic segment of fewer than five members gives no count, in the list and on its own", async () => {
    const few = await bulkPersons(h.db, 2, { tag: "zzsecretdyn" });
    const [dynamic] = await h.db.insert(segments).values({ name: "A pair by rule", kind: "dynamic", lastCount: 2, lastCountedAt: new Date() }).returning({ id: segments.id });
    await h.db.insert(segmentMembers).values(few.map((personId) => ({ segmentId: dynamic!.id, personId, source: "rule" as const })));
    const listed = ((await run("list_segments")).segments as Record<string, unknown>[]).find((s) => s.id === dynamic!.id);
    expect(listed).toMatchObject({ kind: "dynamic", memberCount: null, smallAudience: true });
    const one = await run("get_segment", { segmentId: dynamic!.id, purpose: "newsletter" });
    expect(one).toMatchObject({ memberCount: null, smallAudience: true, reachability: [{ purpose: "newsletter", total: null, reachable: null, smallAudience: true }] });
    expect(JSON.stringify(one)).not.toMatch(/"(total|reachable|memberCount)":\s*[0-4]\b/);
    expectNoPerson("get_segment (small dynamic)", one);
  });

  it("list_segments pages by 50, and a page of the longest descriptions fits one result", async () => {
    const { MAX_RESULT_CHARS } = await import("./registry");
    await h.db.insert(segments).values(Array.from({ length: 55 }, (_, i) => ({ name: `Paged ${String(i).padStart(2, "0")} ${"n".repeat(190)}`, description: "d".repeat(1000), kind: "static" as const })));
    const first = await run("list_segments");
    expect(first).toMatchObject({ page: 1, pageSize: 50 });
    expect(first.segments as unknown[]).toHaveLength(50);
    expect(JSON.stringify(first).length).toBeLessThan(MAX_RESULT_CHARS);
    expect(String(first.note)).toMatch(/cut[\s\S]*get_segment/);
    expect((first.segments as { description: string }[]).find((s) => s.description?.startsWith("ddd"))!.description).toMatch(/^d{280}…$/);
    const second = await run("list_segments", { page: 2 });
    expect((second.segments as unknown[]).length).toBe((first.total as number) - 50);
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
    // Three recipients: what they did would describe single people, so the report is their number only, and the list gives no rates.
    expect(sent.report).toMatchObject({ smallAudience: true });
    expect(Object.keys(sent.report as object).sort()).toEqual(["note", "recipients", "smallAudience"]);
    expect(row).toMatchObject({ openRate: null, clickRate: null });
    expectNoPerson("get_campaign", sent);

    // From five recipients on, every total.
    const snapshot = { recipients: 12, sent: 12, delivered: 11, unique_opens: 6, unique_clicks: 2, unsubscribed: 1, open_rate: 0.5, click_rate: 0.2 };
    const big = await campaignRow(h.db, { templateId: seeded.templateId, createdByUserId: identity.user.id, status: "sent", startedAt: new Date(), finishedAt: new Date(), recipientsCount: 12, sentCount: 12, statsSnapshot: snapshot });
    const full = await run("get_campaign", { campaignId: big.id });
    expect(Object.keys(full.report as object).sort()).toEqual(["bounces", "clicks", "complaints", "delivered", "opens", "recipients", "sent", "unsubscribes"]);
    for (const value of Object.values(full.report as object)) expect(typeof value).toBe("number");
    expect(full.report).toMatchObject({ recipients: 12, delivered: 11, opens: 6, clicks: 2, unsubscribes: 1 });
    const listed = ((await run("list_campaigns", { status: "sent" })).campaigns as Record<string, unknown>[]).find((x) => x.id === big.id);
    expect(typeof listed!.openRate).toBe("number");
    expectNoPerson("get_campaign (report)", [full, listed]);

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

    // One language of one version.
    const french = await run("get_template", { templateId: seeded.templateId, version: "current", locale: "fr-BE" });
    const part = french.current as { document: { locales: Record<string, unknown[]> }; subject: Record<string, string> };
    expect(Object.keys(part.document.locales)).toEqual(["fr-BE"]);
    expect(Object.keys(part.subject)).toEqual(["fr-BE"]);
    expect(french).not.toHaveProperty("truncated");
    expect((await run("get_template", { templateId: seeded.templateId, version: "draft" })).current).toBeNull();
  });

  it("get_template cuts a long template to fit and says where to read on; no result passes the size net", async () => {
    const { MAX_RESULT_CHARS } = await import("./registry");
    const [template] = await h.db.select().from(emailTemplates).where(eq(emailTemplates.id, seeded.templateId));
    const long = Array.from({ length: 120 }, (_, i) => ({ id: `long${String(i).padStart(6, "0")}`, type: "text" as const, markdown: `Paragraph ${i}. ${"Lorem ipsum dolor sit amet. ".repeat(30)}` }));
    await h.db.execute(sql`set beam.allow_rewrite = 'on'`);
    await h.db.update(emailTemplateVersions).set({ document: { schemaVersion: 1, locales: { "nl-BE": long, "fr-BE": long, en: long } } }).where(eq(emailTemplateVersions.id, template!.currentVersionId!));
    await h.db.execute(sql`set beam.allow_rewrite = 'off'`);

    const whole = await callTool(h.db, identity, "get_template", { templateId: seeded.templateId }, { requestId: "req_long", ip: null });
    expect(whole!.isError).toBe(false);
    expect(whole!.content[0]!.text.length).toBeLessThan(MAX_RESULT_CHARS);
    const cut = (whole!.structuredContent as { truncated: { version: string; locale: string; fromBlock: number; shown: number; total: number }[]; note: string }).truncated;
    expect(cut.map((c) => c.locale).sort()).toEqual(["en", "fr-BE", "nl-BE"]);
    for (const c of cut) expect(c).toMatchObject({ version: "current", fromBlock: 0, total: 120 });
    expect(cut[0]!.shown).toBeGreaterThan(0);
    expect(cut[0]!.shown).toBeLessThan(120);

    // Reading on: one language from where the cut was, until nothing is left.
    let from = 0;
    const seen: string[] = [];
    for (let i = 0; i < 20 && from < 120; i++) {
      const next = await run("get_template", { templateId: seeded.templateId, version: "current", locale: "en", fromBlock: from });
      const blocks = (next.current as { document: { locales: { en: { id: string }[] } } }).document.locales.en;
      expect(blocks.length).toBeGreaterThan(0);
      seen.push(...blocks.map((b) => b.id));
      from += blocks.length;
    }
    expect(seen).toEqual(long.map((b) => b.id));
  });

  it("a result over the size limit is refused with a hint, never sent", async () => {
    const { MAX_RESULT_CHARS } = await import("./registry");
    const { TOOLS: all } = await import("./tools");
    const { z } = await import("zod");
    const huge = { name: "huge_for_test", title: "Huge", description: "x", input: z.strictObject({}), permissions: [], access: "read" as const, run: () => Promise.resolve({ text: "x".repeat(MAX_RESULT_CHARS) }) };
    (all as unknown[]).push(huge);
    try {
      const result = await callTool(h.db, identity, "huge_for_test", {}, { requestId: "req_huge", ip: null });
      expect(result).toMatchObject({ isError: true });
      expect(result!.content[0]!.text).toMatch(/too large/);
      expect(result!.content[0]!.text.length).toBeLessThan(300);
    } finally {
      (all as unknown[]).pop();
    }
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

describe("every tool", () => {
  it("runs once here, and no result carries a person-level key or a seeded person", async () => {
    const { ensurePersonProfileView } = await import("@/modules/crm/segments/test-fixtures");
    const { def, makeAutomation, makeGroup } = await import("@/modules/automation/engine/automation-p2.fixtures");
    await ensurePersonProfileView(h.db);
    const group = await makeGroup(h.db, { name: "Every tool" });
    const automationId = (await makeAutomation(h.db, { slug: "mcp-every-tool", group })).id;
    // The seeded people booked and bought, so that a tool that looks at sessions or sales could show them.
    const soon = new Date(Date.now() + 48 * 3_600_000);
    const sessionId = (await makeSession(h.db, { startsAt: soon })).id;
    const productId = (await makeProduct(h.db, { priceCents: 4500 })).id;
    for (const personId of seeded.personIds) {
      await h.db.insert(bookings).values({ sessionId, personId, status: "confirmed", paidWith: "free", source: "portal" });
      await makePaidOrder(h.db, { personId, order: { paidAt: new Date() } });
    }
    const access = [...new Set(TOOLS.flatMap((tool) => [...tool.permissions, ...(tool.requires ?? [])]))];
    const everything = (await resolveAccessToken(h.db, (await connect(h.db, access, "management")).accessToken))!;
    const all = (text: string) => ({ "nl-BE": text, "fr-BE": text, en: text });
    const everyone = { op: "and", rules: [{ type: "field", field: "status", cmp: "in", value: ["lead", "customer", "member"] }] };
    const made: Record<string, Record<string, unknown>> = {};
    const id = (tool: string) => made[tool]!.id;
    // In order: a later call uses what an earlier one made. A new tool is not done until it has its line here.
    const calls: Record<string, () => Record<string, unknown>> = {
      whoami: () => ({}),
      list_segments: () => ({}),
      get_segment: () => ({ segmentId: seeded.segmentId }),
      list_campaigns: () => ({}),
      get_campaign: () => ({ campaignId: seeded.campaignId }),
      list_templates: () => ({}),
      get_template: () => ({ templateId: seeded.templateId }),
      describe_email_blocks: () => ({}),
      search_content: () => ({}),
      create_newsletter_draft: () => ({ name: "Every tool", purpose: "newsletter", subject: { en: "Hello {{first_name}}" }, document: { locales: { en: [{ type: "text", markdown: "Hello." }] } } }),
      update_newsletter_draft: () => ({ templateId: id("create_newsletter_draft"), preheader: { en: "News" } }),
      preview_newsletter: () => ({ templateId: id("create_newsletter_draft"), locale: "en", as: "member" }),
      send_test_to_me: () => ({ templateId: id("create_newsletter_draft"), locales: ["en"] }),
      describe_segment_rules: () => ({}),
      estimate_audience: () => ({ definition: everyone }),
      create_segment: () => ({ name: "Everyone by rule", definition: everyone }),
      update_segment: () => ({ segmentId: id("create_segment"), name: "Everyone, renamed" }),
      create_campaign_draft: () => ({ name: "Every tool", purpose: "newsletter", templateId: id("create_newsletter_draft"), segmentId: id("create_segment") }),
      check_campaign: () => ({ campaignId: id("create_campaign_draft") }),
      update_campaign_draft: () => ({ campaignId: id("create_campaign_draft"), name: "Every tool, renamed", segmentId: null }),
      archive_segment: () => ({ segmentId: id("create_segment") }),
      list_automations: () => ({}),
      get_automation: () => ({ automationId }),
      describe_automation_steps: () => ({}),
      create_automation_draft: () => ({ name: "Every tool", slug: "every-tool", groupKey: group.key, isMarketing: false, definition: def({ trigger: { manual: true } }) }),
      update_automation_draft: () => ({ automationId: id("create_automation_draft"), name: "Every tool, renamed" }),
      add_image_from_url: () => ({ url: "https://example.com/pool.png", alt: all("The pool") }),
      list_images: () => ({}),
      set_image_alt: () => ({ mediaId: made.add_image_from_url!.mediaId, alt: { en: "The pool at night" } }),
      create_upload_link: () => ({}),
      describe_page_blocks: () => ({}),
      create_page_draft: () => ({ kind: "standard", title: { en: "Every tool" }, coverMediaId: made.add_image_from_url!.mediaId }),
      list_pages: () => ({}),
      get_page: () => ({ pageId: id("create_page_draft"), locale: "en" }),
      update_page_draft: () => ({ pageId: id("create_page_draft"), excerpt: { en: "Short" } }),
      get_booking_links: () => ({ campaign: "every-tool" }),
      describe_form_fields: () => ({}),
      create_form_draft: () => ({ name: all("Every tool"), slug: "every-tool", kind: "lead", locales: ["en"] }),
      list_forms: () => ({}),
      get_form: () => ({ formId: id("create_form_draft") }),
      update_form_draft: () => ({ formId: id("create_form_draft"), contentHash: made.get_form!.contentHash, locales: ["nl-BE", "en"] }),
      list_sessions: () => ({}),
      get_session: () => ({ sessionId }),
      create_event_draft: () => ({ title: all("Every tool"), eventCategory: "lecture", startsAt: "2027-03-14T19:30", endsAt: "2027-03-14T21:00", capacitySeats: 20, imageFileId: made.add_image_from_url!.fileId }),
      update_event_draft: () => ({ sessionId: id("create_event_draft"), capacitySeats: 25 }),
      list_products: () => ({}),
      get_product: () => ({ productId }),
      update_product_description: () => ({ productId, description: { en: "Rest" } }),
      get_figures: () => ({ period: "month" }),
    };
    expect(Object.keys(calls).sort()).toEqual(TOOLS.map((tool) => tool.name).sort());
    for (const [name, args] of Object.entries(calls)) {
      const data = (made[name] = await run(name, args(), everything));
      expectNoPerson(name, data);
      expect(JSON.stringify(data).includes(everything.user.id), `${name} names the staff member`).toBe(false);
    }
  });
});
