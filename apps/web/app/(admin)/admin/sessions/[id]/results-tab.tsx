import Link from "next/link";
import type { Route } from "next";
import { cn } from "@beam/ui";
import { formatDateTime, type Locale, type LocalizedText } from "@beam/core/i18n";
import type { DbOrTx } from "@/lib/ctx";
import { Segmented, StatusPill, Surface, td, th, type Tone } from "@/modules/platform/ui/admin-kit";
import { KpiStrip, Notice, rowClass, rowLink } from "@/modules/platform/ui/admin-list-kit";
import { getWebinarResults, isWarm, summarise, type ResultPerson } from "@/modules/webinar/server/results";
import { isWebinarGeekConnected } from "@/modules/webinar/server/webinargeek";
import { ViewersChart } from "@/modules/webinar/ui/results-chart";
import { SyncResultsButton } from "@/modules/webinar/ui/sync-results-button";

type Tr = (key: string, params?: Record<string, string | number>) => string;
const R = "webinar.results";
const FILTERS = ["all", "warm", "watched", "missed"] as const;
type Filter = (typeof FILTERS)[number];
const STATE_TONE: Record<ResultPerson["state"], Tone> = { live: "ok", replay: "info", missed: "muted", registered: "muted" };
const KNOWN_ERRORS = ["cancelled_in_webinargeek", "different_start"];
const any = (t: LocalizedText, l: Locale) => t[l] || t["nl-BE"] || t.en || t["fr-BE"] || "";
const matches = (f: Filter) => (p: ResultPerson) => (f === "warm" ? isWarm(p) : f === "watched" ? p.watchedSec > 0 : f === "missed" ? p.watchedSec === 0 : true);

