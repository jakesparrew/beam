"use server";
/**
 * booking server actions, area `wellbeing`: a guest saves a check-in (energy, sleep, calm, mood
 * on 1-5 and an optional note) before or after one of their own visits, or once a day. Saving the
 * same moment again updates it. A guest also ticks a daily habit off (or on again) for today.
 * Not audited: it is the guest's own self-reported wellbeing.
 */
import { z } from "zod";
import { addDays, brusselsDate, habitsForDay } from "@beam/core/booking";
import { ForbiddenError } from "@beam/core/errors";
import { bookings, habitTicks, sessions, wellbeingCheckins } from "@beam/db/schema";
import { action } from "@/lib/action";
import { and, ConflictError, eq, NotFoundError, sql } from "@/lib/ctx";
import { getSetting } from "@/lib/settings";
import { sessionDatesFor } from "../api/habits";

const Score = z.coerce.number().int().min(1).max(5);

const SaveCheckinInput = z.object({
  moment: z.enum(["before", "after", "daily"]),
  bookingId: z.uuid().optional(),
  energy: Score,
  sleep: Score.optional(),
  calm: Score,
  mood: Score,
  note: z.string().trim().max(500).optional(),
});

export const saveCheckin = action(
  { name: "booking.save_checkin", audience: "customer", input: SaveCheckinInput, audit: false },
  async (ctx, input): Promise<{ id: string }> => {
    if (ctx.actor.kind !== "customer") throw new ForbiddenError("forbidden: customer");
    const personId = ctx.actor.personId;
    let onDate = brusselsDate(ctx.now);
    let bookingId: string | null = null;
    if (input.moment !== "daily") {
      if (!input.bookingId) throw new NotFoundError("booking_not_found");
      const [b] = await ctx.tx
        .select({ id: bookings.id, startsAt: sessions.startsAt })
        .from(bookings)
        .innerJoin(sessions, eq(sessions.id, bookings.sessionId))
        .where(and(eq(bookings.id, input.bookingId), eq(bookings.personId, personId)));
      if (!b) throw new NotFoundError("booking_not_found");
      bookingId = b.id;
      onDate = brusselsDate(b.startsAt);
    }
    const values = {
      personId,
      bookingId,
      moment: input.moment,
      onDate,
      energy: input.energy,
      sleep: input.sleep ?? null,
      calm: input.calm,
      mood: input.mood,
      note: input.note || null,
    };
    const scores = { energy: values.energy, sleep: values.sleep, calm: values.calm, mood: values.mood, note: values.note, updatedAt: ctx.now };
    const [row] =
      bookingId === null
        ? await ctx.tx
            .insert(wellbeingCheckins)
            .values(values)
            .onConflictDoUpdate({ target: [wellbeingCheckins.personId, wellbeingCheckins.onDate], targetWhere: sql`${wellbeingCheckins.moment} = 'daily'`, set: scores })
            .returning({ id: wellbeingCheckins.id })
        : await ctx.tx
            .insert(wellbeingCheckins)
            .values(values)
            .onConflictDoUpdate({ target: [wellbeingCheckins.bookingId, wellbeingCheckins.moment], targetWhere: sql`${wellbeingCheckins.bookingId} is not null`, set: scores })
            .returning({ id: wellbeingCheckins.id });
    return { id: row!.id };
  },
);

const ToggleHabitInput = z.object({
  habitKey: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  /** The day the card shows; only today (Brussels) can change. */
  onDate: z.iso.date(),
  done: z.boolean(),
});

/** Ticks a habit off (`done: true`) or on again for today, for the signed-in guest. Idempotent. */
export const toggleHabit = action(
  { name: "booking.toggle_habit", audience: "customer", input: ToggleHabitInput, audit: false, rateLimit: (_i, { ip }) => ({ route: "api", ip }) },
  async (ctx, input): Promise<{ done: boolean }> => {
    if (ctx.actor.kind !== "customer") throw new ForbiddenError("forbidden: customer");
    const personId = ctx.actor.personId;
    const today = brusselsDate(ctx.now);
    if (input.onDate !== today) throw new ConflictError("habit_day_closed");
    const { habits } = await getSetting(ctx.tx, "daily_habits");
    const sessionDates = await sessionDatesFor(ctx.tx, personId, addDays(today, -1), today);
    if (!habitsForDay(habits, today, sessionDates).some((h) => h.key === input.habitKey)) throw new NotFoundError("habit_not_found");
    const where = and(eq(habitTicks.personId, personId), eq(habitTicks.onDate, today), eq(habitTicks.habitKey, input.habitKey));
    if (input.done) await ctx.tx.insert(habitTicks).values({ personId, onDate: today, habitKey: input.habitKey }).onConflictDoNothing();
    else await ctx.tx.delete(habitTicks).where(where);
    return { done: input.done };
  },
);
