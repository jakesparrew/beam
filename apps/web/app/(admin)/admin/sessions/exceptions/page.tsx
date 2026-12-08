import Link from "next/link";
import type { Route } from "next";
import { cn, DayTile, HatchedBar } from "@beam/ui";
import { addDays, brusselsDate, eachDate, isoWeekday, zonedTimeToUtc } from "@beam/core/booking";
import { formatDate, type Locale, type LocalizedText } from "@beam/core/i18n";
import { requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getSetting } from "@/lib/settings";
import { listExceptions, listSessionsInRange, listUpcomingHolidays } from "@/modules/booking/queries";
import { PeriodSwitch, PrimaryAction, StatusPill, Surface, type Tone } from "@/modules/platform/ui/admin-kit";
import { PlanningHeader } from "../planning-header";

const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Rows of "Coming up" beside the month. */
const UPCOMING = 6;

/** `YYYY-MM` moved by `delta` months. */
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const dayLink = (date: string) => `/admin/sessions/day/${date}` as Route;

/**
 * `/admin/sessions/exceptions` (`settings.write`, booking spec 5.1, R4, R4b; owner, December 2026):
 * the month with how full each day is and what differs from the usual week. A day opens its pop-up
 * (`DayCard`): close it, other hours, sessions on or off, an extra session. Beside it the closing
 * days and public holidays of the next twelve months; "Close days" closes a period at once.
 */
