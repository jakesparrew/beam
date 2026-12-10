/**
 * WebinarGeek as the room of a webinar (docs/plan/07-events-webinars.md section 5). A webinar is an
 * event session of category `webinar` that BEAM sells seats for; WebinarGeek shows the video. This
 * file keeps the two in step and brings back what people did:
 *
 * - One `webinars` row (`provider = 'webinargeek'`) per such session, found by `session_id`.
 *   `sessions.webinar_id` stays null: that column marks a webinar of BEAM's own player, which is
 *   never bookable.
 * - One `webinar_registrations` row per person with a seat (`booking_id`), so every view, journey,
 *   audience filter and report of this module works on WebinarGeek webinars too. It writes the same
 *   facts as a registration for the own player, so the webinar journey sends the reminders (the event
 *   journey leaves webinars out).
 * - `syncSeat`: after a seat is confirmed or cancelled, registers or unsubscribes the person.
 * - `pullResults`: reads the broadcast and everyone registered in WebinarGeek, queues one
 *   `webinar.import_viewer` per person whose watch time changed, adds people only WebinarGeek knows
 *   as leads (no consent is recorded) and, once the numbers are final, settles who missed it.
 * - `storeViewer`: turns one person's viewing sessions into `watch_segments` and their poll answers,
 *   clicks and questions into `webinar_interactions`, with the same facts the own player writes. A
 *   second run adds only what is new: both tables are append-only.
 */
import { createHash, randomUUID } from "node:crypto";
import { bookings, persons, sessions, users, watchSegments, webinarCtas, webinarInteractions, webinarPolls, webinarRegistrations, webinars } from "@beam/db/schema";
import type { Locale } from "@beam/core/i18n";
import { WEBINAR_LIMITS, hashAccessToken, type RegistrationSource, type Utm, type WatchMode } from "@beam/core/webinar";
import { webinarAccessToken } from "@beam/email/templates/webinar";
import { scrubError } from "@beam/integrations/_shared";
import { createWebinarGeekClient, type WebinarGeekBroadcast, type WebinarGeekClient, type WebinarGeekSetup, type WebinarGeekViewer, type WebinarGeekViewingSession } from "@beam/integrations/webinargeek";
import { and, asc, eq, inArray, isNull, sql, writeDurably, type Ctx, type DbOrTx, type Tx } from "@/lib/ctx";
import { integrationMode } from "@/lib/integrations";
import { setWebinarSeatAttendance, setWebinarWatchUrl } from "@/modules/booking/api";
import { findOrCreatePersonByEmail, getPersonStatus, resolveCanonicalPersonId } from "@/modules/crm/api";
import type { WebinarRow } from "./lifecycle";
import { cancelRegistration, cleanUtm, registeredData, type RegistrationRow } from "./registration";
import { factKey, lockRegistration, watchOf, writeFacts } from "./watch";

// ---------------------------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------------------------

const MINUTE = 60_000;

type Env = Readonly<Record<string, string | undefined>>;
let installed: WebinarGeekClient | undefined;

/** Tests and the sample data script install `createWebinarGeekFake()`; `undefined` restores the default. */
export function setWebinarGeekClient(client: WebinarGeekClient | undefined): void {
  installed = client;
}

/**
 * The client, or null without `WEBINARGEEK_API_TOKEN`. Never a fake by default: it would hand out
 * watch links that lead nowhere and, knowing no broadcast, undo the results of one that ended.
 */
export function webinarGeekFor(ctx: Pick<Ctx, "integrationLog">, env: Env = process.env): WebinarGeekClient | null {
  if (installed) return installed;
  if (!isWebinarGeekConnected(env)) return null;
  return createWebinarGeekClient({ apiToken: env.WEBINARGEEK_API_TOKEN!, onCall: (entry) => ctx.integrationLog(entry) });
}

/** Whether WebinarGeek really answers: a token is set and used (or a client was installed). */
export function isWebinarGeekConnected(env: Env = process.env): boolean {
  return installed !== undefined || (!!env.WEBINARGEEK_API_TOKEN && integrationMode("webinargeek", "WEBINARGEEK_API_TOKEN", env) === "real");
}

const pageLog = { integrationLog: () => undefined };

/** The broadcasts staff can link to a webinar, soonest first; empty when WebinarGeek is not connected or does not answer. */
export async function listBroadcastChoices(now: Date): Promise<WebinarGeekBroadcast[]> {
  if (!isWebinarGeekConnected()) return [];
  const all = await webinarGeekFor(pageLog)!
    .listBroadcasts()
    .catch(() => []);
  return all.filter((b) => !b.cancelled && b.startsAt && b.startsAt.getTime() > now.getTime() - PULL_DAYS * 24 * 60 * MINUTE).sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime());
}

