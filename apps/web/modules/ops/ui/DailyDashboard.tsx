/**
 * The day view of `/admin/dashboard` (owner requirements 6) in the back-office design
 * (`docs/design/back-office.md`): a main column with a line of suggestions, four stat cards for
 * the chosen day (against the same weekday last week where the data allows), the capacity chart
 * (one column per session, booked over hatched free places, the day or the week), the revenue
 * of the day, week and month and the sessions to fill, then the page's own blocks (`children`);
 * and a right rail with the day's sessions, who is coming with their follow-up, then the page's
 * rail blocks (`rail`). Each part shows only when the viewer may see it (`dailyAccess`): Front
 * Desk sees no revenue and no campaign button, client names need `persons.read`.
 */
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChartCard, HatchedBar, IconBadge, SegmentedTabs, StackedBar, StatCard, StatusPill, cn, type StatDelta, type StatusTone } from "@beam/ui";
import { comparePeriods } from "@beam/core/ops";
import { formatDate, formatMoney, formatTime, type Locale } from "@beam/core/i18n";
import {
  clientOpportunities,
  getDailyCapacity,
  getRevenuePeriods,
  getWeekOccupancy,
  listDayClients,
  listSessionsToFill,
  shiftDay,
  type CapacitySlot,
  type DailyAccess,
  type DailyCapacity,
  type DayClient,
  type Opportunity,
  type RevenuePeriod,
  type SessionKind,
  type WeekOccupancy,
} from "../dashboard/daily";
import { FILL_REASONS } from "../dashboard/fill-session";
import type { OpsReadCtx } from "../reports/registry";
import { brusselsDate } from "../reports/revenue";
import { FillSessionButton, type FillSessionLabels } from "./FillSessionButton";

type Tr = (key: string, params?: Record<string, string | number>) => string;
const K = "ops.dashboard.daily";
/** Sessions listed in "sessions to fill" before the "more" link. */
const FILL_SHOWN = 5;
/** Clients listed in the rail before "show more". */
const CLIENTS_SHOWN = 8;
export type ClientFilter = "all" | "members" | "new" | "action";
export const CLIENT_FILTERS: readonly ClientFilter[] = ["all", "members", "new", "action"];
/** The capacity chart shows the week (default) or the chosen day (`?chart=day`). */
export type CapacityView = "week" | "day";

/** The dashboard's query: every link keeps the other choices. */
export type DashboardQuery = { day: string; today: string; who: ClientFilter; chart: CapacityView; view?: "today" | "week" };

export function dashboardHref(q: DashboardQuery, patch: Partial<DashboardQuery> = {}, hash?: string) {
  const m = { ...q, ...patch };
  const query: Record<string, string> = {};
  if (m.day !== m.today) query.day = m.day;
  if (m.who !== "all") query.who = m.who;
  if (m.chart !== "week") query.chart = m.chart;
  if (m.view === "week") query.view = "week";
  return { pathname: "/admin/dashboard" as Route, query, ...(hash ? { hash } : {}) };
}

function kindLabel(tr: Tr, kind: string) {
  return tr(`ops.dashboard.overview.kind_${kind}`);
}

