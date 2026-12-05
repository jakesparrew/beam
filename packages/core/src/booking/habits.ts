/**
 * Daily habits (`settings.daily_habits`): a small routine a guest ticks off in the portal, with a
 * Monday-Sunday week strip and a streak. Pure: the caller passes the Brussels "now", the habit
 * list, the Brussels dates of the guest's sessions and the ticks per date.
 *
 * - A habit with `when: "around_session"` (the salt bath) shows only on the day of a session and
 *   the day after; the others show every day.
 * - A day is complete when it shows at least one habit and every habit it shows was ticked.
 * - The streak counts consecutive complete days up to today, or up to yesterday while today is
 *   still open (an open today never breaks it).
 */
import { z } from "zod";
import { completeLocalizedText } from "../i18n/localized-text";
import type { LocalizedText } from "../i18n/localized-text";
import { addDays, brusselsDate, isoWeekday } from "./schedule";

export const HABIT_ICONS = ["drop", "breath", "leaf", "bath", "moon", "sun"] as const;

export const Habit = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  icon: z.enum(HABIT_ICONS),
  title: completeLocalizedText(),
  detail: completeLocalizedText(),
  when: z.enum(["daily", "around_session"]),
});
export type Habit = z.infer<typeof Habit>;

export const DailyHabits = z.object({
  habits: z
    .array(Habit)
    .min(1)
    .max(8)
    .refine((hs) => new Set(hs.map((h) => h.key)).size === hs.length, "duplicate habit key"),
});
export type DailyHabits = z.infer<typeof DailyHabits>;

const text = (nl: string, fr: string, en: string): LocalizedText => ({ "nl-BE": nl, "fr-BE": fr, en });

export const DEFAULT_DAILY_HABITS: DailyHabits = {
  habits: [
    { key: "water", icon: "drop", title: text("Drink 2 liter water", "Buvez 2 litres d'eau", "Drink 2 litres of water"), detail: text("8 glazen", "8 verres", "8 glasses"), when: "daily" },
    {
      key: "rest",
      icon: "breath",
      title: text("20 minuten rust", "20 minutes de repos", "20 minutes of rest"),
      detail: text("Rust of meditatie, wanneer het jou past", "Repos ou méditation, quand cela vous convient", "Rest or meditation, whenever suits you"),
      when: "daily",
    },
    { key: "walk", icon: "leaf", title: text("Een wandeling buiten", "Une promenade dehors", "A walk outside"), detail: text("Frisse lucht en daglicht", "Air frais et lumière du jour", "Fresh air and daylight"), when: "daily" },
    {
      key: "salt_bath",
      icon: "bath",
      title: text("Een zoutbad", "Un bain de sel", "A salt bath"),
      detail: text("Op de dag van je sessie en de dag erna", "Le jour de votre séance et le lendemain", "On the day of your session and the day after"),
      when: "around_session",
    },
    {
      key: "screens_off",
      icon: "moon",
      title: text("Geen schermen het laatste uur", "Pas d'écrans la dernière heure", "No screens in the last hour"),
      detail: text("Voor je gaat slapen", "Avant de vous endormir", "Before you go to sleep"),
      when: "daily",
    },
  ],
};

/** Ticked habit keys per Brussels date. */
export type HabitTicks = ReadonlyMap<string, ReadonlySet<string>>;

/** The habits shown on a date: the daily ones, plus the session ones on a session day and the day after. */
export function habitsForDay(habits: readonly Habit[], onDate: string, sessionDates: ReadonlySet<string>): Habit[] {
  const nearSession = sessionDates.has(onDate) || sessionDates.has(addDays(onDate, -1));
  return habits.filter((h) => h.when === "daily" || nearSession);
}

export function isDayComplete(habits: readonly Habit[], onDate: string, sessionDates: ReadonlySet<string>, ticks: HabitTicks): boolean {
  const shown = habitsForDay(habits, onDate, sessionDates);
  const ticked = ticks.get(onDate);
  return shown.length > 0 && !!ticked && shown.every((h) => ticked.has(h.key));
}

/** The Monday of the week of a date. */
export const weekStart = (onDate: string): string => addDays(onDate, 1 - isoWeekday(onDate));

/** How far back the streak looks; callers load ticks and sessions for this window. */
export const STREAK_LOOKBACK_DAYS = 366;

/** Consecutive complete days ending yesterday (today is added by the caller once complete). */
export function streakUntilYesterday(today: string, habits: readonly Habit[], sessionDates: ReadonlySet<string>, ticks: HabitTicks): number {
  let n = 0;
  // ponytail: capped at the lookback window; a longer streak needs a stored counter.
  for (let d = addDays(today, -1); n < STREAK_LOOKBACK_DAYS && isDayComplete(habits, d, sessionDates, ticks); d = addDays(d, -1)) n++;
  return n;
}

export type HabitDayItem = { key: string; icon: Habit["icon"]; title: LocalizedText; detail: LocalizedText; done: boolean };
export type HabitWeekDay = { onDate: string; weekday: number; complete: boolean; isToday: boolean; isFuture: boolean };

export type HabitDay = {
  today: string;
  items: HabitDayItem[];
  done: number;
  total: number;
  week: HabitWeekDay[];
  /** Complete days up to yesterday; the streak shown is this plus one once today is complete. */
  streakBefore: number;
  streak: number;
};

/** Everything the "Today" card shows, for the Brussels day of `now`. */
export function habitDay(input: { now: Date; habits: readonly Habit[]; sessionDates: ReadonlySet<string>; ticks: HabitTicks }): HabitDay {
  const { habits, sessionDates, ticks } = input;
  const today = brusselsDate(input.now);
  const ticked = ticks.get(today);
  const items = habitsForDay(habits, today, sessionDates).map((h) => ({ key: h.key, icon: h.icon, title: h.title, detail: h.detail, done: !!ticked?.has(h.key) }));
  const done = items.filter((i) => i.done).length;
  const monday = weekStart(today);
  const week = Array.from({ length: 7 }, (_, i) => {
    const onDate = addDays(monday, i);
    return { onDate, weekday: i + 1, complete: onDate <= today && isDayComplete(habits, onDate, sessionDates, ticks), isToday: onDate === today, isFuture: onDate > today };
  });
  const streakBefore = streakUntilYesterday(today, habits, sessionDates, ticks);
  const todayComplete = items.length > 0 && done === items.length;
  return { today, items, done, total: items.length, week, streakBefore, streak: streakBefore + (todayComplete ? 1 : 0) };
}
