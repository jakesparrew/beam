/**
 * WebinarGeek webinars end to end (docs/plan/07-events-webinars.md section 5), with the WebinarGeek
 * fake: a seat is registered and unsubscribed, the results become watch time, facts, poll answers and
 * a lead per unknown viewer, and a second run of every job adds nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbHandle } from "@beam/db";
import { activityEvents, bookings, consentRecords, jobs, persons, sessions, watchSegments, webinarInteractions, webinarPolls, webinarRegistrations, webinars } from "@beam/db/schema";
import { createTestDb, makePerson, makeUser } from "@beam/db/testing";
import { createWebinarGeekFake } from "@beam/integrations/webinargeek";
import { eq, setAppDb } from "@/lib/ctx";
import { makeJobCtx, resetRuntime, runJobTwice } from "@/lib/testing";
import { addBooking } from "@/modules/booking/actions/booking-p2.fixtures";
import { getWebinarJoin } from "@/modules/booking/queries/event-registrations";
import { runMarkNoShows } from "@/modules/booking/jobs/attendance";
import { broadcastIdsIn } from "@/modules/webinar/jobs";
import { isPullDue } from "@/modules/webinar/schedules";
import { getWebinarReport, personWebinarStats } from "@/modules/webinar/server/report";
import { keyOf, pullResults, segmentsOf, setWebinarGeekClient } from "@/modules/webinar/server/webinargeek";

const MIN = 60_000;
const fake = createWebinarGeekFake();
let h: DbHandle;
let n = 0;

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  setWebinarGeekClient(fake);
  await makeUser(h.db, { audience: "staff", roleKey: "owner" });
});
afterAll(async () => {
  setWebinarGeekClient(undefined);
  resetRuntime();
  await h.close();
});
beforeEach(() => fake.reset());

async function makeWebinarSession(startsAt: Date, over: Partial<typeof sessions.$inferInsert> = {}) {
  const [s] = await h.db
    .insert(sessions)
    .values({
      kind: "event",
      eventCategory: "webinar",
      title: { "nl-BE": "Beter slapen", "fr-BE": "Mieux dormir", en: "Better sleep" },
      startsAt,
      endsAt: new Date(startsAt.getTime() + 60 * MIN),
      capacitySeats: 200,
      capacityBeds: null,
      creditCost: 0,
      status: "open",
      publishedAt: new Date(startsAt.getTime() - 86_400_000),
      webinarGeekUrl: "https://beam.webinargeek.com/slapen",
      webinarGeekBroadcastId: String(9000 + ++n),
      ...over,
    })
    .returning();
  return s!;
}
const regsOf = async (sessionId: string) => (await h.db.select({ r: webinarRegistrations }).from(webinarRegistrations).innerJoin(webinars, eq(webinars.id, webinarRegistrations.webinarId)).where(eq(webinars.sessionId, sessionId))).map((x) => x.r);
const kindsOf = async (personId: string) => (await h.db.select().from(activityEvents).where(eq(activityEvents.personId, personId))).map((e) => `${e.kind}${(e.data as { threshold?: string }).threshold ? `:${(e.data as { threshold?: string }).threshold}` : ""}`).sort();

describe("seats", () => {
  it("registers a confirmed seat once, opens its personal link, and unsubscribes it when cancelled", async () => {
    const s = await makeWebinarSession(new Date(Date.now() + 10 * 86_400_000));
    const an = await makePerson(h.db, { email: "an.seat@example.com", firstName: "An", lastName: "Peeters" });
    const seat = await addBooking(h.db, s.id, { personId: an.id });
    expect((await getWebinarJoin(h.db, seat.checkinCode))?.url).toBe("https://beam.webinargeek.com/slapen");

    const { first, second } = await runJobTwice(h.db, "webinar.sync_seat", { bookingId: seat.id });
    expect(first).toEqual({ registered: "1" });
    expect(second).toEqual({ skipped: "registered" });
    expect(fake.subscriptions).toMatchObject([{ broadcastId: s.webinarGeekBroadcastId, email: "an.seat@example.com", firstName: "An", lastName: "Peeters", externalId: seat.id }]);
    expect((await getWebinarJoin(h.db, seat.checkinCode))?.url).toBe(fake.subscriptions[0]!.watchUrl);
    expect(await regsOf(s.id)).toMatchObject([{ personId: an.id, status: "registered", source: "booking", bookingId: seat.id, providerSubscriptionId: "1", registeredMode: "live" }]);
    expect(await kindsOf(an.id)).toEqual(["webinar.registered"]);

    await h.db.update(bookings).set({ status: "cancelled", cancelledAt: new Date(), cancelReasonCode: "customer" }).where(eq(bookings.id, seat.id));
    await runJobTwice(h.db, "webinar.sync_seat", { bookingId: seat.id });
    expect(fake.subscriptions[0]!.unsubscribed).toBe(true);
    expect(await regsOf(s.id)).toMatchObject([{ status: "cancelled", providerSubscriptionId: null }]);
    expect(await kindsOf(an.id)).toEqual(["webinar.registered", "webinar.registration_cancelled"]);
    expect(await getWebinarJoin(h.db, seat.checkinCode)).toMatchObject({ state: "cancelled", url: null });

    // Booking again makes the registration live again, with a new link.
    const again = await addBooking(h.db, s.id, { personId: an.id });
    await runJobTwice(h.db, "webinar.sync_seat", { bookingId: again.id });
    expect(await regsOf(s.id)).toMatchObject([{ status: "registered", bookingId: again.id, providerSubscriptionId: "2" }]);
  });

  it("keeps the registration without a broadcast number, and registers the seats once it is filled in", async () => {
    const s = await makeWebinarSession(new Date(Date.now() + 5 * 86_400_000), { webinarGeekBroadcastId: null });
    const seat = await addBooking(h.db, s.id);
    expect((await runJobTwice(h.db, "webinar.sync_seat", { bookingId: seat.id })).first).toEqual({ registered: null });
    expect(fake.subscriptions).toHaveLength(0);

    await h.db.update(sessions).set({ webinarGeekBroadcastId: "5151" }).where(eq(sessions.id, s.id));
    fake.setBroadcast({ id: "5151", startsAt: new Date(s.startsAt.getTime() + 30 * MIN) });
    await runJobTwice(h.db, "webinar.pull_results", { sessionId: s.id });
    const [w] = await h.db.select().from(webinars).where(eq(webinars.sessionId, s.id));
    expect(w).toMatchObject({ provider: "webinargeek", status: "published", providerSyncError: "different_start" });
    const queued = await h.db.select().from(jobs).where(eq(jobs.kind, "webinar.sync_seat"));
    expect(queued.some((j) => (j.payload as { bookingId: string }).bookingId === seat.id)).toBe(true);
  });

  it("another start moves the reminders with it", async () => {
    const s = await makeWebinarSession(new Date(Date.now() + 6 * 86_400_000));
    const seat = await addBooking(h.db, s.id);
    await runJobTwice(h.db, "webinar.sync_seat", { bookingId: seat.id });
    await h.db.update(sessions).set({ startsAt: new Date(s.startsAt.getTime() + 86_400_000), endsAt: new Date(s.endsAt.getTime() + 86_400_000) }).where(eq(sessions.id, s.id));
    await runJobTwice(h.db, "webinar.pull_results", { sessionId: s.id });
    expect(await kindsOf(seat.personId)).toEqual(["webinar.registered", "webinar.registered", "webinar.rescheduled"]);
  });
});

describe("results", () => {
  it("turns WebinarGeek's results into watch time, facts, answers and leads, once", async () => {
    const start = new Date(Date.now() - 4 * 60 * MIN);
    const end = new Date(start.getTime() + 60 * MIN);
    const s = await makeWebinarSession(start);
    const [an, bo] = [await makePerson(h.db, { email: "an.watch@example.com" }), await makePerson(h.db, { email: "bo.missed@example.com" })];
    const seatAn = await addBooking(h.db, s.id, { personId: an.id });
    const seatBo = await addBooking(h.db, s.id, { personId: bo.id });
    // Registered before the start.
    for (const b of [seatAn, seatBo]) await runJobTwice(h.db, "webinar.sync_seat", { bookingId: b.id });

    const id = s.webinarGeekBroadcastId!;
    fake.setBroadcast({ id, startsAt: start, hasEnded: true, startedAt: start, endedAt: end, durationSec: 3600, replayAvailable: true });
    fake.setViewer(id, {
      email: "an.watch@example.com",
      watchedLive: true,
      watchStartAt: start,
      watchSec: 2400,
      sessions: [
        { startAt: start, endAt: null, fromSec: 0, toSec: 1200 },
        { startAt: new Date(start.getTime() + 40 * MIN), endAt: null, fromSec: 2400, toSec: 3600 },
      ],
      polls: [{ question: "Hoe slaap je?", answers: ["Slecht"] }],
      ctas: [{ title: "Boek een kennismaking", url: "https://www.beam.be/nl/book", at: new Date(start.getTime() + 50 * MIN) }],
      questions: [{ text: "Helpt ademwerk?", at: new Date(start.getTime() + 20 * MIN) }],
      evaluation: [{ question: "Wat vond je ervan?", answers: ["Heel goed"] }],
    });
    fake.setViewer(id, { email: "new.lead@example.com", firstName: "Nele", createdAt: new Date(start.getTime() - 86_400_000), watchedLive: true, watchStartAt: start, watchSec: 600 });

    const { first } = await runJobTwice(h.db, "webinar.pull_results", { sessionId: s.id });
    expect(first).toMatchObject({ hasEnded: true, viewers: 3, queued: 2, added: 1, missed: 1 });
    const imports = (await h.db.select().from(jobs).where(eq(jobs.kind, "webinar.import_viewer"))).map((j) => j.payload as { registrationId: string; subscriptionId: string });
    for (const p of imports) await runJobTwice(h.db, "webinar.import_viewer", p);

    const regs = await regsOf(s.id);
    const reg = regs.find((r) => r.personId === an.id)!;
    const segments = await h.db.select().from(watchSegments).where(eq(watchSegments.registrationId, reg.id));
    expect(segments).toHaveLength(80);
    expect(segments.reduce((t, x) => t + x.toSec - x.fromSec, 0)).toBe(2400);
    expect(await kindsOf(an.id)).toEqual([
      "webinar.attended",
      "webinar.cta_clicked",
      "webinar.poll_answered",
      "webinar.question_asked",
      "webinar.registered",
      "webinar.started",
      "webinar.watched:15m",
      "webinar.watched:30m",
      "webinar.watched:50pct",
      "webinar.watched:end",
    ]);
    const interactions = await h.db.select().from(webinarInteractions).where(eq(webinarInteractions.registrationId, reg.id));
    expect(interactions.map((i) => i.kind).sort()).toEqual(["chat", "cta_clicked", "poll_answer", "question", "started", "started"]);
    expect((await h.db.select().from(webinarPolls).where(eq(webinarPolls.webinarId, reg.webinarId)))[0]!.options).toMatchObject([{ key: keyOf("Slecht"), label: { "nl-BE": "Slecht" } }]);

    // Who was there and who was not: on the seats, without the facts of a visit to the centre.
    const seats = await h.db.select().from(bookings).where(eq(bookings.sessionId, s.id));
    expect(Object.fromEntries(seats.map((b) => [b.personId, b.status]))).toEqual({ [an.id]: "attended", [bo.id]: "no_show" });
    expect(await kindsOf(bo.id)).toEqual(["webinar.no_show", "webinar.registered"]);

    // Someone only WebinarGeek knew is a contact now, without any consent.
    const [lead] = await h.db.select().from(persons).where(eq(persons.email, "new.lead@example.com"));
    expect(lead).toMatchObject({ firstName: "Nele" });
    expect(await h.db.select().from(consentRecords).where(eq(consentRecords.personId, lead!.id))).toHaveLength(0);
    expect(regs.find((r) => r.personId === lead!.id)).toMatchObject({ source: "provider", bookingId: null });

    // The report and the client record read it like any other webinar.
    const report = await getWebinarReport(h.db, reg.webinarId, { periodDays: 30 });
    expect(JSON.stringify(report)).toContain("Hoe slaap je?");
    expect(await personWebinarStats(h.db, an.id)).toMatchObject({ lastRegisteredAt: expect.any(Date) });

    // A replay viewer later: only the new part is added.
    fake.setViewer(id, { email: "bo.missed@example.com", watchedReplay: true, replayStartAt: new Date(end.getTime() + 60 * MIN), replaySec: 1000 });
    const later = await h.db.transaction((tx) => pullResults(makeJobCtx(h.db, "webinar.pull_results", { tx }), s.id));
    expect(later).toMatchObject({ queued: 1, added: 0, missed: 0 });
  });

  it("a failing call leaves its reason for staff and is tried again", async () => {
    const s = await makeWebinarSession(new Date(Date.now() - 3 * 60 * MIN));
    await runJobTwice(h.db, "webinar.pull_results", { sessionId: s.id });
    fake.failNext(401);
    await expect(pullResults(makeJobCtx(h.db, "webinar.pull_results"), s.id)).rejects.toThrow();
    const [w] = await h.db.select().from(webinars).where(eq(webinars.sessionId, s.id));
    expect(w!.providerSyncError).toContain("401");
  });

  it("the no-show job of the reception desk leaves webinars alone", async () => {
    const s = await makeWebinarSession(new Date(Date.now() - 5 * 60 * MIN));
    const seat = await addBooking(h.db, s.id);
    await h.db.transaction((tx) => runMarkNoShows(makeJobCtx(h.db, "bookings.mark_no_shows", { tx }), {}));
    expect((await h.db.select().from(bookings).where(eq(bookings.id, seat.id)))[0]!.status).toBe("confirmed");
  });
});

describe("small rules", () => {
  it("cuts a viewing session in pieces of 30 seconds and goes on where it stopped", () => {
    const startAt = new Date("2027-01-10T19:00:00Z");
    expect(segmentsOf({ startAt, fromSec: 0, toSec: 70 }).map((x) => [x.fromSec, x.toSec])).toEqual([[0, 30], [30, 60], [60, 70]]);
    expect(segmentsOf({ startAt, fromSec: 0, toSec: 70 }, 60).map((x) => [x.fromSec, x.toSec])).toEqual([[60, 70]]);
  });

  it("reads results often at first and then daily for two weeks", () => {
    const at = (min: number) => new Date(Date.UTC(2027, 0, 10, 20) + min * MIN);
    const s = { startsAt: at(-60), endsAt: at(0) };
    expect(isPullDue({ ...s, syncedAt: null }, at(10))).toBe(false);
    expect(isPullDue({ ...s, syncedAt: null }, at(15))).toBe(true);
    expect(isPullDue({ ...s, syncedAt: at(15) }, at(45))).toBe(false);
    expect(isPullDue({ ...s, syncedAt: at(15) }, at(75))).toBe(true);
    expect(isPullDue({ ...s, syncedAt: at(300) }, at(400))).toBe(false);
    expect(isPullDue({ ...s, syncedAt: at(3 * 1440) }, at(4 * 1440))).toBe(true);
    expect(isPullDue({ ...s, syncedAt: null }, at(15 * 1440))).toBe(false);
    expect(isPullDue({ ...s, syncedAt: null }, at(-60 - 4 * 1440))).toBe(false);
    expect(isPullDue({ ...s, syncedAt: null }, at(-60 - 1440))).toBe(true);
  });

  it("finds the broadcasts a webhook names, wherever they are", () => {
    expect(broadcastIdsIn({ event: "webinar_ended", entity: { broadcast: { id: 12 }, email: "x@example.com" }, list: [{ broadcast_id: "13" }] })).toEqual(["12", "13"]);
    expect(broadcastIdsIn({ event: "ping" })).toEqual([]);
  });
});
