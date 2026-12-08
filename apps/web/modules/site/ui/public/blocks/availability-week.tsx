"use client";

/**
 * The calendar of the `availability_preview` block and of `/book`: the server prepares whole weeks
 * (seven days each, closed days included), this shows them per week or per month (owner, December
 * 2026: the month view is one click away on every calendar). In the month each day shows a dot per
 * time, and the chosen day its times below. Each time links to its booking page; with `pick` (the
 * moment step of `/book`) times are chosen instead, one or more, and a bar under the calendar
 * continues to the first one with the others as `?more=<id>,<id>` (owner: more sessions are added
 * here, not later in the form).
 */
import { useState } from "react";

export type WeekSlot = { sessionId: string; startsAt: string; time: string; band: string; bandLabel: string; href: string };
export type WeekDay = { key: string; weekday: string; day: string; month: string; slots: WeekSlot[] };
export type Week = { label: string; days: WeekDay[] };

export type CalendarLabels = { prev: string; next: string; prevMonth: string; nextMonth: string; closed: string; view: string; week: string; month: string };

/** `continue[n - 1]` is the button text for n chosen times; its length is the most times one booking takes, `limit` says so. */
export type PickLabels = { continue: string[]; clear: string; limit: string };

const DOT: Record<string, string> = { available: "bg-[#3f8f5a]", few: "bg-[#d1a64a]", full: "bg-[#9aa0b0]" };

type Picked = { sessionId: string; startsAt: string; href: string; label: string };

/** The first chosen time's page, with the others in `more`. */
function continueHref(picked: Picked[]): string {
  const [first, ...rest] = picked;
  const url = new URL(first!.href, "http://local");
  if (rest.length) url.searchParams.set("more", rest.map((p) => p.sessionId).join(","));
  return url.pathname + url.search;
}

/** The cells of a month ("2026-12"), Monday first: the day keys, with `null` before the first. */
export function monthCells(month: string): (string | null)[] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
}

const monthOf = (d: WeekDay) => d.key.slice(0, 7);
const isOpen = (d: WeekDay) => d.slots.some((s) => s.band !== "full");

/** The day the month view opens: `at` when it has a free time, else the next one of its month, else the month's first. */
export function openDay(days: WeekDay[], at: number): number {
  const inMonth = (d: WeekDay) => monthOf(d) === monthOf(days[at]!);
  const next = days.findIndex((d, i) => i >= at && inMonth(d) && isOpen(d));
  const first = days.findIndex((d) => inMonth(d) && isOpen(d));
  return next >= 0 ? next : first >= 0 ? first : at;
}

