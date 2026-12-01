/**
 * The audience tools of the Claude connector: the rule language, estimates and dynamic segments.
 * Per tool: the happy path, the permission, refusals a model can act on and no person in a
 * result. And the owner's rule that a rule cannot be used to learn about fewer than five people:
 * zero, one and three matches read the same, on every path a count can leave by.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { auditLog, persons, segmentMembers, segments } from "@beam/db/schema";
import { COMPARATORS_BY_TYPE, SEGMENT_ALLOWED_EVENT_KINDS, SEGMENT_FIELDS, SEGMENT_MAX_DEPTH, SEGMENT_MAX_RULES } from "@beam/core/crm";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));

const { eq, inArray, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { bulkPersons, campaignRow, publishedTemplate, staff, staticSegment } = await import("@/modules/email/email-p6.fixtures");
const { ensurePersonProfileView, insertSegment, tagRule } = await import("@/modules/crm/segments/test-fixtures");
const { connectStaff, expectNoPerson, tagPersons, toolRunner } = await import("./test-helpers");
const { describeTool, mayUse, MAX_RESULT_CHARS } = await import("./registry");
const { TOOLS } = await import("./tools");

const AUDIENCE_TOOLS = ["describe_segment_rules", "estimate_audience", "create_segment", "update_segment", "archive_segment"];
const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";

let h: DbHandle;
let me: Awaited<ReturnType<typeof connectStaff>>;
let needles: string[] = [];
const ids = { big: [] as string[], staticFour: "", staticBig: "" };
const t = toolRunner(
  () => h.db,
  () => me.identity,
);
const no = (name: string, data: unknown) => expectNoPerson(name, data, [...needles, me.user.id, me.user.email]);

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  await ensurePersonProfileView(h.db);
  me = await connectStaff(h.db, ["email.write", "persons.read", "reports.read"]);

  // Ten people carry `aud-big`: seven Dutch and one French reader with newsletter consent, two without consent.
  const reachable = [...(await bulkPersons(h.db, 7, { tag: "zzaudnl", locale: "nl-BE" })), ...(await bulkPersons(h.db, 1, { tag: "zzaudfr", locale: "fr-BE" }))];
  const unreachable = await bulkPersons(h.db, 2, { tag: "zzaudno", consent: false });
  ids.big = [...reachable, ...unreachable];
  await tagPersons(h.db, "aud-big", ids.big);
  await tagPersons(h.db, "aud-three", ids.big.slice(0, 3));
  await tagPersons(h.db, "aud-one", ids.big.slice(0, 1));
  await tagPersons(h.db, "aud-none", []);
  ids.staticFour = await staticSegment(h.db, "Four by hand", ids.big.slice(0, 4));
  ids.staticBig = await staticSegment(h.db, "Ten by hand", ids.big);

  const rows = await h.db.select({ id: persons.id, email: persons.email, lastName: persons.lastName }).from(persons).where(inArray(persons.id, ids.big));
  needles = [...rows.flatMap((r) => [r.id, r.email!, r.lastName!]), "zzaud"];
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const segmentRow = async (id: string) => (await h.db.select().from(segments).where(eq(segments.id, id)))[0]!;
const segmentCount = async () => (await h.db.select({ id: segments.id }).from(segments)).length;

describe("permissions", () => {
  it("without persons.read the audience tools are neither listed nor callable", async () => {
    const reader = await connectStaff(h.db, ["email.write"], "sales");
    const listed = TOOLS.filter((tool) => mayUse(reader.identity.actor, tool)).map((tool) => tool.name);
    for (const name of AUDIENCE_TOOLS) {
      expect(listed, name).not.toContain(name);
      expect(await t.raw(name, name === "describe_segment_rules" ? {} : { segmentId: ids.staticBig }, reader.identity), name).toBeNull();
    }
  });

  it("writing a segment needs email.write on top of persons.read; reading the language and estimating do not", async () => {
    const viewer = await connectStaff(h.db, ["persons.read"], "finance");
    const listed = TOOLS.filter((tool) => mayUse(viewer.identity.actor, tool)).map((tool) => tool.name);
    expect(listed).toEqual(expect.arrayContaining(["describe_segment_rules", "estimate_audience"]));
    const before = await segmentCount();
    for (const name of ["create_segment", "update_segment", "archive_segment"]) {
      expect(listed, name).not.toContain(name);
      expect(await t.raw(name, { name: "No", definition: tagRule("aud-big"), segmentId: ids.staticBig }, viewer.identity), name).toBeNull();
    }
    expect(await segmentCount()).toBe(before);
  });

  it("the three writes say so, and only archiving is marked destructive", () => {
    const hints = Object.fromEntries(TOOLS.filter((tool) => AUDIENCE_TOOLS.includes(tool.name)).map((tool) => [tool.name, describeTool(tool).annotations]));
    expect(hints.describe_segment_rules).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(hints.estimate_audience).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(hints.create_segment).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(hints.update_segment).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(hints.archive_segment).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });
});

describe("describe_segment_rules", () => {
  it("the fields with their comparators, the event kinds, the tags and the limits", async () => {
    const data = await t.run("describe_segment_rules");
    const fields = data.fields as { field: string; type: keyof typeof COMPARATORS_BY_TYPE; comparators: string[]; label: string; values?: string[] }[];
    expect(fields.map((f) => f.field)).toEqual(SEGMENT_FIELDS.map((f) => f.column));
    for (const f of fields) expect(f.comparators, f.field).toEqual([...COMPARATORS_BY_TYPE[f.type]]);
    expect(fields.find((f) => f.field === "status")).toMatchObject({ type: "enum", label: "Status", values: ["lead", "customer", "member"] });
    // Every comparator a field offers says what its value is.
    const values = data.comparatorValues as Record<string, string>;
    for (const cmp of new Set(fields.flatMap((f) => f.comparators))) expect(values[cmp], cmp).toBeTruthy();
    expect((data.events as { kind: string }[]).map((e) => e.kind)).toEqual([...SEGMENT_ALLOWED_EVENT_KINDS]);
    expect(data.limits).toMatchObject({ maxRules: SEGMENT_MAX_RULES, maxDepth: SEGMENT_MAX_DEPTH });
    expect((data.tags as { items: { key: string }[] }).items.map((x) => x.key)).toEqual(expect.arrayContaining(["aud-big", "aud-three"]));
    expect(Object.keys(data.shapes as object).sort()).toEqual(["consent", "event", "field", "group", "in_segment", "not", "tag"]);
    // The example is a rule the tools accept.
    expect(await t.run("estimate_audience", { definition: data.example, purpose: "newsletter" })).toHaveProperty("reachability");
    // No field can name a person.
    expect(fields.map((f) => f.field).filter((f) => /name|email|phone|customer_number|birth/.test(f))).toEqual([]);
    expect(JSON.stringify(data).length).toBeLessThan(MAX_RESULT_CHARS / 2);
    no("describe_segment_rules", data);
  });
});

describe("estimate_audience", () => {
  it("an unsaved rule: who matches, who can be mailed, by language and by reason", async () => {
    const data = await t.run("estimate_audience", { definition: tagRule("aud-big"), purpose: "newsletter" });
    expect(data).toMatchObject({
      source: "rule",
      excludedSegments: 0,
      reachability: [{ purpose: "newsletter", total: 10, reachable: 8, reachableByLocale: { "nl-BE": 7, "fr-BE": 1, en: 0 }, blockedByReason: { no_consent: 2 } }],
      warnings: [],
    });
    expect(data).not.toHaveProperty("note");
    no("estimate_audience (rule)", data);

    const all = await t.run("estimate_audience", { definition: tagRule("aud-big") });
    expect((all.reachability as { purpose: string; total: number; reachable: number }[]).map((r) => [r.purpose, r.total, r.reachable]).sort()).toEqual([
      ["b2b", 10, 0],
      ["events", 10, 0],
      ["member_comms", 10, 0],
      ["newsletter", 10, 8],
    ]);
    no("estimate_audience (all purposes)", all);
  });

  it("a saved segment, with and without exclusions", async () => {
    const data = await t.run("estimate_audience", { segmentId: ids.staticBig, purpose: "newsletter" });
    expect(data).toMatchObject({ source: "segment", segment: { id: ids.staticBig, name: "Ten by hand", kind: "static" }, reachability: [{ total: 10, reachable: 8 }] });
    const minus = await t.run("estimate_audience", { segmentId: ids.staticBig, excludeSegmentIds: [ids.staticFour], purpose: "newsletter" });
    expect(minus).toMatchObject({ excludedSegments: 1, reachability: [{ total: 6, reachable: 4 }] });
    const rule = await t.run("estimate_audience", { definition: tagRule("aud-big"), excludeSegmentIds: [ids.staticFour], purpose: "newsletter" });
    expect(rule).toMatchObject({ reachability: [{ total: 6, reachable: 4 }] });
    no("estimate_audience (segment)", [data, minus, rule]);
  });

  it("fewer than five matches give no counts: none, one and three read the same", async () => {
    const results = [];
    for (const key of ["aud-none", "aud-one", "aud-three"]) {
      const data = await t.run("estimate_audience", { definition: tagRule(key), purpose: "newsletter" });
      expect(data.reachability, key).toEqual([{ purpose: "newsletter", total: null, reachable: null, smallAudience: true }]);
      expect(String(data.note), key).toMatch(/Fewer than 5 people \(possibly none\)/);
      results.push(JSON.stringify(data));
    }
    expect(new Set(results).size).toBe(1);

    // Narrowing a large audience to a few people, by rule or by exclusion, is blurred the same way.
    const narrowed = await t.run("estimate_audience", { definition: { op: "and", rules: [tagRule("aud-big"), tagRule("aud-one")] }, purpose: "newsletter" });
    expect(narrowed.reachability).toEqual([{ purpose: "newsletter", total: null, reachable: null, smallAudience: true }]);
    const excluded = await t.run("estimate_audience", { segmentId: ids.staticFour, excludeSegmentIds: [await staticSegment(h.db, "One by hand", ids.big.slice(0, 1))], purpose: "newsletter" });
    expect(excluded.reachability).toEqual([{ purpose: "newsletter", total: null, reachable: null, smallAudience: true }]);
    // All purposes: no row of a small audience carries a number.
    const every = await t.run("estimate_audience", { definition: tagRule("aud-three") });
    expect(JSON.stringify(every.reachability)).not.toMatch(/:\d/);
    no("estimate_audience (small)", [narrowed, excluded, every]);
  });

  it("a static list of staff keeps its totals without a breakdown, as get_segment gives them", async () => {
    const data = await t.run("estimate_audience", { segmentId: ids.staticFour, purpose: "newsletter" });
    expect(data.reachability).toEqual([{ purpose: "newsletter", total: 4, reachable: 4 }]);
  });

  it("a tag that does not exist is named, since a small count would not say the rule matches nobody", async () => {
    const data = await t.run("estimate_audience", { definition: { op: "and", rules: [{ type: "tag", tagKey: "aud-typo", has: true }] }, purpose: "newsletter" });
    expect(data.warnings).toEqual([expect.stringMatching(/No tag 'aud-typo' exists/)]);
  });

  it("refusals say what to correct", async () => {
    expect(await t.refused("estimate_audience", {})).toMatch(/give either segmentId .* or definition/);
    expect(await t.refused("estimate_audience", { segmentId: ids.staticBig, definition: tagRule("aud-big") })).toMatch(/give either segmentId/);
    expect(await t.refused("estimate_audience", { segmentId: UNKNOWN })).toMatch(/^Not found/);
    expect(await t.refused("estimate_audience", { segmentId: ids.staticBig, excludeSegmentIds: [UNKNOWN] })).toMatch(/excluded segment does not exist[\s\S]*list_segments/);
    expect(await t.refused("estimate_audience", { definition: tagRule("aud-big"), excludeSegmentIds: [UNKNOWN] })).toMatch(/segment that does not exist/);

    // A person field is not part of the language; the path leads to the rule.
    const email = await t.refused("estimate_audience", { definition: { op: "and", rules: [{ type: "field", field: "status", cmp: "eq", value: "lead" }, { type: "field", field: "email", cmp: "eq", value: "a@example.com" }] } });
    expect(email).toMatch(/describe_segment_rules/);
    expect(email).toMatch(/- rules\[1\]: unknown field email/);
    // A wrong shape deep in the tree names the node and the key.
    const shape = await t.refused("estimate_audience", { definition: { op: "and", rules: [{ op: "or", rules: [{ type: "field", field: "visits" }, { type: "segment", id: "x" }] }] } });
    expect(shape).toMatch(/- rules\[0\]\.rules\[0\]\.cmp: /);
    expect(shape).toMatch(/- rules\[0\]\.rules\[1\]: unknown rule type segment/);
    expect(await t.refused("estimate_audience", { definition: { type: "field", field: "status", cmp: "contains_any", value: ["lead"] } })).toMatch(/comparator contains_any not allowed for enum/);
    expect(await t.refused("estimate_audience", { definition: { type: "in_segment", segmentId: UNKNOWN } })).toMatch(/segment that does not exist/);
    // Arguments that are not part of the tool are refused before anything runs.
    expect(await t.refused("estimate_audience", { definition: tagRule("aud-big"), personId: ids.big[0] })).toMatch(/Invalid arguments/);
  });
});

describe("create_segment", () => {
  it("saves a rule as a dynamic segment of the staff member, counted, with the link", async () => {
    const data = await t.run("create_segment", { name: "Big by rule", description: "Everyone with the tag", definition: tagRule("aud-big") });
    expect(data).toMatchObject({ name: "Big by rule", kind: "dynamic", memberCount: 10, warnings: [] });
    expect(data.link).toBe(`https://beam.test/admin/segments/${String(data.id)}`);
    const row = await segmentRow(String(data.id));
    expect(row).toMatchObject({ kind: "dynamic", name: "Big by rule", description: "Everyone with the tag", definition: tagRule("aud-big"), isArchived: false, lastCount: 10, createdByUserId: me.user.id });
    expect((await h.db.select().from(segmentMembers).where(eq(segmentMembers.segmentId, row.id))).length).toBe(10);
    // Audited as the staff member, like a save in the back-office.
    const [audit] = await h.db.select().from(auditLog).where(eq(auditLog.entityId, row.id));
    expect(audit).toMatchObject({ action: "segment.save", actor: { kind: "staff", id: me.user.id } });
    no("create_segment", data);

    // The saved segment reads back through the first tools, and estimates like its rule.
    expect(await t.run("get_segment", { segmentId: row.id, purpose: "newsletter" })).toMatchObject({ kind: "dynamic", memberCount: 10, reachability: [{ total: 10, reachable: 8 }] });
    expect(await t.run("estimate_audience", { segmentId: row.id, purpose: "newsletter" })).toMatchObject({ reachability: [{ total: 10, reachable: 8 }] });
  });

  it("a segment of fewer than five people is saved, and its size is given nowhere", async () => {
    const answers = [];
    for (const key of ["aud-none", "aud-one", "aud-three"]) {
      const { id, name: _name, link: _link, ...answer } = await t.run("create_segment", { name: `Small ${key}`, definition: tagRule(key) });
      expect(answer, key).toMatchObject({ kind: "dynamic", memberCount: null, smallAudience: true });
      expect(String(answer.note), key).toMatch(/Fewer than 5 people/);
      answers.push(JSON.stringify(answer));

      // Every way to read the saved segment back: no number under five.
      const segmentId = String(id);
      const listed = ((await t.run("list_segments")).segments as Record<string, unknown>[]).find((s) => s.id === segmentId);
      expect(listed, key).toMatchObject({ memberCount: null, smallAudience: true });
      const one = await t.run("get_segment", { segmentId });
      const estimate = await t.run("estimate_audience", { segmentId });
      for (const [tool, data] of Object.entries({ get_segment: one, estimate_audience: estimate })) {
        expect(JSON.stringify({ count: data.memberCount, reachability: data.reachability }), `${tool} ${key}`).not.toMatch(/:\d/);
      }
      no(`small segment ${key}`, [answer, listed, one, estimate]);
    }
    expect(new Set(answers).size).toBe(1);
  });

  it("refuses a rule that is not valid, and saves nothing", async () => {
    const before = await segmentCount();
    expect(await t.refused("create_segment", { name: "Bad", definition: { op: "and", rules: [{ type: "field", field: "last_name", cmp: "eq", value: "Janssens" }] } })).toMatch(/- rules\[0\]: unknown field last_name/);
    expect(await t.refused("create_segment", { name: "Bad", definition: tagRule("aud-big"), excludeSegmentIds: [UNKNOWN] })).toMatch(/Refused: /);
    expect(await t.refused("create_segment", { name: "", definition: tagRule("aud-big") })).toMatch(/Invalid arguments/);
    // A static segment (hand-picked members) cannot be made here: there is no way to say so.
    expect(await t.refused("create_segment", { name: "By hand", kind: "static", definition: tagRule("aud-big") })).toMatch(/Invalid arguments/);
    expect(await t.refused("create_segment", { name: "By hand", definition: tagRule("aud-big"), members: ids.big })).toMatch(/Invalid arguments/);
    expect(await segmentCount()).toBe(before);
  });
});

describe("update_segment", () => {
  it("changes what is given and recounts; the rest stays", async () => {
    const created = await t.run("create_segment", { name: "To change", description: "Before", definition: tagRule("aud-big") });
    const segmentId = String(created.id);
    const renamed = await t.run("update_segment", { segmentId, name: "Changed" });
    expect(renamed).toMatchObject({ id: segmentId, name: "Changed", memberCount: 10 });
    expect(await segmentRow(segmentId)).toMatchObject({ name: "Changed", description: "Before", definition: tagRule("aud-big") });

    const narrowed = await t.run("update_segment", { segmentId, definition: tagRule("aud-three"), description: "" });
    expect(narrowed).toMatchObject({ memberCount: null, smallAudience: true });
    expect(await segmentRow(segmentId)).toMatchObject({ name: "Changed", description: null, definition: tagRule("aud-three"), lastCount: 3 });

    const excluded = await t.run("update_segment", { segmentId, definition: tagRule("aud-big"), excludeSegmentIds: [ids.staticFour] });
    expect(excluded).toMatchObject({ memberCount: 6 });
    expect((await segmentRow(segmentId)).excludeSegmentIds).toEqual([ids.staticFour]);
    no("update_segment", [renamed, narrowed, excluded]);
  });

  it("refuses static and archived segments, unknown ids and rules that are not valid", async () => {
    const hand = await segmentRow(ids.staticBig);
    expect(await t.refused("update_segment", { segmentId: ids.staticBig, name: "Mine now" })).toMatch(/static segment[\s\S]*admin\/segments/);
    expect(await t.refused("update_segment", { segmentId: ids.staticBig, definition: tagRule("aud-one") })).toMatch(/static segment/);
    expect(await segmentRow(ids.staticBig)).toEqual(hand);

    expect(await t.refused("update_segment", { segmentId: UNKNOWN, name: "x" })).toMatch(/^Not found/);
    const created = await t.run("create_segment", { name: "Soon archived", definition: tagRule("aud-big") });
    expect(await t.refused("update_segment", { segmentId: created.id, definition: { type: "tag", tagKey: "aud-big" } })).toMatch(/- has: /);
    expect(await t.refused("update_segment", { segmentId: created.id, definition: { type: "in_segment", segmentId: created.id } })).toMatch(/refers back to this one/);
    await t.run("archive_segment", { segmentId: created.id });
    expect(await t.refused("update_segment", { segmentId: created.id, name: "Back" })).toMatch(/archived/);
  });
});

describe("a rule that names a person", () => {
  it("is not written through the connector, is not part of the language, and is not rewritten where BEAM holds one", async () => {
    const byOwner = { op: "and", rules: [{ type: "event", kind: "booking.confirmed", where: { owner_person_id: ids.big[0] } }] };
    expect(await t.refused("estimate_audience", { definition: byOwner })).toMatch(/cannot name a person/);
    const before = await segmentCount();
    expect(await t.refused("create_segment", { name: "By owner", definition: byOwner })).toMatch(/cannot name a person/);
    expect(await segmentCount()).toBe(before);
    expect(JSON.stringify((await t.run("describe_segment_rules")).events)).not.toMatch(/person_id/);

    // A segment staff built in BEAM with such a rule: shown without the person and said so, renamed, but its rule is not replaced.
    const stored = await insertSegment(h.db, { name: "Guests of an owner", definition: byOwner });
    const shown = await t.run("get_segment", { segmentId: stored, purpose: "newsletter" });
    expect(shown.definition).toEqual({ op: "and", rules: [{ type: "event", kind: "booking.confirmed", where: {} }] });
    expect(String(shown.definitionNote)).toMatch(/names a person/);
    no("get_segment (person rule)", shown);
    expect(await t.refused("update_segment", { segmentId: stored, definition: tagRule("aud-big") })).toMatch(/names a person[\s\S]*admin\/segments/);
    await t.run("update_segment", { segmentId: stored, name: "Guests, renamed" });
    expect(await segmentRow(stored)).toMatchObject({ name: "Guests, renamed", definition: byOwner });
    // A rule without a person carries no such note.
    expect(await t.run("get_segment", { segmentId: ids.staticBig, purpose: "newsletter" })).not.toHaveProperty("definitionNote");
  });
});

describe("archive_segment", () => {
  it("archives a dynamic segment; nothing is deleted", async () => {
    const created = await t.run("create_segment", { name: "To retire", definition: tagRule("aud-big") });
    const data = await t.run("archive_segment", { segmentId: created.id });
    expect(data).toEqual({ id: created.id, name: "To retire", isArchived: true });
    no("archive_segment", data);
    expect(await segmentRow(String(created.id))).toMatchObject({ isArchived: true, name: "To retire" });
    expect(((await t.run("list_segments")).segments as { id: string }[]).some((s) => s.id === created.id)).toBe(false);
  });

  it("refuses a static segment and a segment a campaign still uses", async () => {
    expect(await t.refused("archive_segment", { segmentId: ids.staticBig })).toMatch(/static segment/);
    expect((await segmentRow(ids.staticBig)).isArchived).toBe(false);

    const created = await t.run("create_segment", { name: "In use", definition: tagRule("aud-big") });
    const author = await staff(h.db);
    await campaignRow(h.db, { templateId: await publishedTemplate(h.db), createdByUserId: author.id, segmentId: String(created.id), status: "scheduled", scheduledAt: new Date(Date.now() + 3_600_000) });
    expect(await t.refused("archive_segment", { segmentId: created.id })).toMatch(/used by a campaign/);
    expect((await segmentRow(String(created.id))).isArchived).toBe(false);
    expect(await t.refused("archive_segment", { segmentId: UNKNOWN })).toMatch(/^Not found/);
  });
});