export default async function PlanningCalendarPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireStaff({ permission: "settings.write" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const p = (k: string, v?: Record<string, string | number>) => tr(`booking.planning.${k}`, v);
  const db = await getAppDb();
  const today = brusselsDate(new Date());
  const { month: rawMonth } = await searchParams;
  const month = rawMonth && MONTH.test(rawMonth) ? rawMonth : today.slice(0, 7);
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const from = addDays(first, 1 - isoWeekday(first));
  const to = addDays(last, 7 - isoWeekday(last));
  const [blocks, monthExceptions, exceptions, holidays, hours] = await Promise.all([
    listSessionsInRange(db, { from: zonedTimeToUtc(from, "00:00"), to: zonedTimeToUtc(addDays(to, 1), "00:00") }),
    listExceptions(db, { from, to }),
    listExceptions(db, { from: today, to: addDays(today, 365) }),
    listUpcomingHolidays(db),
    getSetting(db, "business_hours"),
  ]);
  const live = blocks.filter((b) => b.status !== "cancelled").map((b) => ({ ...b, onDate: brusselsDate(b.startsAt) }));
  const holidayOn = new Map(holidays.map((h) => [h.onDate, show(h.name, locale)]));
  const monthLink = (m: string) => `/admin/sessions/exceptions?month=${m}` as Route;
  const monthTitle = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${first}T12:00:00Z`));
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });

  // Days in a row with the same name are one line ("24 Dec – 3 Jan · Holiday").
  type Line = { from: string; to: string; name: string; tone: Tone; label: string; booked: number };
  const lines: Line[] = [];
  for (const e of exceptions) {
    const name = show(e.name, locale);
    const prev = lines.at(-1);
    const label = tr(`booking.exceptionKind.${e.kind}`);
    const booked = e.conflicts.reduce((n, c) => n + c.liveBookings, 0);
    if (prev && prev.name === name && prev.label === label && addDays(prev.to, 1) === e.onDate) Object.assign(prev, { to: e.onDate, booked: prev.booked + booked });
    else lines.push({ from: e.onDate, to: e.onDate, name, tone: e.kind === "special_hours" ? "warn" : "bad", label, booked });
  }
  for (const h of holidays) lines.push({ from: h.onDate, to: h.onDate, name: show(h.name, locale), tone: "ok", label: p("holiday_open"), booked: 0 });
  lines.sort((a, b) => a.from.localeCompare(b.from));

  return (
    <div className="grid gap-5">
      <PlanningHeader tr={tr} active="calendar" actions={<PrimaryAction href="/admin/sessions/exceptions?close">{p("close_days")}</PrimaryAction>} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Surface aria-labelledby="planning-month" className="grid min-w-0 content-start gap-3">
          <div className="flex">
            <PeriodSwitch
              label={
                <h2 id="planning-month" className="capitalize">
                  {monthTitle}
                </h2>
              }
              previous={monthLink(shiftMonth(month, -1))}
              next={monthLink(shiftMonth(month, 1))}
              today={monthLink(today.slice(0, 7))}
              todayLabel={tr("booking.exceptions.calendar_today")}
              previousLabel={tr("booking.exceptions.calendar_prev")}
              nextLabel={tr("booking.exceptions.calendar_next")}
            />
          </div>
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5" data-testid="planning-month">
            {eachDate(from, addDays(from, 6)).map((d) => (
              <span key={d} aria-hidden="true" className="px-1.5 text-[0.6875rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                {weekday.format(new Date(`${d}T12:00:00Z`)).replace(".", "")}
              </span>
            ))}
            {eachDate(from, to).map((date) => {
              const day = live.filter((b) => b.onDate === date);
              const changed = monthExceptions.filter((e) => e.onDate === date);
              const closed = changed.find((e) => e.kind !== "special_hours" && !e.templateIds?.length);
              const note = closed ?? changed[0];
              const holiday = holidayOn.get(date);
              const taken = day.reduce((n, b) => n + b.booked + b.held, 0);
              const capacity = day.reduce((n, b) => n + b.capacity, 0);
              const weeklyClosed = hours.week[isoWeekday(date) as 1 | 2 | 3 | 4 | 5 | 6 | 7] === null;
              return (
                <Link
                  key={date}
                  href={dayLink(date)}
                  className={cn(
                    "flex min-h-16 min-w-0 flex-col gap-1 rounded-lg border border-border bg-card p-1.5 text-[0.75rem] leading-tight transition-[border-color,box-shadow] hover:border-[var(--bo-gold)] hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring sm:min-h-24 sm:p-2",
                    !date.startsWith(month) && "opacity-45",
                    date < today && "bg-muted text-muted-foreground",
                    !day.length && weeklyClosed && "bg-muted",
                    note && !closed && "border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)]",
                    closed && "border-[var(--status-bad)]/30 bg-[var(--status-bad-soft)]",
                    date === today && "ring-2 ring-[var(--bo-gold)]",
                  )}
                >
                  <span className="flex items-baseline justify-between gap-1">
                    <span className="text-[0.8125rem] font-semibold tabular-nums">
                      <span className="sr-only">{formatDate(date, locale, "full")}</span>
                      <span aria-hidden="true">{Number(date.slice(8))}</span>
                    </span>
                    {day.length ? (
                      <span className="hidden text-muted-foreground tabular-nums sm:inline">
                        {taken}/{capacity}
                      </span>
                    ) : null}
                  </span>
                  {note ? <span className={cn("hidden truncate font-medium sm:block", closed ? "text-[var(--status-bad)]" : "text-[var(--status-warn)]")}>{show(note.name, locale)}</span> : holiday ? <span className="hidden truncate text-muted-foreground sm:block">{holiday}</span> : null}
                  {day.length ? (
                    <span className="mt-auto hidden gap-1 sm:grid">
                      <span className="truncate text-muted-foreground">{tr("booking.list.day_sessions", { count: day.length })}</span>
                      <HatchedBar value={taken} max={capacity} className="w-full" />
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </Surface>
        <Surface flush aria-labelledby="planning-upcoming">
          <h2 id="planning-upcoming" className="border-b border-border px-5 py-3.5 text-[0.9375rem] font-semibold">
            {p("upcoming")}
          </h2>
          <ul>
            {lines.slice(0, UPCOMING).map((l) => (
              <li key={`${l.from}:${l.name}`} className="border-b border-border last:border-b-0">
                <Link href={dayLink(l.from)} className="flex items-center gap-3 px-5 py-2.5 text-[0.8125rem] hover:bg-[var(--bo-row-hover)]">
                  <DayTile date={l.from} locale={locale} tone={l.tone === "ok" ? "default" : "muted"} />
                  <span className="grid min-w-0 flex-1 justify-items-start gap-1">
                    <span className="max-w-full truncate font-medium">{l.name}</span>
                    {l.to !== l.from ? <span className="text-[0.75rem] text-muted-foreground">{p("through", { date: formatDate(l.to, locale) })}</span> : null}
                    <StatusPill tone={l.booked ? "warn" : l.tone}>{l.booked ? p("still_booked", { count: l.booked }) : l.label}</StatusPill>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Surface>
      </div>
    </div>
  );
}
