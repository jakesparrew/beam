/**
 * The results of a WebinarGeek webinar for `/admin/sessions/[id]?tab=results`: one row per person
 * from the views every webinar uses, and how many watched at each minute. The page adds up the
 * figures (`summarise`), so a number on top always equals the rows below it.
 */
import { persons, sessions, webinarInteractions, webinarRegistrations, webinars } from "@beam/db/schema";
import type { LocalizedText } from "@beam/core/i18n";
import { and, asc, desc, eq, inArray, sql, type DbOrTx } from "@/lib/ctx";
import { rowsOf } from "@/lib/sensitive";
import type { WebinarRow } from "./lifecycle";
import { getCtaResults, getPollResults } from "./report";

/** Bookings this long after the webinar count as its result. */
export const RESULT_DAYS = 30;

export type ResultPerson = {
  personId: string;
  name: string;
  email: string | null;
  /** How they watched; `missed` once the numbers are final, `registered` before that. */
  state: "live" | "replay" | "missed" | "registered";
  watchedSec: number;
  /** Share of the webinar seen, 0 to 100 (live, or the replay when that was longer). */
  pct: number;
  stayedToEnd: boolean;
  clicks: number;
  answers: number;
  questions: number;
  bookedAfter: boolean;
  fromWebinarGeek: boolean;
};

export type WebinarResults = {
  webinar: WebinarRow;
  people: ResultPerson[];
  /** Viewers per minute of the live broadcast. */
  perMinute: number[];
  polls: Array<{ question: LocalizedText; respondents: number; options: Array<{ label: LocalizedText; count: number }> }>;
  clicks: Array<{ label: LocalizedText; url: string; people: number; booked: number }>;
  questions: Array<{ id: string; personId: string; name: string; text: string }>;
  feedback: Array<{ question: string; answers: string[] }>;
};

const sum = (v: Record<string, number>) => Object.values(v).reduce((a, b) => a + b, 0);
const nameOf = (p: { first: string | null; last: string | null; email: string | null }) => [p.first, p.last].filter(Boolean).join(" ") || p.email || "–";

