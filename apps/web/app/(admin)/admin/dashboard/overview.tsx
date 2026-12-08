/**
 * The overview of `/admin/dashboard` (owner review, December 2026: "a lot cleaner, with data that
 * matters to the manager"): one slim strip of figures, then five lists: the day's bookings per
 * session, the places booked over the next 7 days, the latest bookings, the latest payments and
 * what needs a follow-up. Every figure and every card opens its section; every row opens that one
 * booking, payment or session, and the client's name in it opens the client. A viewer only gets
 * the blocks and links their permissions open (`dailyAccess`).
 */
import type { Route } from "next";
import type { UrlObject } from "node:url";
import Link from "next/link";
import type { ReactNode } from "react";
import { HatchedBar, IconBadge, NavIcon, StatusPill, cn, type StatusTone } from "@beam/ui";
import { formatDate, formatMoney, formatTime, type Locale } from "@beam/core/i18n";
import type { ActionCardKey } from "@beam/core/ops";
import {
  clientOpportunities,
  getDailyCapacity,
  getNewBookings,
  getRevenuePeriods,
  getWeekAhead,
  listDayClients,
  listRecentBookings,
  listRecentPayments,
  shiftDay,
  type CapacitySlot,
  type Comparison,
  type DailyAccess,
  type DayClient,
  type RecentBooking,
  type RecentPayment,
  type RevenuePeriod,
  type WeekAhead,
} from "@/modules/ops/dashboard/daily";
import type { ActionCard } from "@/modules/ops/dashboard/queries";
import type { OpsReadCtx } from "@/modules/ops/reports/registry";
import { brusselsDate } from "@/modules/ops/reports/revenue";
import { ACTION_LOOK } from "@/modules/ops/ui/action-look";
import { FillSessionButton } from "@/modules/ops/ui/FillSessionButton";
import { fillSessionLabels } from "@/modules/ops/ui/fill-session-labels";
import { Initials, KpiStrip, type Kpi } from "@/modules/platform/ui/admin-list-kit";

type Tr = (key: string, params?: Record<string, string | number>) => string;
type Href = Route | UrlObject;
const K = "ops.dashboard.daily";
/** Rows in "Recent bookings" and "Recent payments". */
const RECENT = 5;
/** Clients listed under one session of the day before "+n". */
const PER_SESSION = 5;

const euro = (cents: number, locale: Locale) => formatMoney(cents, locale, { hideZeroDecimals: true });
const shortDay = (d: Date, locale: Locale) => new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", weekday: "short", day: "numeric", month: "short" }).format(d);
const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const pctOf = (s: { booked: number; held: number; capacity: number }) => (s.capacity ? Math.min(100, Math.round(((s.booked + s.held) / s.capacity) * 100)) : 0);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const focusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

// ---------------------------------------------------------------------------------------------
// Card and row: the two clickable shapes of the page
// ---------------------------------------------------------------------------------------------

/**
 * A titled list. With `href` the whole card opens its section; rows sit above that link. Cards
 * next to each other are equally high: the rows of the shorter one spread out (`LIST`, `ROW`).
 */