export function AvailabilityWeeks({ weeks, night, locale, labels, pick }: { weeks: Week[]; night: boolean; locale: string; labels: CalendarLabels; pick?: PickLabels }) {
  const [view, setView] = useState<"week" | "month">("week");
  // One position for both views: the index of a day, so switching keeps the visitor's place.
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<Picked[]>([]);
  const days = weeks.flatMap((w) => w.days);
  const months = [...new Set(days.map(monthOf))];
  const byMonth = view === "month";
  const i = byMonth ? months.indexOf(monthOf(days[at]!)) : Math.floor(at / 7);
  const last = (byMonth ? months.length : weeks.length) - 1;
  const go = (n: number) => setAt(byMonth ? openDay(days, days.findIndex((d) => monthOf(d) === months[n])) : n * 7);
  const week = weeks[Math.floor(at / 7)]!;
  const day = days[at]!;
  const atMax = !!pick && picked.length >= pick.continue.length;
  const noon = (key: string) => new Date(`${key}T12:00:00Z`);
  const text = (key: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...opts }).format(noon(key));
  const navBtn = `grid size-10 place-items-center rounded-full border transition disabled:opacity-30 ${night ? "border-[#fffaef]/20 hover:bg-[#fffaef]/10" : "border-border hover:bg-[#f4ead3]"}`;
  const toggle = (d: WeekDay, s: WeekSlot) =>
    setPicked((list) =>
      list.some((p) => p.sessionId === s.sessionId)
        ? list.filter((p) => p.sessionId !== s.sessionId)
        : [...list, { sessionId: s.sessionId, startsAt: s.startsAt, href: s.href, label: `${d.weekday} ${d.day} · ${s.time}` }].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    );
  const slotClass = (s: WeekSlot, on: boolean) =>
    `flex w-full items-center justify-center gap-2 rounded-xl px-2 py-2 text-[0.9375rem] font-semibold tabular-nums transition ${
      s.band === "full"
        ? "pointer-events-none line-through opacity-50"
        : on
          ? "bg-[#d1a64a] text-[#212842]"
          : night
            ? "bg-[#fffaef]/10 hover:bg-[#fffaef]/20 disabled:opacity-50"
            : "bg-card shadow-sm hover:bg-[#f4ead3] disabled:opacity-50"
    }`;
  const times = (d: WeekDay, className: string) => (
    <ul className={className}>
      {d.slots.map((s) => {
        const on = picked.some((p) => p.sessionId === s.sessionId);
        const inner = (
          <>
            {on ? (
              <span aria-hidden="true" className="w-2 text-xs leading-none">
                ✓
              </span>
            ) : (
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[s.band] ?? DOT.available}`} />
            )}
            <time dateTime={s.startsAt}>{s.time}</time>
            <span data-band={s.band} className="sr-only">
              {s.bandLabel}
            </span>
          </>
        );
        return (
          <li key={s.sessionId}>
            {pick ? (
              <button type="button" aria-pressed={on} disabled={s.band === "full" || (atMax && !on)} onClick={() => toggle(d, s)} className={slotClass(s, on)} data-testid={`pick-${s.sessionId}`}>
                {inner}
              </button>
            ) : (
              <a href={s.href} aria-disabled={s.band === "full" || undefined} className={slotClass(s, false)}>
                {inner}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
  const viewBtn = (v: "week" | "month", label: string) => (
    <button
      type="button"
      aria-pressed={view === v}
      onClick={() => {
        setView(v);
        if (v === "month") setAt(openDay(days, at));
      }}
      className={`min-h-9 rounded-full px-4 text-sm font-semibold transition ${view === v ? "bg-[#d1a64a] text-[#212842]" : night ? "hover:bg-[#fffaef]/10" : "hover:bg-[#f4ead3]"}`}
      data-testid={`view-${v}`}
    >
      {label}
    </button>
  );
  return (
    <div className="relative mt-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="font-display text-xl first-letter:uppercase" aria-live="polite">
          {byMonth ? text(day.key, { month: "long", year: "numeric" }) : week.label}
        </p>
        <div className="flex items-center gap-2">
          <div role="group" aria-label={labels.view} className={`flex rounded-full border p-0.5 ${night ? "border-[#fffaef]/20" : "border-border"}`}>
            {viewBtn("week", labels.week)}
            {viewBtn("month", labels.month)}
          </div>
          <button type="button" className={navBtn} onClick={() => go(i - 1)} disabled={i === 0} aria-label={byMonth ? labels.prevMonth : labels.prev}>
            ←
          </button>
          <button type="button" className={navBtn} onClick={() => go(i + 1)} disabled={i === last} aria-label={byMonth ? labels.nextMonth : labels.next}>
            →
          </button>
        </div>
      </div>
      {byMonth ? (
        <div data-testid="month-view">
          <ul aria-hidden="true" className="grid grid-cols-7 gap-1 pb-2 text-center text-[0.7rem] font-semibold tracking-wider uppercase sm:gap-2">
            {/* 2024-01-01 was a Monday. */}
            {Array.from({ length: 7 }, (_, n) => (
              <li key={n}>
                <span className="text-[#d1a64a]">{text(`2024-01-0${n + 1}`, { weekday: "short" })}</span>
              </li>
            ))}
          </ul>
          <ul className="grid grid-cols-7 gap-1 sm:gap-2">
            {monthCells(monthOf(day)).map((key, n) => {
              if (!key) return <li key={`lead-${n}`} aria-hidden="true" />;
              const index = days.findIndex((d) => d.key === key);
              const d = days[index];
              const chosen = d?.slots.some((s) => picked.some((p) => p.sessionId === s.sessionId));
              return (
                <li key={key}>
                  <button
                    type="button"
                    disabled={!d?.slots.length}
                    aria-pressed={index === at && !!d?.slots.length}
                    aria-label={`${text(key, { weekday: "long", day: "numeric", month: "long" })}: ${d?.slots.length ? d.slots.map((s) => `${s.time} ${s.bandLabel}`).join(", ") : labels.closed}`}
                    onClick={() => setAt(index)}
                    className={`flex min-h-14 w-full flex-col items-center justify-center gap-1.5 rounded-xl border text-base font-semibold tabular-nums transition disabled:border-transparent disabled:opacity-35 sm:min-h-16 ${
                      index === at && d?.slots.length
                        ? "border-2 border-[#d1a64a]"
                        : night
                          ? "border-[#fffaef]/15 enabled:hover:bg-[#fffaef]/10"
                          : "border-border enabled:hover:bg-[#f4ead3]"
                    } ${chosen ? "bg-[#d1a64a] text-[#212842]" : d?.slots.length ? (night ? "bg-[#fffaef]/5" : "bg-[#fffaef]") : ""}`}
                    data-testid={`day-${key}`}
                  >
                    {Number(key.slice(8))}
                    <span aria-hidden="true" className="flex h-1.5 gap-1">
                      {d?.slots.map((s) => (
                        <span key={s.sessionId} className={`size-1.5 rounded-full ${chosen ? "bg-[#212842]" : (DOT[s.band] ?? DOT.available)}`} />
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {day.slots.length ? (
            <div className={`mt-4 rounded-2xl border p-4 ${night ? "border-[#fffaef]/15 bg-[#fffaef]/5" : "border-border bg-[#fffaef]"}`} data-testid="month-day">
              <p className="mb-3 font-semibold first-letter:uppercase" aria-live="polite">
                {text(day.key, { weekday: "long", day: "numeric", month: "long" })}
              </p>
              {times(day, "grid grid-cols-2 gap-2 sm:grid-cols-4")}
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="relative -mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-2 md:grid md:grid-cols-7 md:overflow-visible">
          {week.days.map((d) => {
            const closed = d.slots.length === 0;
            return (
              <li
                key={d.key}
                className={`min-w-[8.5rem] snap-start rounded-2xl border p-3 md:min-w-0 ${closed ? (night ? "border-dashed border-[#fffaef]/10" : "border-dashed border-border") : night ? "border-[#fffaef]/15 bg-[#fffaef]/5" : "border-border bg-[#fffaef]"}`}
              >
                <div className={`flex items-baseline justify-between gap-2 ${closed ? "opacity-50" : ""}`}>
                  <span className="text-[0.7rem] font-semibold tracking-[0.2em] text-[#d1a64a] uppercase">{d.weekday}</span>
                  <span className="text-xs text-muted-foreground">{d.month}</span>
                </div>
                <p className={`font-display text-3xl leading-tight ${closed ? "opacity-50" : ""}`}>{d.day}</p>
                {closed ? (
                  <p className="mt-3 text-xs text-muted-foreground">{labels.closed}</p>
                ) : (
                  times(d, "mt-3 space-y-1.5")
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pick && picked.length ? (
        <div
          className="site-on-dark sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-[#212842] p-3 pl-4 text-[#fffaef] shadow-[0_16px_40px_-16px_rgb(33_40_66/0.6)]"
          data-testid="pick-bar"
        >
          <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {picked.map((p) => (
              <li key={p.sessionId} className="rounded-full bg-[#fffaef]/10 px-3 py-1 text-xs font-medium tabular-nums first-letter:uppercase">
                {p.label}
              </li>
            ))}
          </ul>
          {atMax ? (
            <p role="status" className="text-xs text-[#fffaef]/80">
              {pick.limit}
            </p>
          ) : null}
          <button type="button" onClick={() => setPicked([])} className="text-sm text-[#fffaef]/70 underline-offset-4 hover:text-[#fffaef] hover:underline">
            {pick.clear}
          </button>
          <a href={continueHref(picked)} className="site-gold inline-flex items-center gap-2 rounded-full py-1.5 pr-1.5 pl-5 text-sm font-semibold text-[#212842]" data-testid="pick-continue">
            {pick.continue[Math.min(picked.length, pick.continue.length) - 1]}
            <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-[#212842] text-[#fffaef]">
              →
            </span>
          </a>
        </div>
      ) : null}
    </div>
  );
}
