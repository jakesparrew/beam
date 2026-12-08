"use server";
/** The pop-ups of the back-office: each action renders the same card as the card's own page. */
import type { ReactElement } from "react";
import { z } from "zod";
import { ForbiddenError } from "@beam/core/errors";
import { action } from "@/lib/action";
import { BookingDetail } from "../ui/booking-detail";
import { ClosePeriodCard, DayCard } from "../ui/day-card";
import { SeriesCard } from "../ui/series-card";

export const loadBookingCard = action(
  { name: "booking.load_card", audience: "staff", permission: "bookings.read", input: z.object({ bookingId: z.uuid() }), audit: false },
  async (ctx, input): Promise<ReactElement> => {
    if (ctx.actor.kind !== "staff") throw new ForbiddenError("forbidden: staff");
    return BookingDetail({ db: ctx.tx, actor: ctx.actor, bookingId: input.bookingId, now: ctx.now });
  },
);

/** One day of the planning; without a date the form that closes a period. */
export const loadDayCard = action(
  { name: "booking.load_day_card", audience: "staff", permission: "bookings.read", input: z.object({ onDate: z.iso.date().nullable() }), audit: false },
  async (ctx, input): Promise<ReactElement> => {
    if (ctx.actor.kind !== "staff") throw new ForbiddenError("forbidden: staff");
    return input.onDate ? DayCard({ db: ctx.tx, actor: ctx.actor, onDate: input.onDate, now: ctx.now }) : ClosePeriodCard({ now: ctx.now });
  },
);

/** One time of the weekly planning, or a new one (on `weekday`). */
export const loadSeriesCard = action(
  { name: "booking.load_series_card", audience: "staff", permission: "settings.write", input: z.object({ id: z.uuid().optional(), weekday: z.number().int().min(1).max(7).nullish() }), audit: false },
  async (ctx, input): Promise<ReactElement> => SeriesCard({ db: ctx.tx, id: input.id ?? null, weekday: input.weekday ?? null, now: ctx.now }),
);
