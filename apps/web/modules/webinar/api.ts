/**
 * webinar's cross-module door (02-data-model section 6.12, webinar spec 4.7). Every function
 * another module calls in R2-R4 is declared here with its final signature; each takes the
 * caller's `db`/`tx` first (OD-15). Every function is implemented now: webinar-P1 implemented
 * `mergePersons`; webinar-P3 the registration and discovery functions (`getWebinarForSession`, `listPublicWebinars`,
 * `listPersonWebinars`, `listUpcomingRegistrationsForPerson`, `getWebinarCards`, `getAccessUrl`,
 * `WebinarSignup`); webinar-P6 the ops-facing stats (`getPersonWebinarStats`,
 * `countWebinarLeadsWithoutBooking`, `listWebinarLeadsWithoutBooking`, `listUpcomingWebinarHealth`,
 * built in `server/report.ts`); webinar-P7 the marketing figures (`getWebinarKpis`,
 * `funnelByCampaign`, built in `server/kpis.ts`); webinar-P8 the R4 weekly facts
 * (`getWebinarWeeklyFacts`, built in `server/ai-facts.ts` over `v_webinar_performance_daily`).
 *
 * Implementing packages: webinar-P3 (`getWebinarForSession`, `listPublicWebinars`,
 * `listPersonWebinars`, `listUpcomingRegistrationsForPerson`, `getWebinarCards`, `getAccessUrl`,
 * `WebinarSignup`), webinar-P6 (`getPersonWebinarStats`, `countWebinarLeadsWithoutBooking`,
 * `listWebinarLeadsWithoutBooking`, `listUpcomingWebinarHealth`), webinar-P7 (`getWebinarKpis`, `funnelByCampaign`)
 * and webinar-P8 (`getWebinarWeeklyFacts`).
 */
import type { DbOrTx, Tx } from "@beam/db";
import { webinarPresenters, webinarRegistrations, webinars } from "@beam/db/schema";
import { URL_SEGMENT, type Locale, type LocalizedText } from "@beam/core/i18n";
import { titleIn, webinarLandingUrl } from "@beam/email/templates/webinar";
import { and, asc, eq, gt, inArray, notInArray, or, sql } from "@/lib/ctx";
import type { WatchMode, WebinarMode, WebinarStatus } from "@beam/core/webinar";
import { PUBLIC_STATUSES, isUpcoming, listPersonRegistrations, listPublicWebinarRows, type PersonRegistrationRow } from "./queries";
import { accessUrlOf } from "./server/registration";
import { countLeadsWithoutBooking, listLeadsWithoutBooking, personWebinarStats, upcomingWebinarHealth } from "./server/report";
import { funnelByCampaign as campaignFunnel, webinarKpis, type CampaignFunnelRow } from "./server/kpis";
import { webinarWeeklyFacts } from "./server/ai-facts";
import type { WebinarRow } from "./server/lifecycle";

export type { WatchMode, WebinarMode, WebinarStatus } from "@beam/core/webinar";
export type { CampaignFunnelRow } from "./server/kpis";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type WebinarSummary = {
  id: string;
  slug: string;
  title: LocalizedText;
  mode: WebinarMode;
  status: WebinarStatus;
  startsAt: Date | null;
  sessionId: string | null;
  spokenLocale: Locale;
  landingPath: string;
};

export type PersonWebinarRow = {
  registrationId: string;
  webinarId: string;
  /** The bookable event of a WebinarGeek webinar; null for the own player. */
  sessionId: string | null;
  title: LocalizedText;
  mode: WebinarMode;
  registeredMode: WatchMode;
  status: "registered" | "cancelled" | "blocked";
  startsAt: Date | null;
  watchedSec: Record<WatchMode, number>;
  attended: Record<WatchMode, boolean>;
};

export type PersonWebinarStats = {
  webinarsRegistered: number;
  webinarsAttendedLive: number;
  replaysWatched: number;
  onDemandWatched: number;
  watchSecTotal: number;
  pollAnswers: number;
  ctaClicks: number;
  lastRegisteredAt: Date | null;
  lastAttendedAt: Date | null;
};

