/**
 * The guest's daily habits for the portal's "Today" card and the staff wellbeing profile: today's
 * list (the salt bath only on the day of a session and the day after), the done count, this
 * Monday-Sunday week and the streak. Read-only; `booking.toggle_habit` writes. The rules are the
 * pure `habitDay` of `@beam/core/booking`.
 */
import { addDays, brusselsDate, habitDay, STREAK_LOOKBACK_DAYS, type HabitDay } from "@beam/core/booking";
import { bookings, habitTicks, sessions } from "@beam/db/schema";
import { and, eq, gte, inArray, lte, sql, type DbOrTx } from "@/lib/ctx";
import { getSetting } from "@/lib/settings";

export type { HabitDay };

/** Booking states that count as a session for the salt-bath rule. */
const VISIT = ["reserved", "confirmed", "attended"] as const;

/** Brussels dates (from `fromOn` to `toOn`) on which the person has a day or night session. */
export async function sessionDatesFor(db: DbOrTx, personId: string, fromOn: string, toOn: string): Promise<Set<string>> {
  const onDate = sql<string>`(${sessions.startsAt} at time zone 'Europe/Brussels')::date::text`;
  const rows = await db
    .selectDistinct({ onDate })
    .from(bookings)
    .innerJoin(sessions, eq(sessions.id, bookings.sessionId))
    .where(
      and(
        eq(bookings.personId, personId),
        inArray(bookings.status, [...VISIT]),
        sql`${sessions.kind} in ('day', 'night')`,
        sql`${onDate} between ${fromOn} and ${toOn}`,
      ),
    );
  return new Set(rows.map((r) => r.onDate));
}

export async function getHabitDay(db: DbOrTx, personId: string, now: Date = new Date()): Promise<HabitDay> {
  const today = brusselsDate(now);
  const from = addDays(today, -STREAK_LOOKBACK_DAYS - 1);
  const { habits } = await getSetting(db, "daily_habits");
  const sessionDates = await sessionDatesFor(db, personId, from, today);
  const rows = await db
    .select({ onDate: habitTicks.onDate, habitKey: habitTicks.habitKey })
    .from(habitTicks)
    .where(and(eq(habitTicks.personId, personId), gte(habitTicks.onDate, from), lte(habitTicks.onDate, today)));
  const ticks = new Map<string, Set<string>>();
  for (const r of rows) ticks.set(r.onDate, (ticks.get(r.onDate) ?? new Set()).add(r.habitKey));
  return habitDay({ now, habits, sessionDates, ticks });
}
