/**
 * The automation tools of the Claude connector, read only: the list, and one automation with its
 * trigger, steps and the templates its email steps send. The permission, an unknown id, and no
 * person in a result: counts of enrolments, never who is enrolled, and no person id or webhook
 * secret from a definition.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, makePerson } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { automationEnrolments, automations, emailTemplates } from "@beam/db/schema";
import type { Definition } from "@beam/core/automation";

process.env.APP_URL = "https://beam.test";
vi.mock("next/server", () => ({ after: () => undefined }));

const { eq, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { publishedTemplate } = await import("@/modules/email/email-p6.fixtures");
const { def, makeAutomation, makeGroup } = await import("@/modules/automation/engine/automation-p2.fixtures");
const { connectStaff, expectNoPerson, toolRunner } = await import("./test-helpers");
const { describeTool, mayUse } = await import("./registry");
const { TOOLS } = await import("./tools");

const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";

let h: DbHandle;
let me: Awaited<ReturnType<typeof connectStaff>>;
let needles: string[] = [];
const id: Record<string, string> = {};
let templateSlug = "";
let enrol: (personId: string) => Promise<unknown>;
const t = toolRunner(
  () => h.db,
  () => me.identity,
);
const no = (name: string, data: unknown) => expectNoPerson(name, data, [...needles, me.user.id, me.user.email]);

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  me = await connectStaff(h.db, ["email.write", "reports.read"]);
  const person = await makePerson(h.db, { firstName: "Zzautofirst", lastName: "Zzautolast", email: "zzauto.person@example.com" });
  needles = [person.id, "Zzautofirst", "Zzautolast", "zzauto.person@example.com", "s3cr3t-token"];

  const templateId = await publishedTemplate(h.db);
  templateSlug = (await h.db.select({ slug: emailTemplates.slug }).from(emailTemplates).where(eq(emailTemplates.id, templateId)))[0]!.slug;
  id.template = templateId;
  const group = await makeGroup(h.db, { name: "Welcome journeys" });
  const welcome: Definition = {
    schema_version: 1,
    trigger: { event: "booking.confirmed", where: { "data.owner_person_id": person.id, "data.is_first_booking": true } },
    anchor: "enrolment",
    re_entry: "never",
    exit_on: ["membership.started"],
    steps: [
      { key: "hello", type: "email", template: templateSlug, at: { from: "enrolment", minutes: 60 } },
      { key: "nudge", type: "email", template: "not-written-yet", send_as: "marketing", at: { from: "enrolment", minutes: 4320 } },
      { key: "tell", type: "webhook", url: "https://hooks.example.com/in/s3cr3t-token?key=s3cr3t-token" },
      { key: "mark", type: "tag", tag: "welcomed" },
    ],
  };
  const a = await makeAutomation(h.db, { slug: "mcp-welcome", group, definition: welcome });
  id.welcome = a.id;
  enrol = (personId) => h.db.insert(automationEnrolments).values({ automationId: a.id, automationVersionId: a.versionId!, personId, groupId: a.groupId, source: "staff", nextStepKey: "hello", nextStepAt: new Date() });
  await enrol(person.id);
  id.paused = (await makeAutomation(h.db, { slug: "mcp-paused", group, status: "paused", isMarketing: false })).id;
  id.draft = (await makeAutomation(h.db, { slug: "mcp-draft-only", group, unpublished: true, draftDefinition: def({ trigger: { manual: true } }) })).id;
}, 120_000);
afterAll(async () => {
  resetRuntime();
  await h.close();
});

describe("permissions", () => {
  it("needs automations.write or reports.read: not listed and not callable without", async () => {
    const editor = await connectStaff(h.db, ["email.write", "persons.read"], "sales");
    const listed = TOOLS.filter((tool) => mayUse(editor.identity.actor, tool)).map((tool) => tool.name);
    for (const name of ["list_automations", "get_automation"]) {
      expect(listed, name).not.toContain(name);
      expect(await t.raw(name, { automationId: id.welcome }, editor.identity), name).toBeNull();
    }
    const builder = await connectStaff(h.db, ["email.write", "automations.write"], "management");
    expect(await t.run("list_automations", {}, builder.identity)).toHaveProperty("automations");
  });

  it("both tools read, and no tool changes an automation", () => {
    const names = TOOLS.filter((tool) => /automation/.test(tool.name)).map((tool) => tool.name);
    expect(names.sort()).toEqual(["get_automation", "list_automations"]);
    for (const tool of TOOLS.filter((x) => names.includes(x.name))) expect(describeTool(tool).annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  });
});

describe("list_automations", () => {
  it("name, status, purpose, group, kind of trigger and how many people are in it", async () => {
    const data = await t.run("list_automations");
    expect(data).toMatchObject({ page: 1, pageSize: 50 });
    const rows = data.automations as Record<string, unknown>[];
    expect(rows.find((r) => r.id === id.welcome)).toEqual({
      id: id.welcome,
      slug: "mcp-welcome",
      name: "mcp-welcome",
      status: "active",
      isMarketing: true,
      purpose: "newsletter",
      group: "Welcome journeys",
      category: "bookings",
      currentVersion: 1,
      // One person is in it: fewer than five people ever entered, so no count.
      activeEnrolments: null,
      smallAudience: true,
    });
    expect(rows.find((r) => r.id === id.draft)).toMatchObject({ status: "draft", currentVersion: null, activeEnrolments: null, smallAudience: true });
    no("list_automations", data);

    expect(((await t.run("list_automations", { status: "paused" })).automations as { id: string }[]).map((r) => r.id)).toEqual([id.paused]);
    expect(((await t.run("list_automations", { q: "MCP-WEL" })).automations as { id: string }[]).map((r) => r.id)).toEqual([id.welcome]);
    expect(await t.refused("list_automations", { status: "running" })).toMatch(/Invalid arguments/);
  });
});

describe("get_automation", () => {
  it("the trigger, the steps and the templates the email steps send; no person id, no webhook secret", async () => {
    const data = await t.run("get_automation", { automationId: id.welcome });
    expect(data).toMatchObject({
      id: id.welcome,
      slug: "mcp-welcome",
      status: "active",
      purpose: "newsletter",
      group: { name: "Welcome journeys" },
      version: { number: 1 },
      hasUnpublishedDraft: false,
      definitionSource: "published",
      stats: { smallAudience: true },
      link: `https://beam.test/admin/automations/${id.welcome}`,
    });
    const definition = data.definition as Definition & { trigger: { where: Record<string, unknown> } };
    // The person a trigger filter names is gone; the rest of the filter stays.
    expect(definition.trigger).toEqual({ event: "booking.confirmed", where: { "data.is_first_booking": true } });
    expect(definition.steps.map((s) => [s.key, s.type])).toEqual([
      ["hello", "email"],
      ["nudge", "email"],
      ["tell", "webhook"],
      ["mark", "tag"],
    ]);
    expect(definition.steps.find((s) => s.type === "webhook")).toMatchObject({ url: "hooks.example.com" });
    expect(data.emailSteps).toEqual([
      { stepKey: "hello", template: templateSlug, sendAs: null, templateInBeam: { id: id.template, name: templateSlug, kind: "marketing", status: "published", isSystem: false } },
      { stepKey: "nudge", template: "not-written-yet", sendAs: "marketing", templateInBeam: null },
    ]);
    no("get_automation", data);

    // The template an email step names opens with the template tools.
    expect(await t.run("get_template", { templateId: id.template, version: "current", locale: "en" }, (await connectStaff(h.db, ["email.write", "reports.read"])).identity)).toMatchObject({ slug: templateSlug });
  });

  it("an automation that was never published shows its draft; an unknown id is not found; nothing was changed", async () => {
    const before = await h.db.select().from(automations);
    expect(await t.run("get_automation", { automationId: id.draft })).toMatchObject({ status: "draft", version: null, definitionSource: "draft", definition: { trigger: { manual: true } }, emailSteps: [] });
    expect(await t.refused("get_automation", { automationId: UNKNOWN })).toMatch(/^Not found/);
    expect(await t.refused("get_automation", { automationId: id.welcome, status: "paused" })).toMatch(/Invalid arguments/);
    expect(await h.db.select().from(automations)).toEqual(before);
  });

  it("an automation too long for one result shows its first steps and says how many are left", async () => {
    const steps = Array.from({ length: 40 }, (_, i) => ({ key: `slack${i}`, type: "notify_slack" as const, text: `Step ${i} ${"x".repeat(1990)}` }));
    const long = await makeAutomation(h.db, { slug: "mcp-long", group: await makeGroup(h.db, { name: "Long journeys" }), definition: def({ steps }) });
    const data = await t.run("get_automation", { automationId: long.id });
    const shown = (data.definition as Definition).steps;
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(40);
    expect(shown.map((s) => s.key)).toEqual(steps.slice(0, shown.length).map((s) => s.key));
    expect(String(data.stepsCut)).toMatch(new RegExp(`first ${shown.length} of 40 steps`));
  });

  it("gives no counts until five people entered, then all of them", async () => {
    const one = await t.run("get_automation", { automationId: id.welcome });
    expect(JSON.stringify(one.stats)).not.toMatch(/:\d/);
    expect(String((one.stats as { note: string }).note)).toMatch(/Fewer than 5 people/);

    for (const i of [1, 2, 3, 4]) {
      const p = await makePerson(h.db, { email: `zzauto.more${i}@example.com` });
      needles.push(p.id);
      await enrol(p.id);
    }

    expect((await t.run("get_automation", { automationId: id.welcome })).stats).toMatchObject({ activeCount: 5, completedCount: 0, exitedCount: 0 });
    const listed = ((await t.run("list_automations", { q: "mcp-welcome" })).automations as Record<string, unknown>[])[0];
    expect(listed).toMatchObject({ id: id.welcome, activeEnrolments: 5 });
    expect(listed).not.toHaveProperty("smallAudience");
    expect(listed).not.toHaveProperty("enrolments");
    no("automations (counted)", listed);
  });
});
