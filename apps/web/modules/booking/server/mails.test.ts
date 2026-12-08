/** The mails of one booking: what was sent, what is planned, and sending one again. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@beam/db";
import { createTestDb, makePerson, makeUser } from "@beam/db/testing";
import { makeCtx, resetRuntime, staffActor } from "@/lib/testing";
import { DAY, HOUR, openSession, setBookingRules } from "./booking-p3a.fixtures";
import { rawBooking } from "./booking-p3b.fixtures";
import { listBookingMails, plannedReminders, sendBookingMailNow } from "./mails";

let h: DbHandle;
let userId: string;
beforeAll(async () => {
  h = await createTestDb();
  await setBookingRules(h.db);
  userId = (await makeUser(h.db)).id;
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const staff = (now: Date) => makeCtx(h.db, { actor: staffActor({ userId, permissions: ["bookings.write"] }), now } as never);

describe("plannedReminders", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  const session = { kind: "day", status: "open", startsAt: new Date("2026-12-10T10:00:00Z") };
  const rules = { reminder_hours_before: { day: [2, 24, 72], night: [48], event: [] } };
  it("lists the offsets still to come, first one first", () => {
    expect(plannedReminders({ status: "confirmed", createdAt: new Date("2026-12-01T10:00:00Z") }, session, rules, now).map((d) => d.toISOString())).toEqual(["2026-12-09T10:00:00.000Z", "2026-12-10T08:00:00.000Z"]);
  });
  it("is empty for a booking that does not stand, and for an event", () => {
    const created = new Date("2026-12-01T10:00:00Z");
    expect(plannedReminders({ status: "cancelled", createdAt: created }, session, rules, now)).toEqual([]);
    expect(plannedReminders({ status: "confirmed", createdAt: created }, { ...session, kind: "event" }, rules, now)).toEqual([]);
    expect(plannedReminders({ status: "confirmed", createdAt: created }, { ...session, status: "cancelled" }, rules, now)).toEqual([]);
  });
});

describe("sendBookingMailNow", () => {
  it("sends each mail once per minute and lists it with the booking, not with another one", async () => {
    const now = new Date();
    const session = await openSession(h.db, { startsAt: new Date(now.getTime() + 3 * DAY) });
    const person = await makePerson(h.db);
    const booking = await rawBooking(h.db, { sessionId: session.id, personId: person.id });
    const other = await rawBooking(h.db, { sessionId: session.id });
    await sendBookingMailNow(staff(now), { bookingId: booking.id, mail: "confirmation" });
    await sendBookingMailNow(staff(now), { bookingId: booking.id, mail: "reminder" });
    await sendBookingMailNow(staff(now), { bookingId: booking.id, mail: "reminder" });
    expect((await listBookingMails(h.db, booking.id)).map((m) => m.kind).sort()).toEqual(["confirmation", "reminder"]);
    expect(await listBookingMails(h.db, other.id)).toEqual([]);
    await sendBookingMailNow(staff(new Date(now.getTime() + HOUR)), { bookingId: booking.id, mail: "reminder" });
    expect(await listBookingMails(h.db, booking.id)).toHaveLength(3);
  });

  it("refuses a cancelled booking, a past visit and a client without an address", async () => {
    const now = new Date();
    const session = await openSession(h.db, { startsAt: new Date(now.getTime() + 3 * DAY) });
    const cancelled = await rawBooking(h.db, { sessionId: session.id, status: "cancelled", cancelledAt: now, cancelReasonCode: "staff" });
    const booking = await rawBooking(h.db, { sessionId: session.id });
    const silent = await rawBooking(h.db, { sessionId: session.id, personId: (await makePerson(h.db, { email: null })).id });
    await expect(sendBookingMailNow(staff(now), { bookingId: cancelled.id, mail: "reminder" })).rejects.toMatchObject({ message: "mail_not_possible" });
    await expect(sendBookingMailNow(staff(new Date(now.getTime() + 4 * DAY)), { bookingId: booking.id, mail: "confirmation" })).rejects.toMatchObject({ message: "mail_not_possible" });
    await expect(sendBookingMailNow(staff(now), { bookingId: silent.id, mail: "reminder" })).rejects.toMatchObject({ message: "no_recipient" });
  });
});