/** What staff should still change in WebinarGeek before the webinar; null when all is well or unknown. */
export async function getBroadcastSetup(broadcastId: string): Promise<WebinarGeekSetup | null> {
  if (!isWebinarGeekConnected()) return null;
  try {
    const client = webinarGeekFor(pageLog)!;
    const { webinarId } = await client.getBroadcast(broadcastId);
    const setup = webinarId ? await client.getSetup(webinarId) : null;
    return setup && (setup.requiredFields.length || setup.activeMails.length) ? setup : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// The webinar and its registrations
// ---------------------------------------------------------------------------------------------

type SessionRow = typeof sessions.$inferSelect;

/** A session whose room is WebinarGeek. */
export const isWebinarGeekSession = (s: Pick<SessionRow, "kind" | "eventCategory" | "webinarId">): boolean => s.kind === "event" && s.eventCategory === "webinar" && s.webinarId === null;

/** A webinar needs an owner (tasks, the report); a session has none, so it is the first administrator. */
async function defaultOwner(tx: DbOrTx): Promise<string | null> {
  const [u] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.audience, "staff"), eq(users.status, "active")))
    .orderBy(sql`(${users.roleKey} is not distinct from 'owner') desc`, asc(users.createdAt))
    .limit(1);
  return u?.id ?? null;
}

/** The `webinars` row of a WebinarGeek session, made or brought in line with the session; null for any other session. */
export async function ensureProviderWebinar(ctx: Ctx, sessionId: string): Promise<{ webinar: WebinarRow; session: SessionRow } | null> {
  const tx = ctx.tx;
  const [session] = await tx.select().from(sessions).where(eq(sessions.id, sessionId));
  if (!session || !isWebinarGeekSession(session)) return null;
  const minutes = Math.round((session.endsAt.getTime() - session.startsAt.getTime()) / MINUTE);
  const mirrored = {
    title: session.title,
    description: session.description ?? {},
    startsAt: session.startsAt,
    plannedDurationMinutes: Math.min(480, Math.max(5, minutes)),
  };
  let [webinar] = await tx.select().from(webinars).where(eq(webinars.sessionId, sessionId)).for("update");
  if (!webinar) {
    const ownerUserId = await defaultOwner(tx);
    if (!ownerUserId) return null;
    await tx
      .insert(webinars)
      .values({ ...mirrored, slug: `webinar-${sessionId}`, provider: "webinargeek", mode: "live", status: "published", publishedAt: ctx.now, sessionId, ownerUserId, createdByUserId: ownerUserId })
      .onConflictDoNothing();
    [webinar] = await tx.select().from(webinars).where(eq(webinars.sessionId, sessionId)).for("update");
  }
  if (!webinar || webinar.provider !== "webinargeek") return null;
  const status = session.status === "cancelled" ? ("cancelled" as const) : webinar.liveEndedAt ? ("ended" as const) : ("published" as const);
  const changed =
    webinar.status !== status ||
    webinar.startsAt?.getTime() !== mirrored.startsAt.getTime() ||
    webinar.plannedDurationMinutes !== mirrored.plannedDurationMinutes ||
    JSON.stringify(webinar.title) !== JSON.stringify(mirrored.title);
  if (changed) {
    const replayUntilAt = webinar.replayUntilAt && webinar.replayUntilAt > mirrored.startsAt ? webinar.replayUntilAt : null;
    const before = webinar.startsAt;
    const moved = !!before && before.getTime() !== mirrored.startsAt.getTime();
    [webinar] = await tx
      .update(webinars)
      .set({ ...mirrored, status, replayUntilAt, ...(moved ? { version: sql`${webinars.version} + 1` } : {}), updatedAt: ctx.now })
      .where(eq(webinars.id, webinar.id))
      .returning();
    if (moved && status === "published") await writeMoved(ctx, webinar!, before);
  }
  return { webinar: webinar!, session };
}

