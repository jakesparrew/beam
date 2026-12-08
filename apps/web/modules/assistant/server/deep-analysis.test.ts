/**
 * "Run deep analysis" on the client profile: what may leave BEAM (no name, contact details, sensitive
 * or health texts), the counted figures, the saved report and the state the page polls.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createGatewayFake } from "@beam/integrations/anthropic";
import { createTestDb, makePerson } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { assistantActions, inboxMessages, inboxThreads, jobs, personStats } from "@beam/db/schema";

process.env.SENSITIVE_DATA_KEY_V1 ??= randomBytes(32).toString("base64");
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => undefined }));

const { DEEP_JOB, DEEP_STALE_MS, deepState, getReports, maskNames, runDeepAnalysis, shorten } = await import("./deep-analysis");
const { spendByMonth } = await import("./insights");
const { setChatClient } = await import("./client");
const { getPersonInsightPanel } = await import("../api");
const { getPersonRanks } = await import("@/modules/ops/api");
const { maskContacts } = await import("@/modules/crm/inbox/client-log");
const { eq, setAppDb } = await import("@/lib/ctx");
const { makeJobCtx, resetRuntime } = await import("@/lib/testing");

const answer = {
  persona: "Trouwe gast",
  headline: "Komt vaak, koopt weinig.",
  summary: "Een vaste klant.",
  findings: [{ topic: "booking", title: "Komt op vrijdag", text: "Drie van de vier bezoeken." }],
  approach: { channel: "E-mail", moment: "Vrijdagochtend", tip: "Verwijs naar de nacht." },
  recommendations: [
    { type: "task", title: "Bel deze klant", reason: "Omdat" },
    { type: "tag", tag: "not-a-tag", title: "Label", reason: "Omdat" },
  ],
};

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db as never);
});
afterAll(async () => {
  setChatClient(undefined);
  resetRuntime();
  await h.close();
});

describe("figures", () => {
  it("adds what was paid per Brussels month, twelve months, without unpaid or older orders", () => {
    const months = spendByMonth(
      [
        { status: "paid", paidAt: new Date("2026-11-30T23:30:00Z"), totalCents: 5000 }, // 1 December 00:30 in Brussels
        { status: "partially_refunded", paidAt: new Date("2026-01-10T10:00:00Z"), totalCents: 2000 },
        { status: "refunded", paidAt: new Date("2026-01-10T10:00:00Z"), totalCents: 900 },
        { status: "paid", paidAt: new Date("2025-12-31T10:00:00Z"), totalCents: 700 },
        { status: "paid", paidAt: new Date("2025-11-01T10:00:00Z"), totalCents: 100 },
      ],
      new Date("2026-12-08T10:00:00Z"),
    );
    expect(months).toHaveLength(12);
    expect([months[0]!.month, months.at(-1)!.month]).toEqual(["2026-01", "2026-12"]);
    expect(months.filter((m) => m.cents)).toEqual([{ month: "2026-01", cents: 2000 }, { month: "2026-12", cents: 5000 }]);
  });

  it("ranks a client among the customers with spending or visits, not among all contacts", async () => {
    const people = await Promise.all([0, 1, 2, 3, 4].map(() => makePerson(h.db)));
    const rows = [
      { revenueCents: 0, visits: 0 },
      { revenueCents: 1000, visits: 1 },
      { revenueCents: 2000, visits: 1 },
      { revenueCents: 3000, visits: 5 },
      { revenueCents: 9000, visits: 0 },
    ];
    await h.db.insert(personStats).values(people.map((p, i) => ({ personId: p.id, ...rows[i]! })));
    expect(await getPersonRanks(h.db, people[0]!.id)).toEqual({ spend: null, visits: null });
    expect(await getPersonRanks(h.db, people[1]!.id)).toEqual({ spend: 0, visits: 0 });
    expect(await getPersonRanks(h.db, people[3]!.id)).toEqual({ spend: 66, visits: 99 });
    expect(await getPersonRanks(h.db, people[4]!.id)).toEqual({ spend: 99, visits: null });
    expect(await getPersonRanks(h.db, randomUUID())).toEqual({ spend: null, visits: null });
  });
});

describe("what leaves BEAM", () => {
  it("masks the client's names as whole words, and addresses, links and phone numbers", () => {
    expect(maskNames("Dag Sarah, mevrouw De Smet. Sarahs jas.", ["Sarah", "De Smet"])).toBe("Dag [client], mevrouw [client] [client]. Sarahs jas.");
    expect(maskNames("Niets", [null, ""])).toBe("Niets");
    expect(maskContacts("Bel +32 470 12 34 56 of mail jan@voorbeeld.be, zie https://beam.be/x?t=1 om 14:30 op 20/11")).toBe("Bel [number] of mail [email], zie [link] om 14:30 op 20/11");
  });

  it("sends the file without name, contact details, sensitive or health messages, and saves the report", async () => {
    const now = new Date();
    const p = await makePerson(h.db, { firstName: "Sarah", lastName: "Verhoeven", email: "sarah.verhoeven@example.com", phone: "+32470123456" });
    const threads = await h.db
      .insert(inboxThreads)
      .values([
        { channel: "email", personId: p.id, subject: "Vraag over de nacht", status: "open", lastMessageAt: now },
        { channel: "email", personId: p.id, subject: "Vertrouwelijk", status: "open", lastMessageAt: now, isSensitive: true },
      ])
      .returning();
    await h.db.insert(inboxMessages).values([
      { threadId: threads[0]!.id, direction: "in", body: "Kan ik vrijdag komen? Groeten, Sarah (sarah.verhoeven@example.com)", occurredAt: now },
      { threadId: threads[0]!.id, direction: "in", body: "Ik heb kanker en neem medicatie.", occurredAt: now },
      { threadId: threads[1]!.id, direction: "in", body: "Dit is geheim.", occurredAt: now },
    ]);

    const fake = createGatewayFake({ script: () => ({ text: JSON.stringify(answer) }) });
    setChatClient(fake);
    await runDeepAnalysis(makeJobCtx(h.db as never, DEEP_JOB), { person_id: p.id, locale: "nl-BE" });

    const sent = JSON.stringify(fake.calls);
    expect(sent).toContain("Kan ik vrijdag komen?");
    for (const secret of ["Sarah", "Verhoeven", "example.com", "470123456", "kanker", "geheim", "Vertrouwelijk", p.id]) expect(sent).not.toContain(secret);

    const { report, history } = await getReports(h.db, p.id);
    expect(history).toHaveLength(1);
    expect(report!.advice).toMatchObject({ persona: "Trouwe gast", report: { headline: "Komt vaak, koopt weinig.", read: { messages: 1, withheld: 2 } } });
    // The invented tag is dropped, the task stays and can be carried out.
    expect(report!.advice.recommendations.map((r) => [r.type, r.status])).toEqual([["task", "open"]]);

    const staff = await getPersonInsightPanel(h.db, p.id, { withReport: true });
    expect(staff.advice!.actionId).toBe(report!.actionId);
    expect((await getPersonInsightPanel(h.db, p.id, { withReport: false })).advice).toBeNull();
  });

  it("stores nothing for an answer it cannot read, and nothing for an unknown client", async () => {
    const p = await makePerson(h.db);
    const fake = createGatewayFake({ script: () => ({ text: "Sorry, dat lukt niet." }) });
    setChatClient(fake);
    await runDeepAnalysis(makeJobCtx(h.db as never, DEEP_JOB), { person_id: p.id, locale: "en" });
    await runDeepAnalysis(makeJobCtx(h.db as never, DEEP_JOB), { person_id: randomUUID(), locale: "en" });
    expect(fake.calls).toHaveLength(1);
    expect(await h.db.select().from(assistantActions).where(eq(assistantActions.personId, p.id))).toEqual([]);
  });
});

describe("the state the page polls", () => {
  it("is running while the job is, failed when it ended without a report, idle with one", async () => {
    const p = await makePerson(h.db);
    const now = new Date();
    expect(await deepState(h.db, p.id, now)).toEqual({ state: "idle", startedAt: null });
    const [job] = await h.db
      .insert(jobs)
      .values({ kind: DEEP_JOB, lane: "bulk", payload: { person_id: p.id, locale: "en" }, idempotencyKey: `assistant.deep:${p.id}:1`, status: "pending", createdAt: new Date(now.getTime() - 60_000) } as never)
      .returning();
    expect((await deepState(h.db, p.id, now)).state).toBe("running");
    expect((await deepState(h.db, p.id, new Date(now.getTime() + DEEP_STALE_MS))).state).toBe("failed");
    await h.db.update(jobs).set({ status: "succeeded" } as never).where(eq(jobs.id, job!.id));
    expect((await deepState(h.db, p.id, now)).state).toBe("failed");
    await h.db.insert(assistantActions).values({ personId: p.id, kind: "profile_advice", detail: { report: {} } });
    expect((await deepState(h.db, p.id, now)).state).toBe("idle");
  });
});

it("a long text ends on a whole word", () => {
  expect(shorten("  Bel de klant  ", 20)).toBe("Bel de klant");
  expect(shorten("Bel de klant persoonlijk op zaterdag", 20)).toBe("Bel de klant…");
});
