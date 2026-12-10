/** "Message the guests": one service mail per person with a seat, never twice for the same text. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@beam/db";
import { emailMessages, sessions } from "@beam/db/schema";
import { createTestDb, makePerson } from "@beam/db/testing";
import { setAppDb, sql } from "@/lib/ctx";
import { makeCtx, resetRuntime } from "@/lib/testing";
import { addBooking } from "../actions/booking-p2.fixtures";
import { messageGuests } from "./event-guests";

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

describe("messageGuests", () => {
  it("mails each seated person once, skips cancelled seats, and sends a repeat of the same text to nobody", async () => {
    const startsAt = new Date(Date.now() + 5 * 86_400_000);
    const [s] = await h.db
      .insert(sessions)
      .values({ kind: "event", eventCategory: "lecture", title: { "nl-BE": "Lezing" }, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), capacitySeats: 30, creditCost: 0, publishedAt: new Date() })
      .returning();
    const an = await makePerson(h.db, { email: "an.guest@example.com" });
    await addBooking(h.db, s!.id, { personId: an.id });
    await addBooking(h.db, s!.id, { personId: an.id, status: "attended" });
    await addBooking(h.db, s!.id, { status: "cancelled" });
    await addBooking(h.db, s!.id);

    const send = () => messageGuests(makeCtx(h.db), { sessionId: s!.id, subject: "Parking", body: "Parkeer achteraan." });
    expect(await send()).toEqual({ sent: 2 });
    await send();
    const mails = await h.db.select().from(emailMessages).where(sql`${emailMessages.idempotencyKey} like ${`event_message:${s!.id}:%`}`);
    expect(mails).toHaveLength(2);
  });
});