/** Another start: every registration leaves the reminders of the old moment and enters those of the new one. */
async function writeMoved(ctx: Ctx, w: WebinarRow, previous: Date): Promise<void> {
  const regs = await ctx.tx
    .select()
    .from(webinarRegistrations)
    .where(and(eq(webinarRegistrations.webinarId, w.id), eq(webinarRegistrations.status, "registered")));
  for (const r of regs) {
    const base = { personId: r.personId, ref: { type: "webinar_registration", id: r.id } };
    await ctx.recordEvent({
      ...base,
      kind: "webinar.rescheduled",
      data: { webinar_id: w.id, registration_id: r.id, starts_at: w.startsAt!, previous_starts_at: previous },
      dedupeKey: `webinar_reg:${r.id}:rescheduled:v${w.version}`,
    });
    await ctx.recordEvent({ ...base, kind: "webinar.registered", mode: r.registeredMode, data: { ...registeredData(w, r), rescheduled: true }, dedupeKey: `webinar_reg:${r.id}:registered:v${w.version}` });
  }
}

type SeatFields = { source: RegistrationSource; locale: Locale; utm?: Utm; bookingId?: string | null; subscriptionId?: string | null; registeredAt?: Date | null };

/** The person's registration, made when missing, locked. A cancelled one becomes `registered` again. */
async function ensureRegistration(ctx: Ctx, w: WebinarRow, personId: string, seat: SeatFields): Promise<RegistrationRow> {
  const tx = ctx.tx;
  const id = randomUUID();
  const { status: personStatus } = await getPersonStatus(tx, personId);
  const inserted = await tx
    .insert(webinarRegistrations)
    .values({
      id,
      webinarId: w.id,
      personId,
      accessTokenHash: hashAccessToken(webinarAccessToken(id, 1)),
      registeredMode: w.liveEndedAt && (seat.registeredAt ?? ctx.now) > w.liveEndedAt ? "replay" : "live",
      source: seat.source,
      locale: seat.locale,
      personStatus,
      utm: cleanUtm(seat.utm ?? {}),
      bookingId: seat.bookingId ?? null,
      providerSubscriptionId: seat.subscriptionId ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: webinarRegistrations.id });
  const [row] = await tx
    .select()
    .from(webinarRegistrations)
    .where(and(eq(webinarRegistrations.webinarId, w.id), eq(webinarRegistrations.personId, personId)))
    .for("update");
  const patch = {
    ...(row!.status === "cancelled" ? { status: "registered" as const, cancelledAt: null } : {}),
    ...(seat.bookingId && row!.bookingId !== seat.bookingId ? { bookingId: seat.bookingId } : {}),
    ...(seat.subscriptionId && row!.providerSubscriptionId !== seat.subscriptionId ? { providerSubscriptionId: seat.subscriptionId } : {}),
  };
  let result = row!;
  if (Object.keys(patch).length) {
    [result] = (await tx.update(webinarRegistrations).set({ ...patch, updatedAt: ctx.now }).where(eq(webinarRegistrations.id, row!.id)).returning()) as [RegistrationRow];
  }
  if (inserted.length || patch.status) {
    await ctx.recordEvent({
      kind: "webinar.registered",
      personId: result.personId,
      ref: { type: "webinar_registration", id: result.id },
      mode: result.registeredMode,
      occurredAt: seat.registeredAt && seat.registeredAt < ctx.now ? seat.registeredAt : ctx.now,
      data: registeredData(w, result),
      dedupeKey: `webinar_reg:${result.id}:registered${row!.cancelledAt ? `:after:${row!.cancelledAt.toISOString().slice(0, 16)}` : ""}`,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Seats: register and unsubscribe
// ---------------------------------------------------------------------------------------------

const SEATED = ["confirmed", "attended", "no_show"] as const;

export type SyncSeatResult = { skipped: string } | { registered: string | null } | { cancelled: true };

/**
 * Brings one seat of a WebinarGeek webinar in line: a confirmed one gets its registration and, with
 * a broadcast number and a connection, its personal watch link; a cancelled one is unsubscribed
 * (its link stops working), unless the person holds another seat. A run that finds nothing to do
 * changes nothing.
 */
export async function syncSeat(ctx: Ctx, bookingId: string): Promise<SyncSeatResult> {
  const tx = ctx.tx;
  const [seat] = await tx
    .select({ sessionId: bookings.sessionId, personId: bookings.personId, status: bookings.status, email: persons.email, firstName: persons.firstName, lastName: persons.lastName, locale: persons.locale })
    .from(bookings)
    .innerJoin(persons, eq(persons.id, bookings.personId))
    .where(eq(bookings.id, bookingId));
  if (!seat) return { skipped: "not_found" };
  if (seat.status === "reserved") return { skipped: "not_confirmed" };
  const found = await ensureProviderWebinar(ctx, seat.sessionId);
  if (!found) return { skipped: "not_a_webinargeek_webinar" };
  const { webinar: w, session } = found;
  const client = session.webinarGeekBroadcastId ? webinarGeekFor(ctx) : null;

  if (!(SEATED as readonly string[]).includes(seat.status)) {
    const [other] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.sessionId, seat.sessionId), eq(bookings.personId, seat.personId), inArray(bookings.status, [...SEATED, "reserved"])))
      .limit(1);
    if (other) return { skipped: "another_seat" };
    const [reg] = await tx
      .select()
      .from(webinarRegistrations)
      .where(and(eq(webinarRegistrations.webinarId, w.id), eq(webinarRegistrations.personId, seat.personId)))
      .for("update");
    if (!reg || reg.status === "cancelled") return { skipped: "cancelled" };
    if (reg.providerSubscriptionId && client && !w.liveEndedAt) await client.unsubscribe(reg.providerSubscriptionId);
    await tx.update(webinarRegistrations).set({ providerSubscriptionId: null, updatedAt: ctx.now }).where(eq(webinarRegistrations.id, reg.id));
    if (reg.status === "registered") await cancelRegistration(tx, ctx, reg.id, "system");
    return { cancelled: true };
  }

  const reg = await ensureRegistration(ctx, w, seat.personId, { source: "booking", locale: seat.locale, bookingId });
  if (reg.providerSubscriptionId) return { skipped: "registered" };
  if (!client) return { registered: null };
  if (!seat.email) return { skipped: "no_email" };
  const sub = await client.subscribe(session.webinarGeekBroadcastId!, {
    email: seat.email,
    firstName: seat.firstName?.trim() || seat.email.split("@")[0]!,
    lastName: seat.lastName,
    externalId: bookingId,
    ...(Object.keys(reg.utm).length ? { utm: reg.utm } : {}),
  });
  await tx.update(webinarRegistrations).set({ providerSubscriptionId: sub.id, updatedAt: ctx.now }).where(eq(webinarRegistrations.id, reg.id));
  await setWebinarWatchUrl(tx, { bookingId, url: sub.watchUrl });
  return { registered: sub.id };
}

// ---------------------------------------------------------------------------------------------
// Results: the pull
// ---------------------------------------------------------------------------------------------

/** WebinarGeek completes the viewing data up to two hours after the broadcast: who missed it is decided after that. */
export const RESULTS_FINAL_AFTER_MS = 150 * MINUTE;
/** Results are pulled for this long after the end (the replay brings late viewers). */
export const PULL_DAYS = 14;

export type PullResult = { skipped: string } | { hasEnded: boolean; viewers: number; queued: number; added: number; missed: number };

/** Writes the error staff see on the Results tab so it survives the rollback of a failing job. */
async function recordPullError(ctx: Ctx, webinarId: string, error: unknown): Promise<void> {
  const message = scrubError(error instanceof Error ? error.message : String(error)).slice(0, 300);
  await writeDurably(ctx, async (db) => {
    await db.update(webinars).set({ providerSyncError: message, updatedAt: new Date() }).where(eq(webinars.id, webinarId));
  });
}

/** Seats without a registration in WebinarGeek (booked before the broadcast number was filled in, or a failed call) get their job again. */
async function syncMissingSeats(ctx: Ctx, w: WebinarRow, broadcastId: string): Promise<number> {
  const rows = await ctx.tx
    .select({ id: bookings.id })
    .from(bookings)
    .leftJoin(webinarRegistrations, and(eq(webinarRegistrations.webinarId, w.id), eq(webinarRegistrations.personId, bookings.personId)))
    .where(and(eq(bookings.sessionId, w.sessionId!), eq(bookings.status, "confirmed"), isNull(webinarRegistrations.providerSubscriptionId)));
  for (const b of rows) await ctx.enqueue({ kind: "webinar.sync_seat", payload: { bookingId: b.id }, key: `booking:${b.id}:webinar_seat:${broadcastId}:${ctx.now.toISOString().slice(0, 13)}` });
  return rows.length;
}

/**
 * Reads the broadcast and everyone registered in WebinarGeek. Run twice, the second run queues and
 * writes nothing new. `broadcastChanged`: staff picked another broadcast, so everyone is registered anew.
 */
export async function pullResults(ctx: Ctx, sessionId: string, opts: { broadcastChanged?: boolean } = {}): Promise<PullResult> {
  const found = await ensureProviderWebinar(ctx, sessionId);
  if (!found) return { skipped: "not_a_webinargeek_webinar" };
  const { session } = found;
  const broadcastId = session.webinarGeekBroadcastId;
  if (opts.broadcastChanged) await ctx.tx.update(webinarRegistrations).set({ providerSubscriptionId: null, updatedAt: ctx.now }).where(eq(webinarRegistrations.webinarId, found.webinar.id));
  if (!broadcastId) return { skipped: "no_broadcast" };
  const client = webinarGeekFor(ctx);
  if (!client) return { skipped: "not_configured" };

  try {
    const b = await client.getBroadcast(broadcastId);
    const endedAt = b.hasEnded && !b.cancelled ? (b.endedAt ?? found.webinar.liveEndedAt ?? session.endsAt) : null;
    const [w] = await ctx.tx
      .update(webinars)
      .set({
        liveStartedAt: b.startedAt,
        liveEndedAt: endedAt,
        durationSec: endedAt ? b.durationSec : null,
        status: found.webinar.status === "cancelled" ? "cancelled" : endedAt ? "ended" : "published",
        isReplayEnabled: b.replayAvailable || !endedAt,
        replayUntilAt: b.replayUntilAt && b.replayUntilAt > session.startsAt ? b.replayUntilAt : null,
        providerSyncedAt: ctx.now,
        providerSyncError: b.cancelled ? "cancelled_in_webinargeek" : !endedAt && b.startsAt && Math.abs(b.startsAt.getTime() - session.startsAt.getTime()) > MINUTE ? "different_start" : null,
        updatedAt: ctx.now,
      })
      .where(eq(webinars.id, found.webinar.id))
      .returning();
    if (!endedAt) await syncMissingSeats(ctx, w!, broadcastId);

    const viewers: WebinarGeekViewer[] = [];
    for (let page = 1; page <= 50; page++) {
      const r = await client.listSubscriptions(broadcastId, page);
      viewers.push(...r.viewers);
      if (!r.hasMore) break;
    }
    let queued = 0;
    let added = 0;
    const watchedLive = new Set<string>();
    for (const v of viewers) {
      const watched = v.watchSec > 0 || v.replaySec > 0 || v.watchedLive || v.watchedReplay;
      if (v.unsubscribed && !watched) continue;
      const { registration, created } = await registrationOf(ctx, w!, v);
      if (!registration) continue;
      if (created) added++;
      if (v.watchedLive || v.watchSec > 0) watchedLive.add(registration.id);
      if (!watched) continue;
      // The key holds what the list says about this person: the same numbers are never fetched twice.
      const job = await ctx.enqueue({
        kind: "webinar.import_viewer",
        payload: { registrationId: registration.id, subscriptionId: v.id },
        key: `webinar:${w!.id}:viewer:${v.id}:${v.watchSec}:${v.replaySec}`,
      });
      if (job.inserted) queued++;
    }
    const missed = endedAt && ctx.now.getTime() >= endedAt.getTime() + RESULTS_FINAL_AFTER_MS ? await settleMissed(ctx, w!, watchedLive) : 0;
    return { hasEnded: !!endedAt, viewers: viewers.length, queued, added, missed };
  } catch (error) {
    await recordPullError(ctx, found.webinar.id, error);
    throw error;
  }
}

/**
 * The registration of someone in WebinarGeek: by subscription id, then by our booking id, then by
 * email. A person BEAM does not know yet becomes a contact without any marketing consent.
 */
async function registrationOf(ctx: Ctx, w: WebinarRow, v: WebinarGeekViewer): Promise<{ registration: RegistrationRow | null; created: boolean }> {
  const tx = ctx.tx;
  const [bySubscription] = await tx
    .select()
    .from(webinarRegistrations)
    .where(and(eq(webinarRegistrations.webinarId, w.id), eq(webinarRegistrations.providerSubscriptionId, v.id)));
  if (bySubscription) return { registration: bySubscription, created: false };
  const [seat] =
    v.externalId && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v.externalId)
      ? await tx.select({ id: bookings.id, personId: bookings.personId }).from(bookings).where(and(eq(bookings.id, v.externalId), eq(bookings.sessionId, w.sessionId!)))
      : [];
  let personId: string;
  if (seat) personId = await resolveCanonicalPersonId(tx, seat.personId);
  else {
    try {
      ({ personId } = await findOrCreatePersonByEmail(tx, ctx, {
        email: v.email,
        ...(v.firstName ? { firstName: v.firstName } : {}),
        ...(v.lastName ? { lastName: v.lastName } : {}),
        locale: w.spokenLocale,
        acquisition: { source: "webinar", campaign: w.slug, webinar_id: w.id, utm: v.utm },
      }));
    } catch (error) {
      // An address crm refuses: the person is left out, the others go on.
      if ((error as { code?: unknown }).code === "validation") return { registration: null, created: false };
      throw error;
    }
  }
  const [existing] = await tx
    .select({ id: webinarRegistrations.id })
    .from(webinarRegistrations)
    .where(and(eq(webinarRegistrations.webinarId, w.id), eq(webinarRegistrations.personId, personId)));
  const registration = await ensureRegistration(ctx, w, personId, { source: seat ? "booking" : "provider", locale: w.spokenLocale, utm: v.utm, bookingId: seat?.id ?? null, subscriptionId: v.id, registeredAt: v.createdAt });
  return { registration, created: !existing };
}

