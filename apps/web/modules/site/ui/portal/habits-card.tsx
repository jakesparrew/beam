"use client";

/**
 * The "Today" card of the portal home: a small daily routine the guest ticks off. Header with the
 * date and "x of n done", the streak with a flame (hidden at 0), the Monday-Sunday strip and one
 * row per habit with a round check-off. Ticking is optimistic: the row changes at once and rolls
 * back when the action fails. The labels arrive translated from the server (`HabitsToday`).
 */
import { useState } from "react";

export type HabitIcon = "drop" | "breath" | "leaf" | "bath" | "moon" | "sun";

export type HabitsCardProps = {
  today: string;
  items: { key: string; icon: HabitIcon; title: string; detail: string; done: boolean }[];
  week: { onDate: string; letter: string; name: string; complete: boolean; isToday: boolean; isFuture: boolean }[];
  streakBefore: number;
  labels: {
    title: string;
    date: string;
    /** "x of n done" for x = 0..n. */
    progress: string[];
    /** The streak value for `streakBefore` and `streakBefore + 1` ("12 days"). */
    streak: [string, string];
    streakLabel: string;
    week: string;
    dayDone: string;
    dayToday: string;
    dayOpen: string;
    dayFuture: string;
    allDone: string;
    error: string;
  };
  toggle: (input: { habitKey: string; onDate: string; done: boolean }) => Promise<{ ok: boolean }>;
};

const PATHS: Record<HabitIcon, string> = {
  drop: "M12 3.5c3 3.6 5.5 6.8 5.5 9.8a5.5 5.5 0 0 1-11 0c0-3 2.5-6.2 5.5-9.8Z",
  breath: "M4 9h9.5a2.5 2.5 0 1 0-2.5-2.5M4 13h13a2.5 2.5 0 1 1-2.5 2.5M4 17h5",
  leaf: "M5 19c0-8 5-13 14-14-1 9-6 14-14 14Zm0 0 8-8",
  bath: "M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-2Zm2 0V6.5a2 2 0 0 1 3.7-1M7 19l-1 2m11-2 1 2",
  moon: "M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10Z",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
};

function Icon({ name }: { name: HabitIcon }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** A check that draws itself in when its parent `group` is checked. */
function Check({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`size-4 ${className}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path
        d="m5.5 12.5 4 4 9-9"
        pathLength={1}
        className="[stroke-dasharray:1] [stroke-dashoffset:1] group-aria-checked:[stroke-dashoffset:0] motion-safe:transition-[stroke-dashoffset] motion-safe:delay-75 motion-safe:duration-300 motion-safe:ease-out"
      />
    </svg>
  );
}

export function HabitsCard({ today, items, week, streakBefore, labels, toggle }: HabitsCardProps) {
  const [done, setDone] = useState(() => new Set(items.filter((i) => i.done).map((i) => i.key)));
  const [failed, setFailed] = useState(false);
  const count = items.filter((i) => done.has(i.key)).length;
  const allDone = items.length > 0 && count === items.length;
  const streak = streakBefore + (allDone ? 1 : 0);

  const set = (key: string, on: boolean) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  async function flip(key: string) {
    const on = !done.has(key);
    set(key, on);
    setFailed(false);
    const res = await toggle({ habitKey: key, onDate: today, done: on }).catch(() => ({ ok: false }));
    if (!res.ok) {
      set(key, !on);
      setFailed(true);
    }
  }

  return (
    <section
      aria-labelledby="habits-title"
      data-home-card="habits"
      className="grid gap-5 rounded-[1.5rem] bg-card p-5 shadow-[0_1px_2px_rgb(33_40_66/0.04),0_12px_32px_-18px_rgb(33_40_66/0.22)] sm:p-6"
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 id="habits-title" className="font-display text-2xl">
            {labels.title}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground" aria-live="polite">
            <span className="first-letter:uppercase inline-block">{labels.date}</span> · <span data-habits-progress>{labels.progress[count]}</span>
          </p>
        </div>
        {streak > 0 ? (
          <div className="text-right" data-habits-streak>
            <p className="flex items-center justify-end gap-1.5 text-xl font-semibold tabular-nums">
              <svg viewBox="0 0 24 24" className="size-4 text-[#d1a64a]" fill="currentColor" aria-hidden="true">
                <path d="M12 2.5c.8 3.4 5.5 5.6 5.5 10.6a5.5 5.5 0 0 1-11 0c0-2.7 1.6-4.4 2.7-5.4.2 2.1 1.2 3.2 2.4 3.7-.5-3-.5-5.9.4-8.9Z" />
              </svg>
              {labels.streak[allDone ? 1 : 0]}
            </p>
            <p className="text-xs text-muted-foreground">{labels.streakLabel}</p>
          </div>
        ) : null}
      </header>

      <ol className="grid grid-cols-7 gap-1.5" aria-label={labels.week}>
        {week.map((d) => {
          const complete = d.isToday ? allDone : d.complete;
          const state = complete ? labels.dayDone : d.isToday ? labels.dayToday : d.isFuture ? labels.dayFuture : labels.dayOpen;
          return (
            <li key={d.onDate} className="grid justify-items-center gap-1.5" data-day={d.onDate} data-complete={complete || undefined}>
              <span aria-hidden="true" className={`text-xs ${d.isToday ? "font-semibold text-[#212842]" : "text-muted-foreground"}`}>
                {d.letter}
              </span>
              <span
                aria-hidden="true"
                className={`grid size-9 place-items-center rounded-full motion-safe:transition-colors motion-safe:duration-300 sm:size-10 ${
                  complete ? "bg-[#d1a64a] text-white" : d.isFuture ? "bg-[#f4ead3]/60" : "bg-[#f4ead3]"
                } ${d.isToday ? "ring-2 ring-[#212842] ring-offset-2 ring-offset-card" : ""}`}
              >
                {complete ? (
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m5.5 12.5 4 4 9-9" />
                  </svg>
                ) : null}
              </span>
              <span className="sr-only">
                {d.name}: {state}
              </span>
            </li>
          );
        })}
      </ol>

      <ul className="-mx-2 grid gap-1">
        {items.map((h) => {
          const on = done.has(h.key);
          return (
            <li key={h.key}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={h.title}
                data-habit={h.key}
                onClick={() => void flip(h.key)}
                className="group flex w-full items-center gap-4 rounded-2xl p-2 text-left outline-none hover:bg-[#f6efdf]/70 focus-visible:ring-2 focus-visible:ring-[#d1a64a] focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-[#f4ead3] text-[#212842]">
                  <Icon name={h.icon} />
                </span>
                <span className="min-w-0 flex-1 group-aria-checked:opacity-55 motion-safe:transition-opacity motion-safe:duration-300">
                  <span className="block font-medium">{h.title}</span>
                  <span className="block text-sm text-muted-foreground">{h.detail}</span>
                </span>
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-full text-white ring-[1.5px] ring-[#212842]/25 group-hover:ring-[#d1a64a] group-active:scale-90 group-aria-checked:bg-[#d1a64a] group-aria-checked:ring-[#d1a64a] motion-safe:transition-[background-color,box-shadow,transform] motion-safe:duration-200"
                >
                  <Check />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {allDone ? (
        <p className="rounded-2xl bg-[#f4ead3]/70 px-4 py-3 text-center text-sm font-medium text-[#212842] motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500" role="status">
          {labels.allDone}
        </p>
      ) : null}
      {failed ? (
        <p className="text-sm text-[#a03d2a]" role="alert">
          {labels.error}
        </p>
      ) : null}
    </section>
  );
}
