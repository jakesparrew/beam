/**
 * Public seat bands (rule 30): "Available", "Almost full" (3 or fewer bookable; the public never
 * sees a count) and "Full" (`bookable = 0` or `reason = 'full'`). Booking's `availabilityBand`
 * uses the same threshold; `availability.test.ts` pins it.
 */
import type { AvailabilityBand } from "./types";

export const FEW_SEATS_THRESHOLD = 3;

export function bandFor(availability: { bookable: number; capacity: number; reason: string }): AvailabilityBand {
  const { bookable, reason } = availability;
  if (reason === "full" || bookable <= 0) return "full";
  return bookable <= FEW_SEATS_THRESHOLD ? "few" : "available";
}