/** `webinar.no_show` and the seat's status for everyone who registered for the live part and was not there. */
async function settleMissed(ctx: Ctx, w: WebinarRow, watchedLive: ReadonlySet<string>): Promise<number> {
  const regs = await ctx.tx
    .select()
    .from(webinarRegistrations)
    .where(and(eq(webinarRegistrations.webinarId, w.id), eq(webinarRegistrations.status, "registered"), eq(webinarRegistrations.registeredMode, "live")))
    .orderBy(asc(webinarRegistrations.id));
  const replayAvailable = w.isReplayEnabled && !(w.replayUntilAt && w.replayUntilAt <= ctx.now);
  let missed = 0;
  for (const r of regs) {
    if (watchedLive.has(r.id)) continue;
    const out = await ctx.recordEvent({
      kind: "webinar.no_show",
      personId: r.personId,
      mode: "live",
      ref: { type: "webinar_registration", id: r.id },
      data: { webinar_id: w.id, registration_id: r.id, replay_available: replayAvailable, replay_until_at: replayAvailable ? w.replayUntilAt : null },
      dedupeKey: factKey(r.id, "live", "no_show"),
    });
    if (out.id === null) continue;
    missed++;
    if (r.bookingId) await setWebinarSeatAttendance(ctx.tx, { bookingId: r.bookingId, attendedAt: null, now: ctx.now });
  }
  if (!w.finalisedAt) await ctx.tx.update(webinars).set({ finalisedAt: ctx.now }).where(eq(webinars.id, w.id));
  return missed;
}