/** The short label shown on a pill; the full advice is its tooltip. */
function opportunityShort(o: Opportunity, tr: Tr, locale: Locale): string {
  const kind = o.kind ? tr(`${K}.credit_${o.kind}`) : "";
  const date = o.date ? formatDate(o.date, locale) : "";
  const key = o.key === "package_low" && !o.units ? "package_used_up" : o.key;
  const text = tr(`${K}.opp_short.${key}`, { kind, units: o.units ?? 0, date });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function opportunityText(o: Opportunity, tr: Tr, locale: Locale): string {
  const kind = o.kind ? tr(`${K}.credit_${o.kind}`) : "";
  const date = o.date ? formatDate(o.date, locale) : "";
  if (o.key === "package_low") return tr(o.units ? `${K}.opp.package_low` : `${K}.opp.package_used_up`, { kind, units: o.units ?? 0 });
  return tr(`${K}.opp.${o.key}`, { kind, units: o.units ?? 0, date });
}

function membershipText(m: NonNullable<DayClient["membership"]>, tr: Tr, locale: Locale): string {
  const date = formatDate(m.endsAt, locale);
  if (m.status === "past_due") return tr(`${K}.member_past_due`);
  return tr(m.renews ? `${K}.member_renews` : `${K}.member_ends`, { date });
}

const pctOf = (s: { booked: number; held: number; capacity: number }) => (s.capacity ? Math.min(100, Math.round(((s.booked + s.held) / s.capacity) * 100)) : 0);
const shortDay = (d: Date, locale: Locale) => new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", weekday: "short", day: "numeric", month: "short" }).format(d);

/** Free, almost full (75% or more), full, or over. */
type SlotState = "free" | "almost" | "full" | "past";
function slotState(s: { booked: number; held: number; capacity: number; available: number; endsAt: Date }, now: Date): SlotState {
  if (s.endsAt.getTime() < now.getTime()) return "past";
  if (s.available <= 0) return "full";
  return pctOf(s) >= 75 ? "almost" : "free";
}
/** The colour of a session's booked part: gold, orange when almost full, navy when full, grey when over. */
const STATE_TONE: Record<SlotState, StatusTone> = { free: "gold", almost: "warn", full: "full", past: "muted" };
const PILL_TONE: Record<SlotState | "running", StatusTone> = { free: "ok", almost: "warn", full: "full", past: "muted", running: "info" };
const KIND_LOOK: Record<SessionKind, { icon: string; tone: StatusTone }> = { day: { icon: "sun", tone: "gold" }, night: { icon: "moon", tone: "info" }, event: { icon: "ticket", tone: "member" } };

/** A tiny calendar leaf (weekday on a gold band, day number below) so dates stand out. */
function DateTile({ at, locale }: { at: Date; locale: Locale }) {
  const wd = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", weekday: "short" }).format(at).replace(".", "");
  const dd = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", day: "numeric" }).format(at);
  return (
    <span aria-hidden="true" className="inline-grid w-9 shrink-0 overflow-hidden rounded-lg border border-border bg-card text-center leading-none">
      <span className="bg-[var(--bo-gold)] py-[3px] text-[0.5625rem] font-semibold tracking-wide text-white uppercase">{wd}</span>
      <span className="py-1 text-[0.8125rem] font-semibold tabular-nums">{dd}</span>
    </span>
  );
}

function fillLabels(tr: Tr, errors: Record<string, string>): FillSessionLabels {
  return {
    button: tr(`${K}.fill_button`),
    openSession: tr(`${K}.fill_open_session`),
    addBooking: tr(`${K}.fill_add_booking`),
    mail: tr(`${K}.fill_mail`),
    counting: tr(`${K}.fill_counting`),
    total: tr(`${K}.fill_total`),
    reasons: Object.fromEntries(FILL_REASONS.map((r) => [r, tr(`${K}.fill_reason_${r}`)])) as FillSessionLabels["reasons"],
    consentNote: tr(`${K}.fill_consent_note`),
    none: tr(`${K}.fill_none`),
    create: tr(`${K}.fill_create`),
    cancel: tr(`${K}.fill_cancel`),
    error: tr("platform.errors.internal", { requestId: "-" }),
    errors: { ...errors, validation: tr(`${K}.fill_not_possible`) },
  };
}

const railTitle = "text-[0.9375rem] leading-6 font-semibold tracking-[-0.01em]";
const moreLink = "text-[0.75rem] font-medium text-muted-foreground hover:text-foreground";

// ---------------------------------------------------------------------------------------------
// Suggestions: one calm line of chips, each with its action
// ---------------------------------------------------------------------------------------------

type Suggestion = { key: string; text: ReactNode; action: ReactNode };

function buildSuggestions(input: { toFill: CapacitySlot[]; clients: DayClient[] | null; access: DailyAccess; tr: Tr; locale: Locale; now: Date; errors: Record<string, string>; q: DashboardQuery }): Suggestion[] {
  const { toFill, clients, access, tr, locale, now, errors, q } = input;
  const out: Suggestion[] = [];
  const emptiest = [...toFill].sort((a, b) => pctOf(a) - pctOf(b) || a.startsAt.getTime() - b.startsAt.getTime()).slice(0, 2);
  for (const s of emptiest) {
    out.push({
      key: `fill:${s.sessionId}`,
      text: (
        <span className="inline-flex items-center gap-2" title={tr(`${K}.free_of`, { count: s.available, capacity: s.capacity })}>
          <span className="sr-only">{shortDay(s.startsAt, locale)}</span>
          <DateTile at={s.startsAt} locale={locale} />
          <span className="font-semibold text-foreground tabular-nums">{formatTime(s.startsAt, locale)}</span>
          <span>{tr(`${K}.free_short`, { count: s.available })}</span>
        </span>
      ),
      action: <FillSessionButton sessionId={s.sessionId} labels={fillLabels(tr, errors)} canMail={access.fill} />,
    });
  }
  if (clients) {
    const opps = clients.map((c) => clientOpportunities(c, now));
    const count = (key: Opportunity["key"]) => opps.filter((list) => list.some((o) => o.key === key)).length;
    const groups: [Opportunity["key"], string][] = [
      ["package_low", "package"],
      ["membership_renewal", "renewal"],
      ["first_visit", "first"],
      ["free_session_unused", "free"],
    ];
    for (const [key, name] of groups) {
      const n = count(key);
      if (!n) continue;
      out.push({
        key,
        text: <span className="font-medium text-foreground">{tr(`${K}.sugg_${name}_text`, { count: n })}</span>,
        action: (
          <Link href={dashboardHref(q, { who: "action" }, "daily-clients-title")} className="font-semibold whitespace-nowrap text-[var(--status-gold)] hover:underline">
            {tr(`${K}.see`)} →
          </Link>
        ),
      });
    }
  }
  return out;
}

function SuggestionsLine({ items, tr }: { items: Suggestion[]; tr: Tr }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="daily-suggestions" className="flex flex-wrap items-center gap-2 rounded-xl border border-[#ecdcb9] bg-[linear-gradient(90deg,#fbf6ec,#ffffff_70%)] p-1.5 pl-3" data-testid="daily-suggestions">
      <h2 id="daily-suggestions" className="flex shrink-0 items-center gap-2 pr-1 text-[0.8125rem] font-semibold">
        <IconBadge icon="sparkles" tone="gold" variant="solid" size="sm" />
        {tr(`${K}.suggestions_count`, { count: items.length })}
      </h2>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((s) => (
          <li key={s.key} className="flex shrink-0 items-center gap-2.5 rounded-lg border border-border bg-card py-1 pr-1.5 pl-1.5 text-[0.8125rem] text-muted-foreground shadow-[var(--bo-shadow)]" data-suggestion={s.key}>
            {s.text}
            {s.action}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Stat cards
// ---------------------------------------------------------------------------------------------

type Kpi = { key: string; label: string; value: string; unit?: string; icon: string; tone: StatusTone; info: string; delta?: StatDelta; hint?: string };

function delta(change: number, formatted: string, changePct: number | null, label: string, locale: Locale): StatDelta {
  const sign = change > 0 ? "+" : change < 0 ? "−" : "±";
  const pct = changePct === null || change === 0 ? "" : ` (${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.abs(changePct))}%)`;
  return { direction: change > 0 ? "up" : change < 0 ? "down" : "flat", value: `${sign}${formatted}${pct}`, label };
}

// ---------------------------------------------------------------------------------------------
// Capacity chart: one column per session, booked part over hatched free places
// ---------------------------------------------------------------------------------------------

type ChartSlot = CapacitySlot & { day: string };

const AXIS = [100, 75, 50, 25, 0];

function CapacityChart({ view, week, capacity, day, now, tr, locale, q }: { view: CapacityView; week: WeekOccupancy; capacity: DailyCapacity; day: string; now: Date; tr: Tr; locale: Locale; q: DashboardQuery }) {
  const slots: ChartSlot[] = view === "week" ? week.slots : capacity.slots.map((s) => ({ ...s, day }));
  const days = view === "week" ? week.days : [day];
  const states = slots.map((s) => slotState(s, now));
  const totals = slots.reduce((a, s) => ({ taken: a.taken + s.booked + s.held, capacity: a.capacity + s.capacity }), { taken: 0, capacity: 0 });
  const avg = totals.capacity ? Math.round((totals.taken / totals.capacity) * 100) : 0;
  const n = (st: SlotState) => states.filter((x) => x === st).length;
  const future = slots.filter((s) => s.endsAt.getTime() > now.getTime() && s.kind !== "event");
  const busiest = [...future].sort((a, b) => pctOf(b) - pctOf(a))[0];
  const quietest = [...future].filter((s) => s.available > 0).sort((a, b) => pctOf(a) - pctOf(b))[0];
  const waiting = future.filter((s) => s.waiting > 0).sort((a, b) => b.waiting - a.waiting);
  const when = (s: CapacitySlot) => `${shortDay(s.startsAt, locale)} ${formatTime(s.startsAt, locale)}`;
  const head = (d: string) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "short" }).format(new Date(`${d}T12:00:00Z`)).replace(".", "");
  const narrow = view === "week";

  const subtitle =
    view === "week" ? (
      <span className="inline-flex items-center gap-1">
        <Link href={dashboardHref(q, { day: shiftDay(day, -7) })} aria-label={tr(`${K}.week_prev`)} className="grid size-5 place-items-center rounded hover:bg-muted hover:text-foreground">
          ‹
        </Link>
        {formatDate(week.days[0]!, locale)} – {formatDate(week.days[6]!, locale)}
        <Link href={dashboardHref(q, { day: shiftDay(day, 7) })} aria-label={tr(`${K}.week_next`)} className="grid size-5 place-items-center rounded hover:bg-muted hover:text-foreground">
          ›
        </Link>
      </span>
    ) : (
      <span className="first-letter:uppercase">{formatDate(day, locale, "full")}</span>
    );

  const legend: [string, ReactNode][] = [
    ["booked", <span key="s" className="size-2 rounded-full bg-[var(--status-gold-solid)]" />],
    ["almost", <span key="s" className="size-2 rounded-full bg-[var(--status-warn-solid)]" />],
    ["full", <span key="s" className="size-2 rounded-full bg-[var(--status-full)]" />],
    ["free", <span key="s" className="texture-hatch size-2.5 rounded-[3px] ring-1 ring-border" />],
  ];

  return (
    <ChartCard
      title={tr(view === "week" ? `${K}.week_title` : `${K}.capacity_title`)}
      subtitle={subtitle}
      data-testid="daily-week"
      actions={
        <SegmentedTabs
          label={tr(`${K}.chart_view`)}
          linkAs={Link}
          items={(["day", "week"] as const).map((v) => ({ key: v, label: tr(`${K}.chart_${v}`), href: dashboardHref(q, { chart: v }), active: v === view }))}
        />
      }
      footer={
        slots.length ? (
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
            <div>
              <dt>{tr(`${K}.busiest_short`)}</dt>
              <dd className="font-semibold text-foreground">{busiest ? `${when(busiest)} · ${pctOf(busiest)}%` : "–"}</dd>
            </div>
            <div>
              <dt>{tr(`${K}.quietest_short`)}</dt>
              <dd className="font-semibold text-foreground">{quietest ? `${when(quietest)} · ${tr(`${K}.free_of`, { count: quietest.available, capacity: quietest.capacity })}` : "–"}</dd>
            </div>
            <div>
              <dt>{tr(`${K}.waitlist_short`)}</dt>
              <dd className="font-semibold text-foreground">{waiting.length ? `${tr(`${K}.waiting`, { count: waiting.reduce((x, s) => x + s.waiting, 0) })} · ${when(waiting[0]!)}` : tr(`${K}.waitlist_none`)}</dd>
            </div>
          </dl>
        ) : undefined
      }
    >
      {slots.length === 0 ? (
        <p className="grid h-40 place-items-center rounded-lg border border-dashed border-border text-[0.8125rem] text-muted-foreground">{tr(`${K}.no_sessions`)}</p>
      ) : (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <p className="flex items-baseline gap-2">
              <span className="text-[1.75rem] leading-none font-medium tracking-[-0.03em] tabular-nums">{avg}%</span>
              <span className="text-[0.8125rem] text-muted-foreground">{tr(`${K}.chart_avg_label`)}</span>
            </p>
            <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-[0.75rem] text-muted-foreground" aria-hidden="true">
              {legend.map(([key, swatch]) => (
                <li key={key} className="flex items-center gap-1.5">
                  {swatch}
                  {tr(`${K}.legend_${key}`)}
                </li>
              ))}
            </ul>
          </div>
          <p className="sr-only">{tr(`${K}.chart_summary`, { avg, full: n("full"), almost: n("almost"), free: n("free"), past: n("past") })}</p>
          <div className={cn("overflow-x-auto pb-1", narrow ? "pt-2" : "pt-8")}>
            <div className={cn("relative ml-9", narrow ? "min-w-[34rem]" : "min-w-0")}>
              {/* Axis and grid lines (an axis label gives way to the average's pill) */}
              <div aria-hidden="true" className="absolute inset-x-0 top-0 h-52">
                {AXIS.map((a) => (
                  <div key={a} className={cn("absolute inset-x-0 border-t", a === 0 ? "border-border" : "border-dashed border-border/80")} style={{ bottom: `${a}%` }}>
                    {Math.abs(a - avg) >= 8 ? <span className="absolute -left-9 w-7 -translate-y-1/2 text-right text-[0.6875rem] text-muted-foreground tabular-nums">{a}%</span> : null}
                  </div>
                ))}
              </div>
              {/* Columns, grouped per day in the week view */}
              <div className={cn("relative flex h-52", narrow ? "gap-3" : "justify-around gap-4 px-2")}>
                {days.map((d) => {
                  const list = slots.map((s, i) => ({ s, st: states[i]! })).filter((x) => x.s.day === d);
                  return (
                    <div key={d} className={cn("flex h-full min-w-0 items-stretch", narrow ? "flex-1 justify-center gap-1 rounded-md" : "contents", narrow && d === day && "bg-[var(--status-gold-soft)]/50")}>
                      {list.length === 0 && narrow ? <span className="m-auto text-[0.6875rem] text-muted-foreground/70">–</span> : null}
                      {list.map(({ s, st }) => {
                        const pct = pctOf(s);
                        const label = tr(`${K}.week_cell`, { when: `${shortDay(s.startsAt, locale)} ${formatTime(s.startsAt, locale)} ${kindLabel(tr, s.kind).toLowerCase()}`, booked: s.booked + s.held, capacity: s.capacity });
                        return (
                          <Link
                            key={s.sessionId}
                            href={`/admin/sessions/${s.sessionId}` as Route}
                            title={label}
                            aria-label={label}
                            data-testid="daily-week-cell"
                            data-pct={pct}
                            data-state={st}
                            className={cn("group relative block h-full min-w-0 rounded-t-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", narrow ? "w-full max-w-6 flex-1" : "w-full max-w-28 flex-1", st === "past" && "opacity-55")}
                          >
                            <HatchedBar value={s.booked + s.held} max={s.capacity} tone={STATE_TONE[st]} orientation="vertical" className="transition-[filter] group-hover:brightness-95" />
                            {!narrow ? (
                              <span className="absolute left-1/2 -translate-x-1/2 rounded-md border border-border bg-card px-1.5 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap shadow-[var(--bo-shadow)] tabular-nums" style={{ bottom: `calc(${Math.max(pct, 3)}% + 6px)` }} aria-hidden="true">
                                {pct}% <span className="font-normal text-muted-foreground">{s.booked + s.held}/{s.capacity}</span>
                              </span>
                            ) : null}
                            {s.waiting ? (
                              <span aria-hidden="true" className="absolute top-1 left-1/2 -translate-x-1/2 rounded-full bg-[var(--status-info-solid)] px-1 text-[0.5625rem] leading-3.5 font-semibold text-white">
                                +{s.waiting}
                              </span>
                            ) : null}
                          </Link>
                        );
                      })}
                    </div>
                  );
                })}
                {/* The average occupancy as a reference line */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-[var(--bo-navy)]/70" style={{ bottom: `${avg}%` }}>
                  <span className="absolute -left-9 -translate-y-1/2 rounded-md bg-[var(--bo-navy)] px-1.5 py-0.5 text-[0.625rem] leading-none font-semibold text-white tabular-nums">{avg}%</span>
                </div>
              </div>
              {/* Labels under the columns */}
              <div aria-hidden="true" className={cn("mt-2 flex", narrow ? "gap-3" : "justify-around gap-4 px-2")}>
                {days.map((d) => {
                  if (narrow) {
                    const selected = d === day;
                    return (
                      <Link key={d} href={dashboardHref(q, { day: d })} tabIndex={-1} className="flex flex-1 justify-center">
                        <span className={cn("rounded-md px-1.5 py-0.5 text-[0.75rem] whitespace-nowrap", selected ? "bg-[var(--bo-navy)] font-semibold text-white" : "text-muted-foreground hover:text-foreground")}>
                          {head(d)} <b className={cn("font-semibold", selected ? "text-white" : "text-foreground")}>{Number(d.slice(8, 10))}</b>
                        </span>
                      </Link>
                    );
                  }
                  return slots.map((s) => (
                    <span key={s.sessionId} className="grid w-full max-w-28 flex-1 justify-items-center leading-tight">
                      <span className="text-[0.8125rem] font-semibold tabular-nums">{formatTime(s.startsAt, locale)}</span>
                      <span className="text-[0.6875rem] text-muted-foreground">{kindLabel(tr, s.kind)}</span>
                    </span>
                  ));
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </ChartCard>
  );
}

// ---------------------------------------------------------------------------------------------
// Right rail: the day's sessions
// ---------------------------------------------------------------------------------------------

function DaySessions({ capacity, day, today, tr, locale, now }: { capacity: DailyCapacity; day: string; today: string; tr: Tr; locale: Locale; now: Date }) {
  const { slots, total } = capacity;
  return (
    <section className="grid content-start gap-3" data-testid="daily-capacity" aria-labelledby="daily-sessions-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="daily-sessions-title" className={railTitle}>
          {day === today ? tr(`${K}.today_title`) : tr(`${K}.day_sessions_title`, { date: shortDay(new Date(`${day}T12:00:00Z`), locale) })}
        </h2>
        <Link href="/admin/bookings/checkin" className={moreLink}>
          {tr(`${K}.reception`)} →
        </Link>
      </div>
      {slots.length ? (
        <p className="text-[0.75rem] text-muted-foreground" data-testid="daily-capacity-total" data-capacity={total.capacity} data-booked={total.booked} data-available={total.available}>
          <b className="font-semibold text-foreground">{tr(`${K}.places_left`, { count: total.available })}</b> · {tr("ops.dashboard.overview.booked_of", { booked: total.booked, capacity: total.capacity })}
        </p>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[0.8125rem] text-muted-foreground">{tr(`${K}.no_sessions`)}</p>
      )}
      <ol className="-mx-2 grid gap-0.5">
        {slots.map((s) => {
          const running = s.startsAt.getTime() <= now.getTime() && s.endsAt.getTime() > now.getTime();
          const state = slotState(s, now);
          const pillText = running ? tr(`${K}.now_running`) : state === "past" ? tr(`${K}.status_past`) : state === "full" ? tr(`${K}.full`) : tr(`${K}.places_left`, { count: s.available });
          const look = KIND_LOOK[s.kind];
          return (
            <li key={s.sessionId}>
              <Link
                href={`/admin/sessions/${s.sessionId}` as Route}
                className={cn("flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-[var(--bo-row-hover)]", running && "bg-[var(--status-gold-soft)]/40 ring-1 ring-[var(--bo-gold)]/50", state === "past" && !running && "opacity-60")}
                data-testid="daily-slot"
              >
                <IconBadge icon={look.icon} tone={look.tone} />
                <span className="grid min-w-0 flex-1 leading-tight">
                  <span className="truncate text-[0.8125rem] font-semibold">{s.title || kindLabel(tr, s.kind)}</span>
                  <span className="mt-0.5 text-[0.75rem] text-muted-foreground tabular-nums">
                    {formatTime(s.startsAt, locale)}–{formatTime(s.endsAt, locale)} · {s.booked + s.held}/{s.capacity}
                    {s.waiting ? ` · ${tr(`${K}.waiting`, { count: s.waiting })}` : ""}
                  </span>
                </span>
                <StatusPill tone={PILL_TONE[running ? "running" : state]}>{pillText}</StatusPill>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Right rail: who is coming, with the follow-up per client
// ---------------------------------------------------------------------------------------------

const AVATAR_TONES = ["bg-[#fde7d3] text-[#9a3412]", "bg-[#e0e7ff] text-[#3730a3]", "bg-[#dcfce7] text-[#166534]", "bg-[#f7eedc] text-[#8a5a14]", "bg-[#fce7f3] text-[#9d174d]"];
const initials = (name: string | null) =>
  (name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
const avatarTone = (id: string) => AVATAR_TONES[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_TONES.length]!;

function matchesFilter(c: DayClient, filter: ClientFilter, now: Date): boolean {
  if (filter === "members") return c.membership !== null;
  if (filter === "new") return c.isFirstVisit;
  if (filter === "action") return clientOpportunities(c, now).length > 0;
  return true;
}

function ClientRow({ c, tr, locale, now }: { c: DayClient; tr: Tr; locale: Locale; now: Date }) {
  const href = `/admin/persons/${c.personId}` as Route;
  const opps = clientOpportunities(c, now);
  const credits = c.packages.filter((p) => p.total > 0);
  const sessions = c.sessions.map((s) => `${formatTime(s.startsAt, locale)} ${kindLabel(tr, s.kind).toLowerCase()}`).join(", ");
  const creditText = credits.length ? credits.map((p) => tr(`${K}.credits_left`, { remaining: p.remaining, total: p.total, kind: tr(`${K}.credit_${p.kind}`) })).join(" · ") : tr(`${K}.single_session`);
  return (
    <li className="flex gap-3 border-b border-border py-3 last:border-b-0" data-testid="daily-client" data-person-id={c.personId}>
      <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold", avatarTone(c.personId))}>
        {initials(c.name)}
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link href={href} className="truncate text-[0.8125rem] font-semibold hover:underline">
            {c.name ?? "-"}
          </Link>
          {c.isFirstVisit ? <StatusPill tone="info">{tr(`${K}.new_badge`)}</StatusPill> : null}
        </div>
        <p className="text-[0.75rem] leading-snug text-muted-foreground tabular-nums">
          {sessions} · <span className={cn(credits.some((p) => p.remaining === 0) && "font-semibold text-[var(--status-bad)]")}>{creditText}</span>
        </p>
        {c.membership || opps.length ? (
          <ul className="flex flex-wrap gap-1 pt-0.5" data-testid="daily-opportunities">
            {c.membership ? (
              <li>
                <StatusPill tone={c.membership.status === "past_due" || !c.membership.renews ? "warn" : "member"}>{membershipText(c.membership, tr, locale)}</StatusPill>
              </li>
            ) : null}
            {opps
              .filter((o) => o.key !== "membership_renewal" || !c.membership)
              .map((o) => (
                <li key={`${o.key}:${o.kind ?? ""}`} data-opportunity={o.key}>
                  <Link href={href} title={opportunityText(o, tr, locale)} className="rounded-full focus-visible:outline-2 focus-visible:outline-ring">
                    <StatusPill tone={o.key === "first_visit" ? "info" : o.key === "free_session_unused" ? "member" : "warn"} className="hover:brightness-[0.97]">
                      {opportunityShort(o, tr, locale)}
                      <span className="sr-only">: {opportunityText(o, tr, locale)}</span>
                    </StatusPill>
                  </Link>
                </li>
              ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

function ClientsList({ clients, q, tr, locale, now }: { clients: DayClient[]; q: DashboardQuery; tr: Tr; locale: Locale; now: Date }) {
  const filter = q.who;
  const count = (f: ClientFilter) => clients.filter((c) => matchesFilter(c, f, now)).length;
  const shown = clients.filter((c) => matchesFilter(c, filter, now));
  const first = shown.slice(0, CLIENTS_SHOWN);
  const rest = shown.slice(CLIENTS_SHOWN);
  return (
    <section className="grid min-w-0 content-start gap-3" data-testid="daily-clients" aria-labelledby="daily-clients-title">
      <h2 id="daily-clients-title" className={cn(railTitle, "scroll-mt-4")}>
        {tr(`${K}.clients_title`)} <span className="font-normal text-muted-foreground tabular-nums">{clients.length}</span>
      </h2>
      <SegmentedTabs
        label={tr(`${K}.clients_title`)}
        linkAs={Link}
        className="w-full"
        items={CLIENT_FILTERS.map((f) => ({ key: f, label: tr(`${K}.who_${f}`), count: count(f), href: dashboardHref(q, { who: f }, "daily-clients-title"), active: f === filter }))}
      />
      {clients.length === 0 || shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[0.8125rem] text-muted-foreground">{clients.length === 0 ? tr(`${K}.clients_empty`) : tr(`${K}.who_empty`)}</p>
      ) : (
        <ul className="grid">
          {first.map((c) => (
            <ClientRow key={c.personId} c={c} tr={tr} locale={locale} now={now} />
          ))}
          {rest.length ? (
            <li>
              <details className="group">
                <summary className={cn(moreLink, "cursor-pointer list-none pt-2 group-open:hidden [&::-webkit-details-marker]:hidden")}>{tr(`${K}.clients_more`, { count: rest.length })} ↓</summary>
                <ul className="grid">
                  {rest.map((c) => (
                    <ClientRow key={c.personId} c={c} tr={tr} locale={locale} now={now} />
                  ))}
                </ul>
              </details>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Revenue and sessions to fill
// ---------------------------------------------------------------------------------------------

const REVENUE_COLORS: Record<string, string> = { sessions: "var(--chart-1)", packages: "var(--chart-2)", memberships: "var(--chart-3)", events: "var(--chart-5)", other: "var(--chart-6)" };

function RevenueCard({ periods, day, tr, locale }: { periods: RevenuePeriod[]; day: string; tr: Tr; locale: Locale }) {
  const money = (c: number) => formatMoney(c, locale, { hideZeroDecimals: true });
  const dayNet = periods.find((p) => p.key === "day")?.net.current ?? 0;
  const groups = periods[0]?.groups.map((g) => g.key) ?? [];
  const tone = (c: number) => (c > 0 ? "text-[var(--status-ok)]" : c < 0 ? "text-[var(--status-bad)]" : "text-muted-foreground");
  const sign = (c: number) => (c > 0 ? "+" : c < 0 ? "−" : "±");
  return (
    <ChartCard
      title={tr(`${K}.revenue_periods_title`)}
      subtitle={tr(`${K}.revenue_compare_note`)}
      data-testid="daily-revenue"
      data-value={dayNet}
      actions={
        <Link href={{ pathname: "/admin/reports/revenue", query: { period: "day", at: day } }} className={moreLink}>
          {tr("ops.dashboard.overview.more_figures")} →
        </Link>
      }
    >
      <ul className="grid gap-4" aria-hidden="true">
        {periods.map((p) => (
          <li key={p.key} className="grid gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-[0.75rem] font-medium text-muted-foreground">{tr(`${K}.period_${p.key}`)}</span>
              <span className="flex items-baseline gap-2">
                <span className={cn("font-medium tracking-[-0.02em] tabular-nums", p.key === "day" ? "text-[1.375rem]" : "text-[1rem]")}>{money(p.net.current)}</span>
                <span className={cn("text-[0.6875rem] font-semibold tabular-nums", tone(p.net.change))}>
                  {sign(p.net.change)}
                  {money(Math.abs(p.net.change))}
                </span>
              </span>
            </div>
            <StackedBar legend={false} segments={p.groups.map((g) => ({ key: g.key, label: tr(`${K}.revenue_${g.key}`), value: g.sales.current, color: REVENUE_COLORS[g.key] ?? "var(--chart-6)" }))} />
          </li>
        ))}
      </ul>
      <ul aria-hidden="true" className="mt-4 flex flex-wrap gap-x-3.5 gap-y-1 border-t border-border pt-3 text-[0.75rem] text-muted-foreground">
        {groups.map((g) => (
          <li key={g} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: REVENUE_COLORS[g] }} />
            {tr(`${K}.revenue_${g}`)}
          </li>
        ))}
      </ul>
      {/* The figures behind the bars, for screen readers. */}
      <table className="sr-only">
        <caption>{tr(`${K}.revenue_periods_title`)}</caption>
        <thead>
          <tr>
            <td />
            {periods.map((p) => (
              <th key={p.key} scope="col">
                {tr(`${K}.period_${p.key}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr data-group="net">
            <th scope="row">{tr(`${K}.revenue_net`)}</th>
            {periods.map((p) => (
              <td key={p.key}>
                {money(p.net.current)} ({sign(p.net.change)}
                {money(Math.abs(p.net.change))})
              </td>
            ))}
          </tr>
          {groups.map((g) => (
            <tr key={g} data-group={g}>
              <th scope="row">{tr(`${K}.revenue_${g}`)}</th>
              {periods.map((p) => (
                <td key={p.key}>{money(p.groups.find((x) => x.key === g)!.sales.current)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ChartCard>
  );
}

function FillCard({ slots, canFill, tr, locale, errors }: { slots: CapacitySlot[]; canFill: boolean; tr: Tr; locale: Locale; errors: Record<string, string> }) {
  const labels = fillLabels(tr, errors);
  return (
    <ChartCard
      title={tr(`${K}.fill_title`)}
      data-testid="daily-fill"
      flush
      footer={
        slots.length > FILL_SHOWN ? (
          <Link href="/admin/sessions" className={moreLink}>
            {tr(`${K}.fill_more`, { count: slots.length - FILL_SHOWN })} →
          </Link>
        ) : undefined
      }
    >
      {slots.length === 0 ? (
        <p className="mx-5 mb-5 rounded-lg border border-dashed border-border px-3 py-6 text-center text-[0.8125rem] text-muted-foreground">{tr(`${K}.fill_empty`)}</p>
      ) : (
        <ul className="grid pb-2">
          {slots.slice(0, FILL_SHOWN).map((s) => (
            <li key={s.sessionId} className="flex items-center gap-3 border-t border-border px-5 py-2.5 first:border-t-0" data-testid="daily-fill-session">
              <Link href={`/admin/sessions/${s.sessionId}` as Route} className="flex min-w-0 flex-1 items-center gap-3 rounded-md">
                <span className="sr-only">{shortDay(s.startsAt, locale)}</span>
                <DateTile at={s.startsAt} locale={locale} />
                <span className="grid min-w-0 flex-1 gap-1 leading-tight">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[0.8125rem] font-semibold">
                      {formatTime(s.startsAt, locale)} · {kindLabel(tr, s.kind)}
                    </span>
                    <span className="shrink-0 text-[0.75rem] text-muted-foreground tabular-nums">{tr(`${K}.free_of`, { count: s.available, capacity: s.capacity })}</span>
                  </span>
                  <HatchedBar value={s.booked + s.held} max={s.capacity} tone={pctOf(s) >= 75 ? "warn" : "gold"} />
                </span>
              </Link>
              <FillSessionButton sessionId={s.sessionId} labels={labels} canMail={canFill} />
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}

// ---------------------------------------------------------------------------------------------
// The page part
// ---------------------------------------------------------------------------------------------

export async function DailyDashboard({
  ctx,
  tr,
  day,
  access,
  errors,
  who = "all",
  chart = "week",
  view,
  children,
  rail,
}: {
  ctx: OpsReadCtx;
  tr: Tr;
  day: string;
  access: DailyAccess;
  errors: Record<string, string>;
  who?: ClientFilter;
  chart?: CapacityView;
  /** The "To follow up" horizon, kept in every link. */
  view?: "today" | "week";
  /** Blocks for the end of the main column ("To follow up"). */
  children?: ReactNode;
  /** Blocks for the end of the right rail (the assistant). */
  rail?: ReactNode;
}) {
  const locale = ctx.locale;
  const [capacity, lastWeek, week, clients, toFill, revenue] = await Promise.all([
    getDailyCapacity(ctx.tx, { day, locale }),
    getDailyCapacity(ctx.tx, { day: shiftDay(day, -7), locale }),
    getWeekOccupancy(ctx.tx, { day, locale }),
    access.clients ? listDayClients(ctx.tx, { day, now: ctx.now }) : null,
    listSessionsToFill(ctx.tx, { now: ctx.now, locale }),
    access.revenue ? getRevenuePeriods(ctx.tx, { day }) : null,
  ]);
  const today = brusselsDate(ctx.now);
  const q: DashboardQuery = { day, today, who, chart, ...(view ? { view } : {}) };
  const vsLastWeek = tr(`${K}.vs_last_week`);
  const taken = capacity.total.booked + capacity.total.held;
  const booked = comparePeriods(taken, lastWeek.total.booked + lastWeek.total.held);
  const occupancy = capacity.total.capacity ? Math.round((taken / capacity.total.capacity) * 100) : 0;
  const freeAhead = toFill.reduce((n, s) => n + s.available, 0);
  const full = capacity.slots.filter((s) => s.available <= 0).length;
  const suggestions = buildSuggestions({ toFill, clients, access, tr, locale, now: ctx.now, errors, q });

  const kpis: Kpi[] = [
    {
      key: "occupancy",
      label: tr(`${K}.kpi_occupancy`),
      value: `${occupancy}%`,
      unit: tr(`${K}.kpi_occupancy_sub`, { booked: taken, capacity: capacity.total.capacity }),
      icon: "gauge",
      tone: "gold",
      info: tr(`${K}.kpi_occupancy_info`),
      delta: delta(booked.change, String(Math.abs(booked.change)), booked.changePct, vsLastWeek, locale),
    },
    ...(clients
      ? [
          {
            key: "clients",
            label: tr(`${K}.kpi_clients`),
            value: String(clients.length),
            icon: "users",
            tone: "info" as const,
            info: tr(`${K}.kpi_clients_info`),
            hint: tr(`${K}.kpi_clients_sub`, { count: clients.filter((c) => c.isFirstVisit).length }),
          },
        ]
      : []),
    ...(revenue
      ? [
          {
            key: "revenue",
            label: tr(`${K}.kpi_revenue`),
            value: formatMoney(revenue[0]!.net.current, locale, { hideZeroDecimals: true }),
            icon: "euro",
            tone: "ok" as const,
            info: tr(`${K}.kpi_revenue_info`),
            delta: delta(revenue[0]!.net.change, formatMoney(Math.abs(revenue[0]!.net.change), locale, { hideZeroDecimals: true }), revenue[0]!.net.changePct, vsLastWeek, locale),
          },
        ]
      : []),
    {
      key: "sessions",
      label: tr(`${K}.kpi_sessions`),
      value: String(capacity.slots.length),
      icon: "calendar-days",
      tone: "member",
      info: tr(`${K}.kpi_sessions_info`),
      hint: tr(`${K}.kpi_sessions_sub`, { count: full }),
    },
    { key: "week", label: tr(`${K}.kpi_week`), value: String(freeAhead), icon: "calendar-clock", tone: "full", info: tr(`${K}.kpi_week_info`), hint: tr(`${K}.kpi_week_sub`, { count: toFill.length }) },
  ];
  // Four cards: the sessions card only fills the place of a block the viewer may not see.
  const cards = kpis.length > 4 ? kpis.filter((k) => k.key !== "sessions") : kpis;

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="@container grid min-w-0 content-start gap-5">
        <SuggestionsLine items={suggestions} tr={tr} />
        <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4" data-testid="daily-kpis">
          {cards.map((k) => (
            <StatCard key={k.key} data-testid={`daily-kpi-${k.key}`} label={k.label} value={k.value} unit={k.unit} icon={k.icon} tone={k.tone} info={k.info} delta={k.delta} hint={k.hint} />
          ))}
        </div>
        <CapacityChart view={chart} week={week} capacity={capacity} day={day} now={ctx.now} tr={tr} locale={locale} q={q} />
        <div className={cn("grid items-start gap-5", revenue && "@2xl:grid-cols-2")}>
          {revenue ? <RevenueCard periods={revenue} day={day} tr={tr} locale={locale} /> : null}
          <FillCard slots={toFill} canFill={access.fill} tr={tr} locale={locale} errors={errors} />
        </div>
        {children}
      </div>
      <div className="grid min-w-0 content-start gap-8 md:grid-cols-2 md:gap-6 xl:grid-cols-1 xl:gap-8 xl:self-stretch xl:border-l xl:border-border xl:pl-6" data-testid="dashboard-rail">
        <DaySessions capacity={capacity} day={day} today={today} tr={tr} locale={locale} now={ctx.now} />
        {clients ? <ClientsList clients={clients} q={q} tr={tr} locale={locale} now={ctx.now} /> : null}
        {rail}
      </div>
    </div>
  );
}