export type WebinarKpis = {
  webinars: number;
  registrations: number;
  liveAttendanceRate: number;
  replayViewRate: number;
  conversionRate: number;
  revenueCents: number;
  bySegment: Record<"lead" | "customer" | "member", { registrations: number; attended: number; converted: number }>;
  byUtmCampaign: Array<{ campaign: string | null; registrations: number; attended: number; converted: number }>;
};

function summaryOf(w: WebinarRow, locale: Locale): WebinarSummary {
  return {
    id: w.id,
    slug: w.slug,
    title: w.title,
    mode: w.mode,
    status: w.status,
    startsAt: w.startsAt,
    sessionId: w.sessionId,
    spokenLocale: w.spokenLocale,
    landingPath: `/${URL_SEGMENT[locale]}/webinars/${w.slug}`,
  };
}

function personRowOf(x: PersonRegistrationRow): PersonWebinarRow {
  return {
    registrationId: x.registration.id,
    webinarId: x.webinar.id,
    sessionId: x.webinar.sessionId,
    title: x.webinar.title,
    mode: x.webinar.mode,
    registeredMode: x.registration.registeredMode,
    status: x.registration.status,
    startsAt: x.webinar.startsAt,
    watchedSec: x.watchedSec,
    attended: x.attended,
  };
}

export type WebinarCard = { id: string; slug: string; title: string; mode: WebinarMode; startsAt: Date | null; spokenLocale: Locale; landingUrl: string };

export async function getWebinarForSession(db: DbOrTx, sessionId: string): Promise<WebinarSummary | null> {
  const [w] = await db.select().from(webinars).where(and(eq(webinars.sessionId, sessionId), eq(webinars.provider, "native"), inArray(webinars.status, [...PUBLIC_STATUSES])));
  return w ? summaryOf(w, w.spokenLocale) : null;
}

/** Upcoming and live webinars, then on-demand ones, offered in `locale` (section 5.3). */
export async function listPublicWebinars(db: DbOrTx, opts: { locale: Locale; from: Date; limit: number }): Promise<WebinarSummary[]> {
  return (await listPublicWebinarRows(db, opts)).map((w) => summaryOf(w, opts.locale));
}

/** Every registration of the person (and of persons merged into them), newest first (crm person card). */
export async function listPersonWebinars(db: DbOrTx, personId: string): Promise<PersonWebinarRow[]> {
  return (await listPersonRegistrations(db, personId)).map(personRowOf);
}

/** `v_person_webinar_stats` of the resolved person (zeros without history; the person card). */
export function getPersonWebinarStats(db: DbOrTx, personId: string): Promise<PersonWebinarStats> {
  return personWebinarStats(db, personId);
}

/** Absolute https URL `/<l>/w/<token>` at the registration's current `token_version`. */
export function getAccessUrl(db: DbOrTx, registrationId: string, locale: Locale): Promise<string> {
  return accessUrlOf(db, registrationId, locale);
}

/**
 * crm's merge hook (edge case 19, cross-module decision 19), called before crm's generic repoint
 * (`webinar_registrations` is `skip` there). A loser registration for a webinar the winner is not
 * registered for is repointed to the winner (`moved`). When both are registered, the loser's
 * registration stays on the loser id with its append-only segments and interactions
 * (`collapsed`); the views fold it into the winner through `persons.merged_into_person_id`.
 * Nothing in an append-only table is touched and `beam.allow_rewrite` is never set.
 *
 * Presenter rows (mutable) are settled here too, so the generic repoint never meets the
 * presenter identity index: the loser's row moves to the winner, or is dropped when the winner
 * already presents that webinar.
 */