/** A thin bar with its figure: the share of `of`. */
function Bar({ label, value, of, sub, tone = "bg-[#b8892f]" }: { label: string; value: number; of: number; sub?: string; tone?: string }) {
  const pct = of ? Math.round((value / of) * 100) : 0;
  return (
    <li className="grid gap-1">
      <span className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
        <span className="min-w-0">{label}</span>
        <span className="shrink-0 font-semibold tabular-nums">
          {value} <span className="font-normal text-muted-foreground">{sub ?? `${pct}%`}</span>
        </span>
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
        <span className={cn("block h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
      </span>
    </li>
  );
}

const Title = ({ children }: { children: React.ReactNode }) => <h2 className="text-[0.875rem] font-semibold">{children}</h2>;

/**
 * The Results tab of a webinar: how many watched and how long, where they left, what they answered,
 * clicked and asked, and every person with their minutes, the most interested first. "Worth a call"
 * are the people who watched a lot (or clicked or asked) and booked nothing since.
 */
export async function WebinarResultsTab({ db, sessionId, locale, tr, filter: wanted, canSync, hasBroadcast }: { db: DbOrTx; sessionId: string; locale: Locale; tr: Tr; filter?: string; canSync: boolean; hasBroadcast: boolean }) {
  const r = await getWebinarResults(db, sessionId);
  const connected = isWebinarGeekConnected();
  const sync = canSync && hasBroadcast && connected ? <SyncResultsButton sessionId={sessionId} labels={{ sync: tr(`${R}.sync`), syncing: tr(`${R}.syncing`), failed: tr(`${R}.sync_failed`) }} /> : null;
  const error = r?.webinar.providerSyncError;
  const status = (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-muted-foreground">
      <span>
        {!hasBroadcast
          ? tr(`${R}.no_broadcast`)
          : !connected
            ? tr(`${R}.not_connected`)
            : r?.webinar.providerSyncedAt
              ? tr(`${R}.synced`, { date: formatDateTime(r.webinar.providerSyncedAt, locale) })
              : tr(`${R}.never_synced`)}
      </span>
      {sync}
    </div>
  );
  const notice = error ? <Notice tone="warn">{KNOWN_ERRORS.includes(error) ? tr(`${R}.error_${error}`) : tr(`${R}.error`, { reason: error })}</Notice> : null;
  if (!r || !r.webinar.liveEndedAt) {
    return (
      <div className="grid gap-4">
        {status}
        {notice}
        <Surface className="py-10 text-center text-[0.875rem] text-muted-foreground">{tr(`${R}.empty`)}</Surface>
      </div>
    );
  }
  const s = summarise(r.people);
  const filter: Filter = FILTERS.find((f) => f === wanted) ?? "all";
  const people = r.people.filter(matches(filter));
  const min = (sec: number) => tr(`${R}.minutes`, { count: Math.round(sec / 60) });
  return (
    <div className="grid gap-4" data-testid="webinar-results">
      {status}
      {notice}
      <KpiStrip
        items={[
          { key: "average", label: tr(`${R}.average`), value: min(s.avgSec), sub: tr(`${R}.of_webinar`, { pct: s.avgPct }) },
          { key: "live", label: tr(`${R}.live`), value: s.live },
          { key: "replay", label: tr(`${R}.replay`), value: s.replay },
          { key: "questions", label: tr(`${R}.questions`), value: r.questions.length },
          { key: "warm", label: tr(`${R}.filter_warm`), value: s.warm, href: `/admin/sessions/${sessionId}?tab=results&show=warm#people` as Route, ...(s.warm ? { tone: "warn" as Tone } : {}) },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Surface className="grid content-start gap-3">
          <Title>{tr(`${R}.chart`)}</Title>
          {r.perMinute.length > 1 ? (
            <ViewersChart perMinute={r.perMinute} labels={{ title: tr(`${R}.chart`), viewers: tr(`${R}.viewers`), minute: tr(`${R}.minute`) }} />
          ) : (
            <p className="text-[0.8125rem] text-muted-foreground">{tr(`${R}.chart_empty`)}</p>
          )}
        </Surface>
        <Surface className="grid content-start gap-3">
          <Title>{tr(`${R}.funnel`)}</Title>
          <ul className="grid gap-3">
            {(
              [
                ["registered", s.registered],
                ["watched", s.live + s.replay],
                ["half", s.half],
                ["end", s.end],
                ["clicked", s.clicked],
                ["booked", s.booked],
              ] as const
            ).map(([key, value]) => (
              <Bar key={key} label={tr(`${R}.step_${key}`)} value={value} of={s.registered} {...(key === "registered" ? { sub: "" } : {})} />
            ))}
          </ul>
        </Surface>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {r.polls.map((p, i) => (
          <Surface key={i} className="grid content-start gap-3">
            <div>
              <Title>{any(p.question, locale)}</Title>
              <p className="text-[0.75rem] text-muted-foreground">{tr(`${R}.answered`, { count: p.respondents })}</p>
            </div>
            <ul className="grid gap-2.5">
              {p.options.map((o, j) => (
                <Bar key={j} label={any(o.label, locale)} value={o.count} of={p.respondents} />
              ))}
            </ul>
          </Surface>
        ))}
        {r.clicks.length ? (
          <Surface className="grid content-start gap-3">
            <Title>{tr(`${R}.clicks`)}</Title>
            <ul className="grid gap-2.5">
              {r.clicks.map((c, i) => (
                <Bar key={i} label={any(c.label, locale)} value={c.people} of={s.live + s.replay} sub={tr(`${R}.clicked_booked`, { count: c.booked })} />
              ))}
            </ul>
          </Surface>
        ) : null}
        {r.questions.length ? (
          <Surface className="grid content-start gap-3">
            <Title>{tr(`${R}.questions`)}</Title>
            <ul className="grid gap-2.5 text-[0.8125rem]">
              {r.questions.map((q) => (
                <li key={q.id}>
                  <p>{q.text}</p>
                  <Link href={`/admin/persons/${q.personId}` as Route} className="text-[0.75rem] text-muted-foreground hover:underline">
                    {q.name}
                  </Link>
                </li>
              ))}
            </ul>
          </Surface>
        ) : null}
        {r.feedback.map((f) => (
          <Surface key={f.question} className="grid content-start gap-3">
            <Title>{f.question}</Title>
            <ul className="grid gap-1.5 text-[0.8125rem]">
              {f.answers.map((a, i) => (
                <li key={i} className="border-l-2 border-border pl-2.5">
                  {a}
                </li>
              ))}
            </ul>
          </Surface>
        ))}
      </div>

      <div id="people" className="grid scroll-mt-20 gap-3">
        <Segmented
          label={tr(`${R}.people`)}
          items={FILTERS.map((f) => ({ key: f, label: tr(`${R}.filter_${f}`), href: `/admin/sessions/${sessionId}?tab=results${f === "all" ? "" : `&show=${f}`}#people` as Route, active: f === filter, count: r.people.filter(matches(f)).length }))}
        />
        <Surface flush>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-[0.8125rem]">
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={th}>{tr(`${R}.col_person`)}</th>
                  <th scope="col" className={cn(th, "w-32")}>{tr(`${R}.col_state`)}</th>
                  <th scope="col" className={cn(th, "w-52")}>{tr(`${R}.col_watched`)}</th>
                  <th scope="col" className={cn(th, "w-64")}>{tr(`${R}.col_did`)}</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.personId} className={rowClass}>
                    <td className={td}>
                      <Link href={`/admin/persons/${p.personId}` as Route} className={cn("font-semibold", rowLink)}>
                        {p.name}
                      </Link>
                      {p.email && p.email !== p.name ? <span className="block text-[0.75rem] text-muted-foreground">{p.email}</span> : null}
                    </td>
                    <td className={td}>
                      <StatusPill tone={STATE_TONE[p.state]}>{tr(`${R}.state_${p.state}`)}</StatusPill>
                    </td>
                    <td className={td}>
                      {p.watchedSec ? (
                        <span className="flex items-center gap-2.5">
                          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                            <span className="block h-full rounded-full bg-[#b8892f]" style={{ width: `${p.pct}%` }} />
                          </span>
                          <span className="whitespace-nowrap tabular-nums">
                            <span className="font-semibold">{min(p.watchedSec)}</span> <span className="text-muted-foreground">{p.pct}%</span>
                          </span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">–</span>
                      )}
                    </td>
                    <td className={cn(td, "text-muted-foreground")}>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {isWarm(p) ? <StatusPill tone="warn">{tr(`${R}.filter_warm`)}</StatusPill> : null}
                        {p.bookedAfter ? <StatusPill tone="ok">{tr(`${R}.did_booked`)}</StatusPill> : null}
                        <span>
                          {[p.clicks ? tr(`${R}.did_clicked`) : "", p.questions ? tr(`${R}.did_asked`) : "", p.answers ? tr(`${R}.did_answered`) : "", p.fromWebinarGeek ? tr(`${R}.did_provider`) : ""].filter(Boolean).join(" · ") || "–"}
                        </span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {people.length === 0 ? <p className="px-5 py-6 text-center text-[0.8125rem] text-muted-foreground">{tr(`${R}.people_empty`)}</p> : null}
        </Surface>
      </div>
    </div>
  );
}