// ---------------------------------------------------------------------------------------------
// Results: one person
// ---------------------------------------------------------------------------------------------

const digest = (...parts: string[]) => createHash("sha256").update(parts.join("\n")).digest("hex");

/** The same viewing session always gets the same view id, so a second import finds its own rows. */
export function viewIdOf(registrationId: string, mode: WatchMode, startAt: Date): string {
  const h = digest(registrationId, mode, startAt.toISOString());
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** WebinarGeek gives polls and calls to action no id: a readable key from the text, with a short digest against look-alikes. */
export function keyOf(text: string): string {
  const slug = text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9\s_]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 31)
    .replace(/_+$/, "");
  return `${slug || "x"}_${digest(text.trim()).slice(0, 8)}`;
}

/** Pieces of at most 30 seconds from `resumeSec` to the end, each stamped with the moment it was watched. */
export function segmentsOf(s: Pick<WebinarGeekViewingSession, "startAt" | "fromSec" | "toSec">, resumeSec = s.fromSec): Array<{ fromSec: number; toSec: number; recordedAt: Date }> {
  const out: Array<{ fromSec: number; toSec: number; recordedAt: Date }> = [];
  const end = Math.min(s.toSec, 12 * 3600);
  for (let from = Math.max(s.fromSec, resumeSec); from < end; from += WEBINAR_LIMITS.maxSegmentSec) {
    const to = Math.min(end, from + WEBINAR_LIMITS.maxSegmentSec);
    out.push({ fromSec: from, toSec: to, recordedAt: new Date(s.startAt.getTime() + (to - s.fromSec) * 1000) });
  }
  return out;
}

