"use client";
/**
 * A month calendar and the pickers built on it (owner review, December 2026: "the date selector
 * looks way too basic"). Dates are plain `YYYY-MM-DD` strings and times `HH:mm`, so nothing shifts
 * with the browser's time zone. Month and weekday names come from `Intl` in the given locale.
 */
import { useState, type ReactNode } from "react";
import { cn } from "./cn";
import { Popover, PopoverContent, PopoverTrigger } from "./components/popover";

const DAY = 86_400_000;
const utc = (iso: string) => new Date(`${iso}T12:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, days: number) => isoOf(new Date(utc(iso).getTime() + days * DAY));
const todayIso = () => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return p.slice(0, 10);
};

/** The six weeks (Monday first) shown for the month of `month` (`YYYY-MM`). */
function grid(month: string): string[] {
  const first = utc(`${month}-01`);
  const back = (first.getUTCDay() + 6) % 7;
  const start = addDays(`${month}-01`, -back);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

export type CalendarProps = {
  value: string | null;
  onChange: (date: string) => void;
  locale: string;
  /** Days before this one cannot be picked. */
  min?: string;
  labels: { previousMonth: string; nextMonth: string; today: string };
};

/** A month grid: arrows for the month, a "today" shortcut, Monday first. */
export function Calendar({ value, onChange, locale, min, labels }: CalendarProps) {
  const today = todayIso();
  const [month, setMonth] = useState((value ?? today).slice(0, 7));
  const days = grid(month);
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(utc(`${month}-01`));
  const weekdays = days.slice(0, 7).map((d) => new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(utc(d)).replace(".", ""));
  const arrow = "grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="grid w-full gap-2" data-slot="calendar">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={arrow} aria-label={labels.previousMonth} onClick={() => setMonth(shiftMonth(month, -1))}>
          <span aria-hidden>‹</span>
        </button>
        <p className="text-sm font-semibold first-letter:uppercase" aria-live="polite">
          {monthName}
        </p>
        <button type="button" className={arrow} aria-label={labels.nextMonth} onClick={() => setMonth(shiftMonth(month, 1))}>
          <span aria-hidden>›</span>
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center" role="grid">
        {weekdays.map((w) => (
          <span key={w} className="pb-1 text-[0.6875rem] font-medium text-muted-foreground uppercase">
            {w}
          </span>
        ))}
        {days.map((d) => {
          const outside = d.slice(0, 7) !== month;
          const disabled = !!min && d < min;
          const selected = d === value;
          return (
            <button
              key={d}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              aria-label={new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(utc(d))}
              onClick={() => onChange(d)}
              className={cn(
                "grid aspect-square place-items-center rounded-full text-[0.8125rem] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected ? "bg-primary font-semibold text-primary-foreground" : "hover:bg-muted",
                !selected && d === today && "font-semibold text-[#a0621e] ring-1 ring-[#d1a64a]",
                outside && !selected && "text-muted-foreground/60",
                disabled && "pointer-events-none opacity-30",
              )}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="justify-self-start rounded-full px-2 py-1 text-xs font-medium text-[#a0621e] hover:bg-muted"
        onClick={() => {
          setMonth(today.slice(0, 7));
          if (!min || today >= min) onChange(today);
        }}
      >
        {labels.today}
      </button>
    </div>
  );
}

/** A button (any content) that opens the calendar in a pop-over and closes it on a pick. */
export function DatePickerPopover({ children, triggerClassName, triggerLabel, ...props }: CalendarProps & { children: ReactNode; triggerClassName?: string; triggerLabel?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger type="button" className={triggerClassName} aria-label={triggerLabel}>
        {children}
      </PopoverTrigger>
      <PopoverContent className="w-72 rounded-2xl p-3">
        <Calendar
          {...props}
          onChange={(d) => {
            props.onChange(d);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

const TIMES = Array.from({ length: 36 }, (_, i) => `${String(Math.floor(i / 2) + 6).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/**
 * A date and a time in one field: the button shows "Saturday 19 December 2026 · 20:00" and opens
 * the calendar beside a column of half hours (06:00 to 23:30) with an exact-time box under it.
 * Submits `YYYY-MM-DDTHH:mm` under `name` (the `datetime-local` format), so forms keep working;
 * with `required` an empty value stops the step (StepForm checks it like any other field), and a
 * step review reads the shown text (`data-review-value`).
 */
export function DateTimeField({
  name,
  value,
  onChange,
  locale,
  min,
  placeholder,
  labels,
  id,
  required,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
  locale: string;
  min?: string;
  placeholder: string;
  labels: CalendarProps["labels"] & { time: string };
  id?: string;
  required?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const date = value.slice(0, 10) || null;
  const time = value.slice(11, 16) || "";
  const set = (d: string | null, t: string) => onChange(d ? `${d}T${t || "10:00"}` : "");
  const shown = date
    ? `${new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(utc(date))}${time ? ` · ${time}` : ""}`
    : placeholder;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative">
      {/* The submitted value; a text input (not hidden) so `required` takes part in validation. */}
      <input name={name} value={value} required={required} onChange={() => {}} tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0" />
      <PopoverTrigger
        id={id}
        type="button"
        data-slot="date-time-field"
        data-review-value={date ? shown : ""}
        className={cn(
          "flex h-11 w-full items-center gap-3 rounded-xl border border-input bg-background px-3 text-left text-sm shadow-xs transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          !date && "text-muted-foreground",
        )}
      >
        <svg aria-hidden viewBox="0 0 24 24" className="size-4 shrink-0 text-[#a0621e]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
        <span className="truncate first-letter:uppercase">{shown}</span>
      </PopoverTrigger>
      </div>
      <PopoverContent align="start" className="w-auto max-w-[calc(100vw-1rem)] rounded-2xl p-3">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="w-64">
            <Calendar value={date} onChange={(d) => set(d, time)} locale={locale} min={min} labels={labels} />
          </div>
          <div className="grid content-start gap-2 sm:w-32 sm:border-l sm:border-border sm:pl-3">
            <p className="text-xs font-medium text-muted-foreground">{labels.time}</p>
            <div className="grid max-h-56 grid-cols-3 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
              {TIMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={t === time}
                  onClick={() => {
                    set(date ?? todayIso(), t);
                    if (date) setOpen(false);
                  }}
                  className={cn(
                    "rounded-lg px-2 py-1.5 text-[0.8125rem] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    t === time ? "bg-primary font-semibold text-primary-foreground" : "bg-muted/60 hover:bg-muted",
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
            <input
              type="time"
              step={300}
              value={time}
              aria-label={labels.time}
              onChange={(e) => set(date ?? todayIso(), e.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm tabular-nums"
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
