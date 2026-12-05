import { describe, expect, it } from "vitest";
import { DailyHabits, DEFAULT_DAILY_HABITS, habitDay, habitsForDay, weekStart, type HabitTicks } from "./habits";

const H = DEFAULT_DAILY_HABITS.habits;
const DAILY = H.filter((h) => h.when === "daily").map((h) => h.key);
const ALL = H.map((h) => h.key);
const none = new Set<string>();

/** Ticks with every given key on each date. */
const ticks = (days: Record<string, string[]>): HabitTicks => new Map(Object.entries(days).map(([d, ks]) => [d, new Set(ks)]));

describe("daily habits", () => {
  it("the default set validates in all three locales and the schema refuses duplicates", () => {
    expect(DailyHabits.safeParse(DEFAULT_DAILY_HABITS).success).toBe(true);
    expect(DailyHabits.safeParse({ habits: [H[0], H[0]] }).success).toBe(false);
    expect(DailyHabits.safeParse({ habits: [{ ...H[0]!, title: { en: "Water" } }] }).success).toBe(false);
  });

  it("the salt bath shows on a session day and the day after only", () => {
    const sessions = new Set(["2026-11-24"]);
    expect(habitsForDay(H, "2026-11-23", sessions).map((h) => h.key)).toEqual(DAILY);
    expect(habitsForDay(H, "2026-11-24", sessions).map((h) => h.key)).toEqual(ALL);
    expect(habitsForDay(H, "2026-11-25", sessions).map((h) => h.key)).toEqual(ALL);
    expect(habitsForDay(H, "2026-11-26", sessions).map((h) => h.key)).toEqual(DAILY);
  });

  it("counts done items and builds the Monday-Sunday strip", () => {
    // Wed 25 Nov 2026, 10:00 Brussels.
    const day = habitDay({ now: new Date("2026-11-25T09:00:00Z"), habits: H, sessionDates: none, ticks: ticks({ "2026-11-23": DAILY, "2026-11-24": DAILY, "2026-11-25": ["water"] }) });
    expect(day.today).toBe("2026-11-25");
    expect([day.done, day.total]).toEqual([1, 4]);
    expect(day.week.map((d) => d.onDate)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
    expect(day.week.map((d) => d.complete)).toEqual([true, true, false, false, false, false, false]);
    expect(day.week.map((d) => d.isToday)).toEqual([false, false, true, false, false, false, false]);
    expect(day.week.filter((d) => d.isFuture)).toHaveLength(4);
    expect([day.streakBefore, day.streak]).toEqual([2, 2]);
  });

  it("a day near a session is complete only with the salt bath ticked too", () => {
    const sessions = new Set(["2026-11-23"]);
    const t = ticks({ "2026-11-23": DAILY, "2026-11-24": ALL });
    const day = habitDay({ now: new Date("2026-11-25T09:00:00Z"), habits: H, sessionDates: sessions, ticks: t });
    expect(day.week.slice(0, 2).map((d) => d.complete)).toEqual([false, true]);
    expect(day.streakBefore).toBe(1);
    expect(day.total).toBe(4);
  });

  it("the streak runs up to yesterday while today is open, and includes today once complete", () => {
    const past = { "2026-11-20": DAILY, "2026-11-21": DAILY, "2026-11-22": DAILY, "2026-11-23": DAILY, "2026-11-24": DAILY };
    const now = new Date("2026-11-25T20:00:00Z");
    expect(habitDay({ now, habits: H, sessionDates: none, ticks: ticks(past) }).streak).toBe(5);
    expect(habitDay({ now, habits: H, sessionDates: none, ticks: ticks({ ...past, "2026-11-25": DAILY }) }).streak).toBe(6);
    // A gap breaks it.
    expect(habitDay({ now, habits: H, sessionDates: none, ticks: ticks({ ...past, "2026-11-22": ["water"] }) }).streak).toBe(2);
    // Nothing yesterday: 0, and today alone makes 1.
    expect(habitDay({ now, habits: H, sessionDates: none, ticks: ticks({ "2026-11-25": DAILY }) }).streak).toBe(1);
  });

  it("follows the Brussels day at midnight, not UTC", () => {
    // 23:30 UTC on Tue 24 Nov is 00:30 Wed 25 Nov in Brussels (CET).
    const t = ticks({ "2026-11-24": DAILY });
    const day = habitDay({ now: new Date("2026-11-24T23:30:00Z"), habits: H, sessionDates: none, ticks: t });
    expect(day.today).toBe("2026-11-25");
    expect(day.done).toBe(0);
    expect(day.streak).toBe(1);
    // 22:59 UTC is still Tuesday 23:59 in Brussels.
    expect(habitDay({ now: new Date("2026-11-24T22:59:00Z"), habits: H, sessionDates: none, ticks: t }).today).toBe("2026-11-24");
  });

  it("keeps whole days across the DST changes", () => {
    // Summer time starts Sun 29 Mar 2026: 22:30 UTC that day is already Mon 30 Mar 00:30 (CEST).
    const spring = habitDay({
      now: new Date("2026-03-29T22:30:00Z"),
      habits: H,
      sessionDates: none,
      ticks: ticks({ "2026-03-27": DAILY, "2026-03-28": DAILY, "2026-03-29": DAILY }),
    });
    expect(spring.today).toBe("2026-03-30");
    expect(spring.week[0]!.onDate).toBe("2026-03-30");
    expect(spring.streak).toBe(3);
    // Winter time starts Sun 25 Oct 2026: 23:30 UTC on the 25th is Mon 26 Oct 00:30 (CET).
    const autumn = habitDay({ now: new Date("2026-10-25T23:30:00Z"), habits: H, sessionDates: none, ticks: ticks({ "2026-10-25": DAILY, "2026-10-24": DAILY }) });
    expect(autumn.today).toBe("2026-10-26");
    expect(autumn.streak).toBe(2);
    expect(weekStart("2026-10-25")).toBe("2026-10-19");
  });

  it("a day that shows nothing is never complete", () => {
    const onlySalt = H.filter((h) => h.when === "around_session");
    const day = habitDay({ now: new Date("2026-11-25T09:00:00Z"), habits: onlySalt, sessionDates: none, ticks: ticks({}) });
    expect([day.total, day.streak]).toEqual([0, 0]);
  });
});