export async function mergePersons(tx: Tx, winnerPersonId: string, loserPersonId: string): Promise<{ moved: number; collapsed: number }> {
  if (winnerPersonId === loserPersonId) return { moved: 0, collapsed: 0 };
  const winnerWebinars = tx
    .select({ id: webinarRegistrations.webinarId })
    .from(webinarRegistrations)
    .where(eq(webinarRegistrations.personId, winnerPersonId));
  const moved = await tx
    .update(webinarRegistrations)
    .set({ personId: winnerPersonId, updatedAt: new Date() })
    .where(and(eq(webinarRegistrations.personId, loserPersonId), notInArray(webinarRegistrations.webinarId, winnerWebinars)))
    .returning({ id: webinarRegistrations.id });
  const [left] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(webinarRegistrations)
    .where(eq(webinarRegistrations.personId, loserPersonId));

  const winnerPresents = tx
    .select({ id: webinarPresenters.webinarId })
    .from(webinarPresenters)
    .where(eq(webinarPresenters.personId, winnerPersonId));
  await tx
    .delete(webinarPresenters)
    .where(and(eq(webinarPresenters.personId, loserPersonId), inArray(webinarPresenters.webinarId, winnerPresents)));
  await tx
    .update(webinarPresenters)
    .set({ personId: winnerPersonId, updatedAt: new Date() })
    .where(eq(webinarPresenters.personId, loserPersonId));

  return { moved: moved.length, collapsed: Number(left?.n ?? 0) };
}

/**
 * R3, the ops marketing dashboard: native registrations made in `[from, to)` (not cancelled, no
 * testers, one per resolved person and webinar). `liveAttendanceRate` = live `attended` ÷
 * `registered_mode = 'live'`; conversion within `periodDays` of the anchor (rule 40); the
 * segments split on the `person_status` snapshot; campaigns are `lower(trim(utm.campaign))`.
 */
export function getWebinarKpis(db: DbOrTx, input: { from: Date; to: Date; periodDays: number }): Promise<WebinarKpis> {
  return webinarKpis(db, input);
}

/**
 * R3 campaign funnel (blueprint 33): per UTM campaign of the registrations made in `[from, to)`:
 * registrations -> attended -> first visit -> first purchase (within `periodDays` of the anchor),
 * with `ad_spend_daily` spend of the same campaign and days, cost per registration and
 * click-to-registration rate (registrations ÷ ad clicks); all three null without ad rows.
 */
export function funnelByCampaign(db: DbOrTx, input: { from: Date; to: Date; periodDays: number }): Promise<CampaignFunnelRow[]> {
  return campaignFunnel(db, input);
}

/**
 * R4, ops' weekly management summary (rule 78): non-personal sums of `v_webinar_performance_daily`
 * over the seven Brussels days starting on the date of `weekStart`, as the facts
 * `registrations`, `live_attendees`, `replay_viewers`, `on_demand_viewers`, `avg_live_watch_min`,
 * `cta_clicks` and `conversions_30d` (in that order; see `server/ai-facts.ts`).
 */
export function getWebinarWeeklyFacts(db: DbOrTx, weekStart: Date): Promise<Array<{ fact: string; value: number }>> {
  return webinarWeeklyFacts(db, weekStart);
}

/**
 * "Webinar leads have not booked" (ops card `webinar_leads_not_booked`, ops rule 29): lead
 * registrations of webinars started since `startedSince` whose person has no booking created
 * after registering. The one definition; `listWebinarLeadsWithoutBooking` returns its rows.
 */
export function countWebinarLeadsWithoutBooking(db: DbOrTx, input: { startedSince: Date }): Promise<number> {
  return countLeadsWithoutBooking(db, input);
}

/** The rows of `countWebinarLeadsWithoutBooking`, newest registrations first. */
export function listWebinarLeadsWithoutBooking(
  db: DbOrTx,
  input: { startedSince: Date; limit: number },
): Promise<Array<{ personId: string; webinarId: string; registeredAt: Date }>> {
  return listLeadsWithoutBooking(db, input);
}