export async function getWebinarResults(db: DbOrTx, sessionId: string): Promise<WebinarResults | null> {
  const [found] = await db.select({ w: webinars }).from(webinars).innerJoin(sessions, eq(sessions.id, webinars.sessionId)).where(and(eq(webinars.sessionId, sessionId), eq(webinars.provider, "webinargeek")));
  if (!found) return null;
  const w = found.w;
  const rows = rowsOf<Record<string, string | number | boolean | null>>(
    await db.execute(sql`select f.person_id::text as person_id, p.first_name, p.last_name, p.email, r.source::text as source,
        f.live_watched_sec, f.replay_watched_sec, f.live_is_end, f.replay_is_end,
        f.cta_clicks_live + f.cta_clicks_replay as clicks, f.poll_answers_live + f.poll_answers_replay as answers, f.questions,
        (least(c.first_booking_at, c.first_paid_order_at) <= f.anchor_at + make_interval(days => ${RESULT_DAYS}::int)) is true as booked
      from v_webinar_registration_facts f
      join webinar_registrations r on r.id = f.registration_id
      join persons p on p.id = f.person_id
      left join v_webinar_conversions c on c.registration_id = f.registration_id
      where f.webinar_id = ${w.id}::uuid and (f.status = 'registered' or f.live_watched_sec + f.replay_watched_sec > 0)`),
  );
  const duration = w.durationSec ?? w.plannedDurationMinutes * 60;
  const people = rows
    .map((r): ResultPerson => {
      const live = Number(r.live_watched_sec);
      const replay = Number(r.replay_watched_sec);
      const watchedSec = Math.max(live, replay);
      return {
        personId: String(r.person_id),
        name: nameOf({ first: r.first_name as string | null, last: r.last_name as string | null, email: r.email as string | null }),
        email: r.email as string | null,
        state: live > 0 ? "live" : replay > 0 ? "replay" : w.finalisedAt ? "missed" : "registered",
        watchedSec,
        pct: duration ? Math.min(100, Math.round((watchedSec / duration) * 100)) : 0,
        stayedToEnd: r.live_is_end === true || r.replay_is_end === true,
        clicks: Number(r.clicks),
        answers: Number(r.answers),
        questions: Number(r.questions),
        bookedAfter: r.booked === true,
        fromWebinarGeek: r.source === "provider",
      };
    })
    .sort((a, b) => interest(b) - interest(a) || a.name.localeCompare(b.name));

  const minutes = rowsOf<{ m: number; n: number }>(
    await db.execute(sql`select (from_sec / 60)::int as m, count(distinct registration_id)::int as n from watch_segments
      where webinar_id = ${w.id}::uuid and mode = 'live' group by 1`),
  );
  const perMinute = Array.from({ length: minutes.length ? Math.min(720, Math.max(...minutes.map((x) => Number(x.m))) + 1) : 0 }, () => 0);
  for (const x of minutes) if (Number(x.m) < perMinute.length) perMinute[Number(x.m)] = Number(x.n);

  const said = await db
    .select({ id: webinarInteractions.id, kind: webinarInteractions.kind, payload: webinarInteractions.payload, personId: persons.id, first: persons.firstName, last: persons.lastName, email: persons.email })
    .from(webinarInteractions)
    .innerJoin(webinarRegistrations, eq(webinarRegistrations.id, webinarInteractions.registrationId))
    .innerJoin(persons, eq(persons.id, webinarRegistrations.personId))
    .where(and(eq(webinarInteractions.webinarId, w.id), inArray(webinarInteractions.kind, ["question", "chat"])))
    .orderBy(asc(webinarInteractions.occurredAt), desc(webinarInteractions.id))
    .limit(500);
  const feedback = new Map<string, string[]>();
  const questions: WebinarResults["questions"] = [];
  for (const s of said) {
    const p = s.payload as { text?: string; evaluation?: string };
    if (!p.text) continue;
    if (s.kind === "question") questions.push({ id: String(s.id), personId: s.personId, name: nameOf(s), text: p.text });
    else if (p.evaluation) feedback.set(p.evaluation, [...(feedback.get(p.evaluation) ?? []), p.text]);
  }

  const polls = (await getPollResults(db, w.id)).map((p) => ({ question: p.question, respondents: sum(p.respondents), options: p.options.map((o) => ({ label: o.label, count: sum(o.counts) })).sort((a, b) => b.count - a.count) }));
  const clicks = (await getCtaResults(db, w.id, { periodDays: RESULT_DAYS })).map((c) => ({ label: c.label, url: c.url, people: sum(c.clicked), booked: c.bookedAfter }));
  return { webinar: w, people, perMinute, polls, clicks, questions, feedback: [...feedback].map(([question, answers]) => ({ question, answers })) };
}

/** How interested someone looks, 0 to 100: mostly how long they watched, then a click, a question, an answer. */
export const interest = (p: Pick<ResultPerson, "pct" | "clicks" | "questions" | "answers">): number =>
  Math.round(p.pct * 0.6 + (p.clicks ? 25 : 0) + (p.questions ? 10 : 0) + (p.answers ? 5 : 0));

/** Worth a call: clearly interested and nothing booked since. */
export const isWarm = (p: ResultPerson): boolean => !p.bookedAfter && interest(p) >= 50;

export function summarise(people: ResultPerson[]) {
  const watched = people.filter((p) => p.watchedSec > 0);
  return {
    registered: people.length,
    live: people.filter((p) => p.state === "live").length,
    replay: people.filter((p) => p.state === "replay").length,
    half: watched.filter((p) => p.pct >= 50).length,
    end: watched.filter((p) => p.stayedToEnd).length,
    clicked: people.filter((p) => p.clicks > 0).length,
    booked: people.filter((p) => p.bookedAfter).length,
    warm: people.filter(isWarm).length,
    avgSec: watched.length ? Math.round(watched.reduce((t, p) => t + p.watchedSec, 0) / watched.length) : 0,
    avgPct: watched.length ? Math.round(watched.reduce((t, p) => t + p.pct, 0) / watched.length) : 0,
  };
}
