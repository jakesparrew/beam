/**
 * webinar schedules (`defineSchedule`, cron in Europe/Brussels; webinar spec section 4.6). Facade
 * read by `pnpm gen:indexes`: every `kind` is a literal and is also a job in `jobs.ts`. A scan is
 * one indexed select, then one `enqueue` per webinar with the per-minute key of section 4.5.
 *
 * webinar-P2: `webinar.scan_live` (every minute) and `webinar.scan_recordings` (every 10
 * minutes). webinar-P4 adds `webinar.scan_finalise` (every 5 minutes), webinar-P6 `webinar.preflight`
 * (every 5 minutes; its handler `runPreflightScan` is in `server/preflight.ts`). WebinarGeek
 * webinars have one scan of their own, `webinar.scan_results` (every 15 minutes); the others read only
 * webinars of BEAM's own player.
 */
import { z } from "zod";
import { sessions, webinars } from "@beam/db/schema";
import { and, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "@/lib/ctx";
import { defineSchedule, type JobCtx } from "@/lib/job-runner";
import { jobKeys } from "./server/lifecycle";
import { PULL_DAYS } from "./server/webinargeek";

export const ScanLiveInput = z.object({}).passthrough();
export const ScanRecordingsInput = z.object({}).passthrough();
export const ScanFinaliseInput = z.object({}).passthrough();

/** A published webinar is synced from 30 minutes before its start. */
export const SYNC_LEAD_MS = 30 * 60_000;
/**
 * A published webinar that never went live is synced at most this long after its start
 * (`webinar.finalise` marks it `never_live` at 2 h; staff then reschedule or cancel).
 */
export const SYNC_TAIL_MS = 6 * 3600_000;
/** Recordings are polled for 48 hours (edge case 22). */
export const RECORDING_WINDOW_MS = 48 * 3600_000;

/** `webinar.sync_status` for live and simulive webinars that are live or about to start. */
export async function runScanLive(ctx: JobCtx): Promise<{ enqueued: number }> {
  const now = ctx.now;
  const rows = await ctx.tx
    .select({ id: webinars.id })
    .from(webinars)
    .where(
      and(
        eq(webinars.provider, "native"),
        inArray(webinars.mode, ["live", "simulive"]),
        or(
          eq(webinars.status, "live"),
          and(
            eq(webinars.status, "published"),
            lte(webinars.startsAt, new Date(now.getTime() + SYNC_LEAD_MS)),
            gt(webinars.startsAt, new Date(now.getTime() - SYNC_TAIL_MS)),
          ),
        ),
      ),
    );
  for (const r of rows) await ctx.enqueue({ kind: "webinar.sync_status", payload: { webinarId: r.id }, key: jobKeys.status(r.id, now) });
  return { enqueued: rows.length };
}

/**
 * `webinar.fetch_recording` for live webinars ended less than 48 h ago without a duration, and
 * for any webinar whose recording is set without a duration and changed in the last 48 h
 * (simulive and on-demand uploads still processing).
 */
export async function runScanRecordings(ctx: JobCtx): Promise<{ enqueued: number }> {
  const now = ctx.now;
  const since = new Date(now.getTime() - RECORDING_WINDOW_MS);
  const rows = await ctx.tx
    .select({ id: webinars.id })
    .from(webinars)
    .where(
      and(
        eq(webinars.provider, "native"),
        isNull(webinars.durationSec),
        sql`${webinars.status} not in ('cancelled', 'archived')`,
        or(
          and(eq(webinars.mode, "live"), eq(webinars.status, "ended"), gt(webinars.liveEndedAt, since)),
          and(isNotNull(webinars.recordingVideoId), gt(webinars.updatedAt, since)),
        ),
      ),
    );
  for (const r of rows) await ctx.enqueue({ kind: "webinar.fetch_recording", payload: { webinarId: r.id }, key: jobKeys.recording(r.id, now) });
  return { enqueued: rows.length };
}

/**
 * `webinar.finalise` (rule 29) for webinars not finalised yet: live and simulive webinars `ended`
 * at least 30 minutes ago whose replay situation is known (recording and duration set, replay
 * disabled, or ended 48 h ago), and live webinars still `published` 2 hours after their start
 * (never live). The job key carries `version`, so a reschedule gets its own finalise.
 */
export async function runScanFinalise(ctx: JobCtx): Promise<{ enqueued: number }> {
  const now = ctx.now;
  const endedBefore = new Date(now.getTime() - 30 * 60_000);
  const waitedOut = new Date(now.getTime() - RECORDING_WINDOW_MS);
  const neverLiveBefore = new Date(now.getTime() - 2 * 3600_000);
  const rows = await ctx.tx
    .select({ id: webinars.id, version: webinars.version })
    .from(webinars)
    .where(
      and(
        eq(webinars.provider, "native"),
        isNull(webinars.finalisedAt),
        or(
          and(
            inArray(webinars.mode, ["live", "simulive"]),
            eq(webinars.status, "ended"),
            lte(webinars.liveEndedAt, endedBefore),
            or(
              eq(webinars.isReplayEnabled, false),
              and(isNotNull(webinars.recordingVideoId), isNotNull(webinars.durationSec)),
              lte(webinars.liveEndedAt, waitedOut),
            ),
          ),
          and(eq(webinars.mode, "live"), eq(webinars.status, "published"), lte(webinars.startsAt, neverLiveBefore)),
        ),
      ),
    );
  for (const r of rows) await ctx.enqueue({ kind: "webinar.finalise", payload: { webinarId: r.id }, key: jobKeys.finalise(r.id, r.version) });
  return { enqueued: rows.length };
}

const HOUR_MS = 3600_000;

/**
 * Whether a WebinarGeek webinar is read again now. After the end: every hour for four hours (the
 * numbers are complete after about two), every six hours that day, then once a day for two weeks
 * (replay viewers). In the three days before the start every six hours, so a seat WebinarGeek missed
 * is registered in time and a start that differs is noticed.
 */
export function isPullDue(s: { startsAt: Date; endsAt: Date; syncedAt: Date | null }, now: Date): boolean {
  const sinceEnd = now.getTime() - s.endsAt.getTime();
  const untilStart = s.startsAt.getTime() - now.getTime();
  let every: number;
  if (untilStart > 0) {
    if (untilStart > 72 * HOUR_MS) return false;
    every = 6 * HOUR_MS;
  } else if (sinceEnd < HOUR_MS / 4 || sinceEnd > PULL_DAYS * 24 * HOUR_MS) return false;
  else every = sinceEnd < 4 * HOUR_MS ? HOUR_MS : sinceEnd < 24 * HOUR_MS ? 6 * HOUR_MS : 24 * HOUR_MS;
  // Five minutes of slack: the scan runs every quarter and the previous run ended a little later.
  return !s.syncedAt || now.getTime() - s.syncedAt.getTime() >= every - 5 * 60_000;
}

/** `webinar.pull_results` for the WebinarGeek webinars that are due; at most one an hour each, also when it keeps failing. */
export async function runScanResults(ctx: JobCtx): Promise<{ enqueued: number }> {
  const now = ctx.now;
  const rows = await ctx.tx
    .select({ sessionId: sessions.id, startsAt: sessions.startsAt, endsAt: sessions.endsAt, syncedAt: webinars.providerSyncedAt })
    .from(sessions)
    .leftJoin(webinars, eq(webinars.sessionId, sessions.id))
    .where(
      and(
        eq(sessions.kind, "event"),
        eq(sessions.eventCategory, "webinar"),
        isNull(sessions.webinarId),
        isNotNull(sessions.webinarGeekBroadcastId),
        inArray(sessions.status, ["open", "closed"]),
        gt(sessions.endsAt, new Date(now.getTime() - PULL_DAYS * 24 * HOUR_MS)),
        lte(sessions.startsAt, new Date(now.getTime() + 72 * HOUR_MS)),
      ),
    );
  const due = rows.filter((r) => isPullDue(r, now));
  for (const r of due) await ctx.enqueue({ kind: "webinar.pull_results", payload: { sessionId: r.sessionId }, key: `webinar_session:${r.sessionId}:pull:${now.toISOString().slice(0, 13)}` });
  return { enqueued: due.length };
}

export const schedules = [
  defineSchedule({ kind: "webinar.scan_live", cron: "* * * * *", catchUp: false }),
  defineSchedule({ kind: "webinar.scan_recordings", cron: "*/10 * * * *", catchUp: false }),
  defineSchedule({ kind: "webinar.scan_finalise", cron: "*/5 * * * *", catchUp: false }),
  defineSchedule({ kind: "webinar.preflight", cron: "*/5 * * * *", catchUp: false }),
  defineSchedule({ kind: "webinar.scan_results", cron: "*/15 * * * *", catchUp: false }),
];
