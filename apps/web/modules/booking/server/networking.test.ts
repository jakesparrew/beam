/** Guests finding each other: only those who ticked the box, contact only after a yes, hidden cards gone. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@beam/db";
import { sessions } from "@beam/db/schema";
import { createTestDb, makePerson } from "@beam/db/testing";
import { setAppDb } from "@/lib/ctx";
import { makeCtx, resetRuntime } from "@/lib/testing";
import { addBooking } from "../actions/booking-p2.fixtures";
import { answerConnection, getNetworking, requestConnection, saveCard, setCardHidden } from "./networking";

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const card = { headline: "Coach", lookingFor: "Sport", topics: [], sharesEmail: true, sharesPhone: false };

describe("networking at an event", () => {
  it("shows opted-in guests to each other and their email only after a yes", async () => {
    const startsAt = new Date(Date.now() + 5 * 86_400_000);
    const [s] = await h.db
      .insert(sessions)
      .values({ kind: "event", eventCategory: "lecture", title: { "nl-BE": "Lezing" }, startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000), capacitySeats: 30, creditCost: 0, publishedAt: new Date(), networkingEnabled: true })
      .returning();
    const [an, bo, cy] = await Promise.all([makePerson(h.db, { email: "an.net@example.com" }), makePerson(h.db, { email: "bo.net@example.com" }), makePerson(h.db)]);
    for (const p of [an, bo, cy]) await addBooking(h.db, s!.id, { personId: p.id });
    const ctx = makeCtx(h.db);

    await saveCard(ctx, an.id, { sessionId: s!.id, optIn: true, card });
    expect((await getNetworking(h.db, an.id, s!.id))!.guests).toEqual([]);
    await saveCard(ctx, bo.id, { sessionId: s!.id, optIn: true, card });
    // Cy did not tick it: sees nobody and is seen by nobody.
    expect((await getNetworking(h.db, cy.id, s!.id))!.guests).toEqual([]);
    const seen = (await getNetworking(h.db, an.id, s!.id))!.guests;
    expect(seen.map((g) => g.personId)).toEqual([bo.id]);
    expect(seen[0]!.contact).toBeNull();

    const { connectionId } = await requestConnection(ctx, an.id, { sessionId: s!.id, otherPersonId: bo.id });
    await expect(answerConnection(ctx, an.id, { connectionId: connectionId!, accept: true })).rejects.toThrow("connection_not_found");
    await answerConnection(ctx, bo.id, { connectionId: connectionId!, accept: true });
    expect((await getNetworking(h.db, an.id, s!.id))!.guests[0]!.contact).toEqual({ email: "bo.net@example.com", phone: null });

    await setCardHidden(ctx, bo.id, true);
    expect((await getNetworking(h.db, an.id, s!.id))!.guests).toEqual([]);
    await expect(requestConnection(ctx, cy.id, { sessionId: s!.id, otherPersonId: an.id })).rejects.toThrow("person_not_found");
  });
});
