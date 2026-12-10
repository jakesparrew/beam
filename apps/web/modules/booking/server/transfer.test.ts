/** "Pass the ticket on": the seat moves with a new code, both timelines know, a webinar seat stays. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@beam/db";
import { activityEvents, bookings, persons, sessions } from "@beam/db/schema";
import { createTestDb, makePerson } from "@beam/db/testing";
import { eq, setAppDb } from "@/lib/ctx";
import { makeCtx, resetRuntime } from "@/lib/testing";
import { addBooking } from "../actions/booking-p2.fixtures";
import { transferSeat } from "./transfer";

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const event = async (eventCategory: "lecture" | "webinar") => {
  const startsAt = new Date(Date.now() + 5 * 86_400_000);
  const [s] = await h.db
    .insert(sessions)
    .values({ kind: "event", eventCategory, title: { "nl-BE": "Lezing" }, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), capacitySeats: 30, creditCost: 0, publishedAt: new Date() })
    .returning();
  return s!;
};

describe("transferSeat", () => {
  it("moves the seat to the new person with a new check-in code and tells both timelines", async () => {
    const s = await event("lecture");
    const an = await makePerson(h.db, { email: "an.holder@example.com" });
    const seat = await addBooking(h.db, s.id, { personId: an.id, paidWith: "free" });
    const before = (await h.db.select().from(bookings).where(eq(bookings.id, seat.id)))[0]!;

    const { personId } = await transferSeat(makeCtx(h.db), { bookingId: seat.id, email: "bo.new@example.com", firstName: "Bo", lastName: "Nieuw", by: "customer", holderPersonId: an.id });
    const after = (await h.db.select().from(bookings).where(eq(bookings.id, seat.id)))[0]!;
    expect(after.personId).toBe(personId);
    expect(after.checkinCode).not.toBe(before.checkinCode);
    expect((await h.db.select().from(persons).where(eq(persons.id, personId)))[0]!.email).toBe("bo.new@example.com");
    const facts = await h.db.select({ personId: activityEvents.personId, data: activityEvents.data }).from(activityEvents).where(eq(activityEvents.kind, "booking.transferred"));
    expect(facts.map((f) => [f.personId, (f.data as { direction: string }).direction]).sort()).toEqual([[an.id, "out"], [personId, "in"]].sort());

    // The old holder can no longer pass it on; someone already on the list can't receive it.
    await expect(transferSeat(makeCtx(h.db), { bookingId: seat.id, email: "cy@example.com", firstName: "Cy", lastName: "X", by: "customer", holderPersonId: an.id })).rejects.toThrow("booking_not_found");
    const other = await addBooking(h.db, s.id, { paidWith: "free" });
    await expect(transferSeat(makeCtx(h.db), { bookingId: other.id, email: "bo.new@example.com", firstName: "Bo", lastName: "Nieuw", by: "staff" })).rejects.toThrow("already_booked");
  });

  it("keeps a webinar seat where it is", async () => {
    const s = await event("webinar");
    const seat = await addBooking(h.db, s.id, { paidWith: "free" });
    await expect(transferSeat(makeCtx(h.db), { bookingId: seat.id, email: "dee@example.com", firstName: "Dee", lastName: "Y", by: "staff" })).rejects.toThrow("transfer_not_allowed");
  });
});