/** Email `webinar` block (email-P8); unknown, draft, cancelled and archived ids are left out; order follows `ids`. */
export async function getWebinarCards(tx: DbOrTx, ids: string[], locale: Locale): Promise<WebinarCard[]> {
  const wanted = [...new Set(ids.filter((id) => UUID.test(id)))];
  if (!wanted.length) return [];
  const rows = await tx.select().from(webinars).where(and(inArray(webinars.id, wanted), eq(webinars.provider, "native"), inArray(webinars.status, [...PUBLIC_STATUSES])));
  const byId = new Map(rows.map((w) => [w.id, w]));
  return wanted.flatMap((id) => {
    const w = byId.get(id);
    if (!w) return [];
    return [
      {
        id: w.id,
        slug: w.slug,
        title: titleIn(w.title, locale),
        mode: w.mode,
        startsAt: w.startsAt,
        spokenLocale: w.spokenLocale,
        landingUrl: webinarLandingUrl(w.slug, locale),
      },
    ];
  });
}

/**
 * Email's content library and its webinar picker, titled like `getWebinarCards`. Without `ids`:
 * published webinars offered in `locale`, live and simulive ones that start after `now` first
 * (soonest first), then on-demand ones, at most `limit` (1 to 100); `q` matches the title in
 * `locale`. With `ids`: exactly those public webinars, for the card of a block that already
 * points at one. No person data.
 */
export async function listWebinarOptions(
  db: DbOrTx,
  input: { locale: Locale; now: Date; limit: number; q?: string; ids?: string[] },
): Promise<Array<{ webinarId: string; title: string; mode: WebinarMode; startsAt: Date | null }>> {
  const ids = input.ids?.filter((id) => UUID.test(id));
  if (ids && !ids.length) return [];
  const q = input.q?.trim();
  const rows = await db
    .select({ webinarId: webinars.id, title: webinars.title, mode: webinars.mode, startsAt: webinars.startsAt })
    .from(webinars)
    .where(
      ids
        ? and(inArray(webinars.id, ids), eq(webinars.provider, "native"), inArray(webinars.status, [...PUBLIC_STATUSES]))
        : and(
            eq(webinars.provider, "native"),
            eq(webinars.status, "published"),
            sql`${input.locale} = any(${webinars.locales})`,
            or(eq(webinars.mode, "on_demand"), gt(webinars.startsAt, input.now)),
            q ? sql`${webinars.title}->>${input.locale} ilike ${`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}` : undefined,
          ),
    )
    .orderBy(sql`case when ${webinars.mode} = 'on_demand' then 1 else 0 end`, sql`${webinars.startsAt} asc nulls last`, asc(webinars.id))
    .limit(Math.max(1, Math.min(input.limit, 100)));
  return rows.map((w) => ({ ...w, title: titleIn(w.title, input.locale) }));
}

/** The person's `registered` webinars that are still to come or live, soonest first (site account home). */
export async function listUpcomingRegistrationsForPerson(db: DbOrTx, personId: string): Promise<PersonWebinarRow[]> {
  const now = new Date();
  return (await listPersonRegistrations(db, personId))
    // A WebinarGeek seat is a booking and stands in that list.
    .filter((x) => x.registration.status === "registered" && x.webinar.provider === "native" && isUpcoming(x.webinar, now))
    .sort((a, b) => (a.webinar.startsAt?.getTime() ?? 0) - (b.webinar.startsAt?.getTime() ?? 0))
    .map(personRowOf);
}

/** Ops daily digest: live and simulive webinars of the next 48 hours (and live now) with their broadcast state. */
export function listUpcomingWebinarHealth(
  db: DbOrTx,
  within: { hours: 48 },
): Promise<
  Array<{ webinarId: string; title: string; startsAt: Date; mode: WebinarMode; youtubeLifecycle: string | null; broadcastError: string | null; registrations: number }>
> {
  return upcomingWebinarHealth(db, within);
}

/** Server component `{ webinarId, locale }` for site's `webinar_signup` block. */
export { WebinarSignup } from "./ui/webinar-signup";