/** The viewing sessions, or one made of the total when WebinarGeek lists none (older broadcasts). */
function viewsOf(list: WebinarGeekViewingSession[], totalSec: number, startAt: Date): WebinarGeekViewingSession[] {
  if (list.length) return list.filter((s) => s.toSec > s.fromSec);
  return totalSec > 0 ? [{ startAt, endAt: null, fromSec: 0, toSec: totalSec }] : [];
}

export type StoreViewerResult = { skipped: string } | { segments: number; interactions: number; facts: number };

/** Fetches one person's details and stores what BEAM does not have yet. */
export async function importViewer(ctx: Ctx, input: { registrationId: string; subscriptionId: string }): Promise<StoreViewerResult> {
  const client = webinarGeekFor(ctx);
  if (!client) return { skipped: "not_configured" };
  return storeViewer(ctx, input.registrationId, await client.getSubscription(input.subscriptionId));
}

export async function storeViewer(ctx: Ctx, registrationId: string, v: WebinarGeekViewer): Promise<StoreViewerResult> {
  const tx = ctx.tx;
  const r = await lockRegistration(tx, registrationId);
  const [w] = await tx.select().from(webinars).where(eq(webinars.id, r.webinarId));
  if (!w || w.provider !== "webinargeek") return { skipped: "not_a_webinargeek_webinar" };
  const ref = { type: "webinar_registration", id: r.id };
  const start = w.liveStartedAt ?? w.startsAt ?? ctx.now;
  const end = w.liveEndedAt ?? start;
  let segments = 0;
  let interactions = 0;
  let facts = 0;

  for (const mode of ["live", "replay"] as const) {
    const views = mode === "live" ? viewsOf(v.sessions, v.watchSec, v.watchStartAt ?? start) : viewsOf(v.replaySessions, v.replaySec, v.replayStartAt ?? end);
    if (!views.length) continue;
    for (const view of views) {
      const viewId = viewIdOf(r.id, mode, view.startAt);
      const [stored] = await tx
        .select({ toSec: sql<number | null>`max(${watchSegments.toSec})` })
        .from(watchSegments)
        .where(and(eq(watchSegments.registrationId, r.id), eq(watchSegments.viewId, viewId)));
      const seenTo = stored?.toSec ?? null;
      if (seenTo === null) {
        await tx.insert(webinarInteractions).values({ registrationId: r.id, webinarId: w.id, mode, kind: "started", viewId, payload: { provider: "webinargeek" }, atSec: view.fromSec, occurredAt: view.startAt });
        interactions++;
      }
      const rows = segmentsOf(view, seenTo ?? view.fromSec);
      if (rows.length) await tx.insert(watchSegments).values(rows.map((s) => ({ ...s, registrationId: r.id, webinarId: w.id, mode, viewId })));
      segments += rows.length;
    }
    const firstAt = new Date(Math.min(...views.map((x) => x.startAt.getTime())));
    const lastAt = new Date(Math.min(ctx.now.getTime(), Math.max(...views.map((x) => x.startAt.getTime() + (x.toSec - x.fromSec) * 1000))));
    await ctx.recordEvent({ kind: "webinar.started", personId: r.personId, mode, ref, occurredAt: firstAt, data: { webinar_id: w.id, registration_id: r.id }, dedupeKey: factKey(r.id, mode, "started") });
    facts += (await writeFacts(tx, (e) => ctx.recordEvent(e), w, r, mode, await watchOf(tx, r.id, mode), lastAt)).length;
    if (mode === "live" && r.bookingId) await setWebinarSeatAttendance(tx, { bookingId: r.bookingId, attendedAt: firstAt, now: ctx.now });
  }

  // No answer says whether it was given live: a moment after the end is the replay; polls have no moment.
  const sawLive = v.watchedLive || v.watchSec > 0;
  const modeAt = (at: Date | null): WatchMode => (at ? (w.liveEndedAt && at > w.liveEndedAt ? "replay" : "live") : sawLive ? "live" : "replay");
  const base = { registrationId: r.id, webinarId: w.id };

  for (const p of v.polls) {
    const answers = [...new Set(p.answers.map((a) => a.trim()).filter(Boolean))];
    if (!answers.length) continue;
    const mode = modeAt(null);
    const poll = await ensurePoll(tx, w, p.question.trim(), answers);
    const optionKeys = answers.map(keyOf);
    const [row] = await tx
      .insert(webinarInteractions)
      .values({ ...base, mode, kind: "poll_answer", pollId: poll.id, payload: { option_keys: optionKeys }, occurredAt: end })
      .onConflictDoNothing()
      .returning({ id: webinarInteractions.id });
    if (!row) continue;
    interactions++;
    await ctx.recordEvent({
      kind: "webinar.poll_answered",
      personId: r.personId,
      mode,
      ref,
      data: { webinar_id: w.id, registration_id: r.id, poll_key: poll.key, option_keys: optionKeys, option_key: optionKeys.length === 1 ? optionKeys[0]! : null },
      dedupeKey: `webinar_reg:${r.id}:${mode}:poll:${poll.id}`,
    });
  }

  const known = await tx
    .select({ kind: webinarInteractions.kind, ctaId: webinarInteractions.ctaId, at: webinarInteractions.occurredAt, text: sql<string | null>`${webinarInteractions.payload}->>'text'`, evaluation: sql<string | null>`${webinarInteractions.payload}->>'evaluation'` })
    .from(webinarInteractions)
    .where(and(eq(webinarInteractions.registrationId, r.id), inArray(webinarInteractions.kind, ["cta_clicked", "question", "chat"])));

  for (const c of v.ctas) {
    const at = c.at ?? end;
    const mode = modeAt(c.at);
    const cta = await ensureCta(tx, w, c.title.trim(), c.url);
    if (known.some((k) => k.kind === "cta_clicked" && k.ctaId === cta.id && k.at.getTime() === at.getTime())) continue;
    await tx.insert(webinarInteractions).values({ ...base, mode, kind: "cta_clicked", ctaId: cta.id, payload: { url: cta.url }, occurredAt: at });
    interactions++;
    await ctx.recordEvent({ kind: "webinar.cta_clicked", personId: r.personId, mode, ref, occurredAt: at, data: { webinar_id: w.id, registration_id: r.id, cta_key: cta.key, url: cta.url }, dedupeKey: `webinar_reg:${r.id}:${mode}:cta:${cta.id}` });
  }

  for (const q of v.questions) {
    const text = q.text.trim().slice(0, 500);
    const at = q.at ?? end;
    if (!text || known.some((k) => k.kind === "question" && k.text === text && k.at.getTime() === at.getTime())) continue;
    const mode = modeAt(q.at);
    const [row] = await tx.insert(webinarInteractions).values({ ...base, mode, kind: "question", payload: { text }, occurredAt: at }).returning({ id: webinarInteractions.id });
    interactions++;
    await ctx.recordEvent({ kind: "webinar.question_asked", personId: r.personId, mode, ref, occurredAt: at, data: { webinar_id: w.id, registration_id: r.id, interaction_id: row!.id }, dedupeKey: `webinar_question:${row!.id}:asked` });
  }

  // The evaluation form: one line per question, shown as feedback on the Results tab.
  for (const e of v.evaluation) {
    const question = e.question.trim().slice(0, 200);
    const text = e.answers.map((a) => a.trim()).filter(Boolean).join(", ").slice(0, 500);
    if (!text || known.some((k) => k.kind === "chat" && k.evaluation === question)) continue;
    await tx.insert(webinarInteractions).values({ ...base, mode: modeAt(null), kind: "chat", payload: { text, evaluation: question }, occurredAt: end });
    interactions++;
  }
  return { segments, interactions, facts };
}