function Card({ title, href, note, children, footer, ...rest }: { title: string; href?: Href | null; note?: ReactNode; children: ReactNode; footer?: ReactNode; "data-testid"?: string }) {
  return (
    <section className={cn("group/card @container relative flex min-w-0 flex-col rounded-xl border border-border bg-card shadow-[var(--bo-shadow)] transition-colors", href && "hover:border-foreground/20")} {...rest}>
      <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-1.5">
        <h2 className="min-w-0 text-[0.875rem] leading-6 font-semibold tracking-[-0.01em]">
          {href ? (
            <Link href={href} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring">
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
        <span className="flex min-w-0 items-center gap-1.5 text-[0.75rem] text-muted-foreground">
          {note}
          {href ? <NavIcon icon="chevron-right" className="size-4 shrink-0 transition-transform group-hover/card:translate-x-0.5" /> : null}
        </span>
      </header>
      <div className="flex flex-1 flex-col pb-2">{children}</div>
      {footer ? <footer className="relative flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-[0.75rem] text-muted-foreground">{footer}</footer> : null}
    </section>
  );
}

const LIST = "flex flex-1 flex-col";
const ROW = "max-h-20 grow";

const Empty = ({ children }: { children: ReactNode }) => <p className="grid flex-1 place-items-center px-4 py-5 text-center text-[0.8125rem] text-muted-foreground">{children}</p>;

/** One person in a list: the row opens `href` (the booking, the payment), the name opens the client. */
function PersonRow({ href, label, personId, name, sub, right, ...rest }: { href: Route | null; label: string; personId: string | null; name: string; sub?: ReactNode; right?: ReactNode; "data-testid"?: string }) {
  return (
    <li className={cn(ROW, "relative flex items-center gap-3 px-4 py-1.5", href && "transition-colors hover:bg-[var(--bo-row-hover)]")} {...rest}>
      {href ? <Link href={href} aria-label={label} className={cn("absolute inset-0", focusRing)} /> : null}
      <Initials name={name} />
      <span className="grid min-w-0 flex-1 leading-tight">
        {personId ? (
          <Link href={`/admin/persons/${personId}` as Route} className="relative w-fit max-w-full truncate text-[0.8125rem] font-semibold hover:underline">
            {name}
          </Link>
        ) : (
          <span className="truncate text-[0.8125rem] font-semibold">{name}</span>
        )}
        {sub ? <span className="truncate text-[0.75rem] text-muted-foreground">{sub}</span> : null}
      </span>
      {right}
    </li>
  );
}

// ---------------------------------------------------------------------------------------------
// The day's bookings, per session
// ---------------------------------------------------------------------------------------------

/** What staff should know about a client who comes: the first thing to act on, as a pill. */
function ClientPill({ c, now, tr, locale }: { c: DayClient; now: Date; tr: Tr; locale: Locale }) {
  const o = clientOpportunities(c, now)[0];
  if (!o) return null;
  const params = { kind: o.kind ? tr(`${K}.credit_${o.kind}`) : "", units: o.units ?? 0, date: o.date ? formatDate(o.date, locale) : "" };
  const key = o.key === "package_low" && !o.units ? "package_used_up" : o.key;
  const tone: StatusTone = o.key === "first_visit" ? "info" : o.key === "free_session_unused" ? "member" : "warn";
  return (
    <span title={tr(`${K}.opp.${key}`, params)} data-opportunity={o.key} className="shrink-0">
      <StatusPill tone={tone}>{upper(tr(`${K}.opp_short.${key}`, params))}</StatusPill>
    </span>
  );
}

/** "Member · 3 of 10 day": the membership and what is left of the packages. */
function clientStatus(c: DayClient, tr: Tr): string {
  const credits = c.packages.filter((p) => p.total > 0).map((p) => tr(`${K}.credits_left`, { remaining: p.remaining, total: p.total, kind: tr(`${K}.credit_${p.kind}`) }));
  const parts = [...(c.membership ? [tr(c.membership.status === "past_due" ? `${K}.member_past_due` : `${K}.member`)] : []), ...credits];
  return parts.length ? parts.join(" · ") : upper(tr(`${K}.single_session`));
}

function SessionLine({ s, href, now, tr, locale }: { s: CapacitySlot; href: Route | null; now: Date; tr: Tr; locale: Locale }) {
  const over = s.endsAt.getTime() < now.getTime();
  const running = !over && s.startsAt.getTime() <= now.getTime();
  const full = s.available <= 0;
  const body = (
    <>
      <span className="shrink-0 text-[0.8125rem] font-semibold whitespace-nowrap tabular-nums">
        {formatTime(s.startsAt, locale)} – {formatTime(s.endsAt, locale)}
      </span>
      <span className="min-w-0 flex-1 truncate text-[0.8125rem] text-muted-foreground">{s.title || tr(`ops.dashboard.overview.kind_${s.kind}`)}</span>
      {running ? <StatusPill tone="info" live>{tr(`${K}.now_running`)}</StatusPill> : over ? <StatusPill tone="muted">{tr(`${K}.status_past`)}</StatusPill> : full ? <StatusPill tone="full">{tr(`${K}.full`)}</StatusPill> : null}
      <HatchedBar value={s.booked + s.held} max={s.capacity} tone={over ? "muted" : full ? "full" : "gold"} className="hidden w-16 shrink-0 sm:block" />
      <span className="w-10 shrink-0 text-right text-[0.8125rem] font-semibold tabular-nums">
        {s.booked + s.held}
        <span className="font-normal text-muted-foreground">/{s.capacity}</span>
      </span>
    </>
  );
  const cls = "relative flex grow items-center gap-3 bg-muted px-4 py-2";
  return href ? (
    <Link href={href} className={cn(cls, "transition-colors hover:bg-[var(--bo-track)]", focusRing)} data-testid="daily-slot">
      {body}
    </Link>
  ) : (
    <div className={cls} data-testid="daily-slot">
      {body}
    </div>
  );
}

function DayBookings({ slots, clients, day, today, access, now, tr, locale }: { slots: CapacitySlot[]; clients: DayClient[] | null; day: string; today: string; access: DailyAccess; now: Date; tr: Tr; locale: Locale }) {
  return (
    <Card
      title={day === today ? tr(`${K}.today_bookings`) : tr(`${K}.day_bookings`, { date: shortDay(noon(day), locale) })}
      href={access.bookings ? { pathname: "/admin/bookings", query: { from: day, to: day } } : null}
      data-testid="daily-capacity"
    >
      {slots.length === 0 ? <Empty>{tr(`${K}.no_sessions`)}</Empty> : null}
      <ol className={cn(LIST, "gap-1 empty:hidden")}>
        {slots.map((s) => {
          const here = (clients ?? []).flatMap((c) => c.sessions.filter((x) => x.sessionId === s.sessionId).map((x) => ({ c, bookingId: x.bookingId })));
          const href = access.bookings ? (`/admin/sessions/${s.sessionId}` as Route) : null;
          return (
            <li key={s.sessionId} className={cn("flex min-w-0 flex-col", here.length === 0 && ROW)}>
              <SessionLine s={s} href={href} now={now} tr={tr} locale={locale} />
              {here.length ? (
                <ul className="py-1" data-testid="daily-clients">
                  {here.slice(0, PER_SESSION).map(({ c, bookingId }) => (
                    <PersonRow
                      key={bookingId}
                      href={access.bookings ? (`/admin/bookings/${bookingId}` as Route) : null}
                      label={tr(`${K}.open_booking`, { name: c.name ?? "-" })}
                      personId={c.personId}
                      name={c.name ?? "-"}
                      sub={clientStatus(c, tr)}
                      right={<ClientPill c={c} now={now} tr={tr} locale={locale} />}
                      data-testid="daily-client"
                    />
                  ))}
                  {here.length > PER_SESSION && href ? (
                    <li className="relative px-4 py-1 pl-14 text-[0.75rem]">
                      <Link href={href} className="font-medium text-muted-foreground hover:text-foreground hover:underline">
                        {tr(`${K}.clients_more`, { count: here.length - PER_SESSION })}
                      </Link>
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// The next 7 days: a timetable with the places booked
// ---------------------------------------------------------------------------------------------

function NextDays({ week, access, errors, now, tr, locale }: { week: WeekAhead; access: DailyAccess; errors: Record<string, string>; now: Date; tr: Tr; locale: Locale }) {
  const times = [...new Set(week.slots.map((s) => s.time))].sort();
  const quietest = week.slots.filter((s) => s.open && s.available > 0 && s.startsAt.getTime() > now.getTime()).sort((a, b) => pctOf(a) - pctOf(b) || a.startsAt.getTime() - b.startsAt.getTime())[0];
  return (
    <Card
      title={tr(`${K}.next_days`)}
      note={tr(`${K}.next_days_note`)}
      href={access.bookings ? "/admin/sessions" : null}
      data-testid="daily-week"
      footer={
        access.fill && quietest ? (
          <>
            <span className="min-w-0">
              {tr(`${K}.quietest_short`)}:{" "}
              <b className="font-semibold text-foreground">
                {shortDay(quietest.startsAt, locale)} {formatTime(quietest.startsAt, locale)}
              </b>
              , {tr(`${K}.free_short`, { count: quietest.available })}
            </span>
            <FillSessionButton sessionId={quietest.sessionId} labels={fillSessionLabels(tr, errors)} />
          </>
        ) : undefined
      }
    >
      {week.slots.length === 0 ? (
        <Empty>{tr(`${K}.next_days_empty`)}</Empty>
      ) : (
        <div className="overflow-x-auto px-3">
          <table className="w-full border-separate border-spacing-1 text-[0.8125rem] tabular-nums">
            <thead>
              <tr className="text-[0.75rem] text-muted-foreground">
                <td />
                {times.map((time) => (
                  <th key={time} scope="col" className="text-center font-medium">
                    {time}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {week.days.map((d) => (
                <tr key={d}>
                  <th scope="row" className="w-24 pr-2 text-left font-medium whitespace-nowrap">
                    {access.bookings ? (
                      <Link href={`/admin/sessions/day/${d}` as Route} className="relative hover:underline">
                        {upper(shortDay(noon(d), locale))}
                      </Link>
                    ) : (
                      upper(shortDay(noon(d), locale))
                    )}
                  </th>
                  {times.map((time) => (
                    <td key={time} className="min-w-14 p-0">
                      {week.slots
                        .filter((s) => s.day === d && s.time === time)
                        .map((s) => {
                          const taken = s.booked + s.held;
                          const full = s.available <= 0;
                          const label = tr(`${K}.week_cell`, { when: `${shortDay(s.startsAt, locale)} ${time} ${s.title}`, booked: taken, capacity: s.capacity });
                          const cls = cn("relative grid h-8 place-items-center rounded-md", full ? "bg-[var(--bo-navy)] text-white" : taken === 0 && "bg-muted text-muted-foreground");
                          // One hue, more gold as the session fills; the figure itself is always written.
                          const style = !full && taken > 0 ? { background: `color-mix(in srgb, var(--bo-gold) ${15 + Math.round(pctOf(s) * 0.45)}%, white)` } : undefined;
                          const figure = (
                            <span aria-hidden="true">
                              <b className="font-semibold">{taken}</b>/{s.capacity}
                            </span>
                          );
                          return access.bookings ? (
                            <Link key={s.sessionId} href={`/admin/sessions/${s.sessionId}` as Route} title={label} aria-label={label} className={cn(cls, "hover:ring-1 hover:ring-foreground/30", focusRing)} style={style} data-testid="daily-week-cell">
                              {figure}
                            </Link>
                          ) : (
                            <span key={s.sessionId} title={label} className={cls} style={style} data-testid="daily-week-cell">
                              <span className="sr-only">{label}</span>
                              {figure}
                            </span>
                          );
                        })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Recent bookings, recent payments, to follow up
// ---------------------------------------------------------------------------------------------

/** When it happened: the hour for today, the date before that. */
const whenLabel = (at: Date, today: string, locale: Locale) =>
  brusselsDate(at) === today ? formatTime(at, locale) : new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", day: "numeric", month: "short" }).format(at);

const BOOKING_TONE: Partial<Record<RecentBooking["status"], StatusTone>> = { reserved: "warn", no_show: "bad", cancelled: "muted", late_cancelled: "muted" };

function RecentBookings({ rows, today, tr, locale }: { rows: RecentBooking[]; today: string; tr: Tr; locale: Locale }) {
  return (
    <Card title={tr(`${K}.recent_bookings`)} href="/admin/bookings" data-testid="recent-bookings">
      {rows.length === 0 ? <Empty>{tr(`${K}.recent_bookings_empty`)}</Empty> : null}
      <ul className={cn(LIST, "empty:hidden")}>
        {rows.map((b) => {
          const tone = BOOKING_TONE[b.status];
          return (
            <PersonRow
              key={b.bookingId}
              href={`/admin/bookings/${b.bookingId}` as Route}
              label={tr(`${K}.open_booking`, { name: b.name ?? "-" })}
              personId={b.personId}
              name={b.name ?? "-"}
              sub={`${upper(shortDay(b.startsAt, locale))} ${formatTime(b.startsAt, locale)} · ${b.title}`}
              right={
                <span className="grid shrink-0 justify-items-end gap-0.5 text-[0.75rem] leading-tight text-muted-foreground tabular-nums">
                  {tone ? <StatusPill tone={tone}>{tr(`booking.bookings.status_short.${b.status}`)}</StatusPill> : null}
                  <span>{tr(`${K}.booked_at`, { when: whenLabel(b.bookedAt, today, locale) })}</span>
                </span>
              }
              data-testid="recent-booking"
            />
          );
        })}
      </ul>
    </Card>
  );
}

function RecentPayments({ rows, revenue, day, today, tr, locale }: { rows: RecentPayment[]; revenue: RevenuePeriod | null; day: string; today: string; tr: Tr; locale: Locale }) {
  const split = (revenue?.groups ?? []).filter((g) => g.sales.current > 0);
  return (
    <Card
      title={tr(`${K}.recent_payments`)}
      href="/admin/orders"
      data-testid="recent-payments"
      footer={
        split.length ? (
          <Link href={{ pathname: "/admin/reports/revenue", query: { period: "day", at: day } }} className="flex flex-wrap gap-x-3 gap-y-0.5 hover:text-foreground" data-testid="daily-revenue-split">
            <span>{day === today ? tr(`${K}.period_day`) : shortDay(noon(day), locale)}:</span>
            {split.map((g) => (
              <span key={g.key}>
                {tr(`${K}.revenue_${g.key}`)} <b className="font-semibold text-foreground tabular-nums">{euro(g.sales.current, locale)}</b>
              </span>
            ))}
          </Link>
        ) : undefined
      }
    >
      {rows.length === 0 ? <Empty>{tr(`${K}.recent_payments_empty`)}</Empty> : null}
      <ul className={cn(LIST, "empty:hidden")}>
        {rows.map((p) => {
          const name = p.name ?? tr("commerce.admin_orders.walk_in");
          return (
            <PersonRow
              key={p.paymentId}
              href={`/admin/orders/${p.orderId}` as Route}
              label={tr(`${K}.open_payment`, { name })}
              personId={p.personId}
              name={name}
              sub={p.more ? tr("commerce.admin_orders.items_more", { first: p.item, count: p.more }) : p.item}
              right={
                <span className="grid shrink-0 justify-items-end leading-tight tabular-nums">
                  <span className="text-[0.8125rem] font-semibold">{euro(p.amountCents, locale)}</span>
                  <span className="text-[0.75rem] text-muted-foreground">{p.refundedCents > 0 ? tr(`${K}.refunded`, { amount: euro(p.refundedCents, locale) }) : whenLabel(p.paidAt, today, locale)}</span>
                </span>
              }
              data-testid="recent-payment"
            />
          );
        })}
      </ul>
    </Card>
  );
}

function FollowUp({ cards, cardHref, tr }: { cards: ActionCard[]; cardHref: (key: ActionCardKey) => Href; tr: Tr }) {
  const busy = cards.filter((c) => c.count > 0);
  return (
    <Card title={tr("ops.dashboard.overview.to_do")} data-testid="follow-up">
      {busy.length === 0 ? <Empty>{tr("ops.dashboard.overview.all_clear")}</Empty> : null}
      <ul className="grid @3xl:grid-cols-2 @5xl:grid-cols-4">
        {busy.map((c) => (
          <li key={c.key}>
            <Link href={cardHref(c.key)} title={tr(`ops.dashboard.card.${c.key}.hint`)} className={cn("flex items-center gap-3 px-4 py-1.5 transition-colors hover:bg-[var(--bo-row-hover)]", focusRing)} data-testid={`follow-up-${c.key}`}>
              <IconBadge icon={ACTION_LOOK[c.key].icon} tone={ACTION_LOOK[c.key].tone} size="sm" />
              <span className="min-w-0 flex-1 truncate text-[0.8125rem]">{tr(`ops.dashboard.card.${c.key}.title`)}</span>
              <span className="text-[0.8125rem] font-semibold tabular-nums">{c.count}</span>
              <NavIcon icon="chevron-right" className="size-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// The overview
// ---------------------------------------------------------------------------------------------

/** "+€ 120 vs last week", green up and red down. */
function Delta({ c, format, label }: { c: Comparison; format: (n: number) => string; label: string }) {
  return (
    <>
      <span className={cn("font-semibold tabular-nums", c.change > 0 ? "text-[var(--status-ok)]" : c.change < 0 ? "text-[var(--status-bad)]" : "")}>
        {c.change > 0 ? "+" : c.change < 0 ? "−" : "±"}
        {format(Math.abs(c.change))}
      </span>{" "}
      {label}
    </>
  );
}

export async function DashboardOverview({ ctx, tr, day, access, errors, cards, cardHref }: { ctx: OpsReadCtx; tr: Tr; day: string; access: DailyAccess; errors: Record<string, string>; cards: ActionCard[]; cardHref: (key: ActionCardKey) => Href }) {
  const { locale, now, tx } = ctx;
  const today = brusselsDate(now);
  const [capacity, week, clients, made, bookings, payments, revenue] = await Promise.all([
    getDailyCapacity(tx, { day, locale }),
    getWeekAhead(tx, { from: shiftDay(today, 1), locale }),
    access.clients ? listDayClients(tx, { day, now }) : null,
    access.bookings ? getNewBookings(tx, { now }) : null,
    access.bookings && access.clients ? listRecentBookings(tx, { now, locale, limit: RECENT }) : null,
    access.payments ? listRecentPayments(tx, { locale, limit: RECENT }) : null,
    access.revenue ? getRevenuePeriods(tx, { day }) : null,
  ]);
  const period = (key: RevenuePeriod["key"]) => revenue?.find((p) => p.key === key) ?? null;
  const money = (n: number) => euro(n, locale);
  const revenueKpi = (key: "day" | "month", label: string, versus: string): Kpi[] => {
    const p = period(key);
    return p ? [{ key: `revenue-${key}`, label, value: money(p.net.current), sub: <Delta c={p.net} format={money} label={versus} />, href: { pathname: "/admin/reports/revenue", query: { period: key, at: day } } }] : [];
  };
  const kpis: Kpi[] = [
    {
      key: "guests",
      label: day === today ? tr(`${K}.kpi_guests`) : tr(`${K}.kpi_guests_on`, { date: shortDay(noon(day), locale) }),
      value: capacity.total.booked,
      sub: tr(`${K}.kpi_guests_sub`, { capacity: capacity.total.capacity }),
      ...(access.bookings ? { href: `/admin/sessions/day/${day}` as Route } : {}),
    },
    ...(made ? [{ key: "new-bookings", label: tr(`${K}.kpi_new_bookings`), value: made.current, sub: <Delta c={made} format={String} label={tr(`${K}.vs_week_before`)} />, href: "/admin/bookings" as Route }] : []),
    ...revenueKpi("day", day === today ? tr(`${K}.kpi_revenue_day`) : tr(`${K}.kpi_revenue_on`, { date: shortDay(noon(day), locale) }), tr(`${K}.vs_last_week`)),
    ...revenueKpi("month", tr(`${K}.kpi_revenue_month`), tr(`${K}.vs_last_month`)),
  ];

  return (
    <div className="grid gap-4">
      <KpiStrip items={kpis} data-testid="daily-kpis" />
      {/* Pairs: each row of cards starts and ends on one line; an odd last card takes the full width. */}
      <div className="grid gap-4 xl:grid-cols-2 xl:[&>:last-child:nth-child(odd)]:col-span-2">
        <DayBookings slots={capacity.slots} clients={clients} day={day} today={today} access={access} now={now} tr={tr} locale={locale} />
        {bookings ? <RecentBookings rows={bookings} today={today} tr={tr} locale={locale} /> : null}
        <NextDays week={week} access={access} errors={errors} now={now} tr={tr} locale={locale} />
        {payments ? <RecentPayments rows={payments} revenue={period("day")} day={day} today={today} tr={tr} locale={locale} /> : null}
        <FollowUp cards={cards} cardHref={cardHref} tr={tr} />
      </div>
    </div>
  );
}
