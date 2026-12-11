/**
 * booking settings and flags (booking spec 3.0, 3.0b and decision 13; 02-data-model 5.4 and 5.5).
 * Facade read by `pnpm gen:indexes`: every `key` is a literal. The schemas and defaults live in
 * `@beam/core/booking` (`rules.ts`); staff edit both settings only through platform's
 * `updateSetting` action at `/admin/sessions/rules`.
 */
import { BookingRules, BusinessHours, DailyHabits, DEFAULT_BOOKING_RULES, DEFAULT_BUSINESS_HOURS, DEFAULT_DAILY_HABITS } from "@beam/core/booking";
import { z } from "zod";
import { LocalizedTextSchema } from "@beam/core/i18n";
import { defineSetting } from "@/lib/settings";

/** Event categories staff added by typing (owner review, December 2026), shown as chips. */
export const EventCategories = z.array(z.object({ key: z.string().regex(/^[a-z0-9-]{1,40}$/), label: LocalizedTextSchema })).max(40);

export const settings = [
  defineSetting({
    key: "booking_rules",
    schema: BookingRules,
    default: DEFAULT_BOOKING_RULES,
    description: "Cancellation windows, no-show marking, reminders, waitlist, check-in and pay-at-desk rules",
  }),
  defineSetting({
    key: "business_hours",
    schema: BusinessHours,
    default: DEFAULT_BUSINESS_HOURS,
    description: "Public opening hours per weekday (special hours are session exceptions)",
  }),
  defineSetting({
    key: "daily_habits",
    schema: DailyHabits,
    default: DEFAULT_DAILY_HABITS,
    description:
      "The daily routine on the portal's Today card: per habit a key, an icon (drop, breath, leaf, bath, moon, sun), a title and a second line in nl-BE, fr-BE and en, and when it shows (daily, or around_session: the day of a session and the day after)",
  }),
  defineSetting({
    key: "event_categories",
    schema: EventCategories,
    default: [],
    description: "Event categories staff added themselves: a key and a name in nl-BE, fr-BE and en. The built-in categories (lecture, webinar, ...) stay in the event_category enum",
  }),
] as const;

export const flags = [
  { key: "ff_booking_lead_priority", description: "Lead Magnet access windows on events (R2)" },
  { key: "ff_booking_ticket_types", description: "Several ticket types per event (R2)" },
] as const;
