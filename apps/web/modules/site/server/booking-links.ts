/**
 * The ready-made "Book" links (`/admin/site/booking-links` and platform's Claude connector): the
 * public booking flow with `utm_*` tracking, so a booking is attributed to its channel. Nothing is
 * stored; a link is only an address.
 */
import { URL_SEGMENT, type Locale } from "@beam/core/i18n";
import { appUrl } from "@/lib/auth";

/** One channel: its UTM source and medium. */
export const BOOKING_LINK_CHANNELS = [
  { key: "google", source: "google", medium: "business_profile" },
  { key: "instagram", source: "instagram", medium: "social" },
  { key: "facebook", source: "facebook", medium: "social" },
  { key: "newsletter", source: "newsletter", medium: "email" },
] as const;

export function bookingLink(channel: { source: string; medium: string }, opts: { campaign?: string | undefined; locale?: Locale | undefined } = {}): string {
  const query = new URLSearchParams({ utm_source: channel.source, utm_medium: channel.medium, utm_campaign: opts.campaign ?? "book_button" });
  return appUrl(`/${URL_SEGMENT[opts.locale ?? "nl-BE"]}/book?${query.toString()}`);
}
