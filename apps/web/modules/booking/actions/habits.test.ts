/**
 * Daily habits: `booking.toggle_habit` changes only today and only the signed-in guest's own
 * ticks, idempotently; the salt bath shows (and can be ticked) only on the day of a session and
 * the day after; `getHabitDay` reads the ticks back with the week and the streak. "Now" is pinned
 * to Wed 25 Nov 2026, 10:00 Brussels.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DbHandle } from "@beam/db";
import { habitTicks } from "@beam/db/schema";
import { createTestDb, makeUser } from "@beam/db/testing";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
      set: (name: string, value: string) => void jar.set(name, value),
      delete: (name: string) => void jar.delete(name),
    }),
  headers: () => Promise.resolve(new Headers({ "x-forwarded-for": "192.0.2.10" })),
}));
vi.mock("next/server", () => ({ after: () => undefined }));

const NOW = new Date("2026-11-25T09:00:00Z");
vi.useFakeTimers({ toFake: ["Date"], now: NOW });

const { toggleHabit } = await import("./wellbeing");
const { getHabitDay } = await import("../api/habits");
const { createAuthSession, SESSION_COOKIE } = await import("@/lib/auth");
const { eq, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { openSession } = await import("../server/booking-p3a.fixtures");
const { rawBooking } = await import("../server/booking-p3b.fixtures");

let h: DbHandle;

async function asCustomer(): Promise<string> {
  const user = await makeUser(h.db, { audience: "customer" });
  const { token } = await createAuthSession(h.db, { userId: user.id, audience: "customer", roleKey: null, now: new Date() });
  jar.set(SESSION_COOKIE, token);
  return user.personId!;
}

const ticksOf = (personId: string) => h.db.select().from(habitTicks).where(eq(habitTicks.personId, personId));

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  vi.useRealTimers();
  resetRuntime();
  await h.close();
});
beforeEach(() => jar.clear());

describe("booking.toggle_habit", () => {
  it("ticks today's habit for the signed-in guest, idempotently, and unticks it", async () => {
    const me = await asCustomer();
    expect(await toggleHabit({ habitKey: "water", onDate: "2026-11-25", done: true })).toEqual({ ok: true, data: { done: true } });
    expect(await toggleHabit({ habitKey: "water", onDate: "2026-11-25", done: true })).toMatchObject({ ok: true });
    expect(await ticksOf(me)).toEqual([expect.objectContaining({ onDate: "2026-11-25", habitKey: "water" })]);
    expect(await toggleHabit({ habitKey: "water", onDate: "2026-11-25", done: false })).toMatchObject({ ok: true, data: { done: false } });
    expect(await toggleHabit({ habitKey: "water", onDate: "2026-11-25", done: false })).toMatchObject({ ok: true });
    expect(await ticksOf(me)).toEqual([]);
  });

  it("refuses any other day than today (Brussels)", async () => {
    const me = await asCustomer();
    expect(await toggleHabit({ habitKey: "water", onDate: "2026-11-24", done: true })).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await toggleHabit({ habitKey: "water", onDate: "2026-11-26", done: true })).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await ticksOf(me)).toEqual([]);
  });

  it("writes only the signed-in guest's own ticks and needs a customer session", async () => {
    const other = await asCustomer();
    await toggleHabit({ habitKey: "walk", onDate: "2026-11-25", done: true });
    const me = await asCustomer();
    // The input has no person: a second guest's untick never touches the first guest's row.
    await toggleHabit({ habitKey: "walk", onDate: "2026-11-25", done: false });
    expect(await ticksOf(other)).toHaveLength(1);
    expect(await ticksOf(me)).toEqual([]);
    jar.clear();
    expect(await toggleHabit({ habitKey: "walk", onDate: "2026-11-25", done: true })).toMatchObject({ ok: false, error: { code: "unauthorized" } });
  });

  it("shows and accepts the salt bath only on a session day and the day after", async () => {
    const me = await asCustomer();
    expect(await toggleHabit({ habitKey: "salt_bath", onDate: "2026-11-25", done: true })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect((await getHabitDay(h.db, me, NOW)).items.map((i) => i.key)).not.toContain("salt_bath");
    // A day session yesterday at 14:00 Brussels: today is the day after.
    const s = await openSession(h.db, { kind: "day", startsAt: new Date("2026-11-24T13:00:00Z") });
    await rawBooking(h.db, { sessionId: s.id, personId: me });
    expect((await getHabitDay(h.db, me, NOW)).items.map((i) => i.key)).toContain("salt_bath");
    expect(await toggleHabit({ habitKey: "salt_bath", onDate: "2026-11-25", done: true })).toMatchObject({ ok: true });
    // Two days later it is gone again.
    expect((await getHabitDay(h.db, me, new Date("2026-11-26T09:00:00Z"))).items.map((i) => i.key)).not.toContain("salt_bath");
  });

  it("a cancelled booking does not bring the salt bath", async () => {
    const me = await asCustomer();
    const s = await openSession(h.db, { kind: "day", startsAt: new Date("2026-11-25T13:00:00Z") });
    await rawBooking(h.db, { sessionId: s.id, personId: me, status: "cancelled", cancelledAt: NOW, cancelReasonCode: "customer" });
    expect((await getHabitDay(h.db, me, NOW)).items.map((i) => i.key)).not.toContain("salt_bath");
  });
});

describe("getHabitDay", () => {
  it("reads the done count, the week and the streak from the ticks", async () => {
    const me = await asCustomer();
    const daily = ["water", "rest", "walk", "screens_off"];
    await h.db.insert(habitTicks).values([
      ...daily.map((habitKey) => ({ personId: me, onDate: "2026-11-23", habitKey })),
      ...daily.map((habitKey) => ({ personId: me, onDate: "2026-11-24", habitKey })),
      { personId: me, onDate: "2026-11-25", habitKey: "water" },
    ]);
    const day = await getHabitDay(h.db, me, NOW);
    expect([day.done, day.total, day.streak]).toEqual([1, 4, 2]);
    expect(day.week.map((d) => d.complete)).toEqual([true, true, false, false, false, false, false]);
    for (const k of daily.slice(1)) await toggleHabit({ habitKey: k, onDate: "2026-11-25", done: true });
    expect((await getHabitDay(h.db, me, NOW)).streak).toBe(3);
  });
});