/** The poll of a question, with the answers seen so far as its options. */
async function ensurePoll(tx: Tx, w: WebinarRow, question: string, answers: string[]): Promise<{ id: string; key: string }> {
  const key = keyOf(question);
  const options = answers.map((a) => ({ key: keyOf(a), label: { [w.spokenLocale]: a } }));
  await tx
    .insert(webinarPolls)
    .values({ webinarId: w.id, key, question: { [w.spokenLocale]: question }, options, allowMultiple: answers.length > 1 })
    .onConflictDoNothing();
  const [poll] = await tx
    .select()
    .from(webinarPolls)
    .where(and(eq(webinarPolls.webinarId, w.id), eq(webinarPolls.key, key)))
    .for("update");
  const missing = options.filter((o) => !poll!.options.some((p) => p.key === o.key));
  if (missing.length && poll!.options.length + missing.length <= 40) {
    await tx
      .update(webinarPolls)
      .set({ options: [...poll!.options, ...missing], allowMultiple: poll!.allowMultiple || answers.length > 1, updatedAt: new Date() })
      .where(eq(webinarPolls.id, poll!.id));
  }
  return poll!;
}

/** The call to action of a title. A button without an address (a form, a shop item) gets WebinarGeek's own. */
async function ensureCta(tx: Tx, w: WebinarRow, title: string, url: string | null): Promise<{ id: string; key: string; url: string }> {
  const key = keyOf(title);
  await tx
    .insert(webinarCtas)
    .values({ webinarId: w.id, key, label: { [w.spokenLocale]: title }, url: url && url.length <= 2000 ? url : "https://app.webinargeek.com/" })
    .onConflictDoNothing();
  const [cta] = await tx
    .select()
    .from(webinarCtas)
    .where(and(eq(webinarCtas.webinarId, w.id), eq(webinarCtas.key, key)));
  return cta!;
}
