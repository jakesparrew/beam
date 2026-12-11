/**
 * How a booking looks in the customer portal (owner review, December 2026: "bookings and events
 * should be labelled so you see the difference"): one icon, colour and label per kind, the
 * event's own category ("Lecture", "Webinar") instead of "Event", and its picture when it has one.
 */
import type { LocalizedText } from "@beam/core/i18n";
import { NavIcon, cn } from "@beam/ui";

type Look = { kind: "day" | "night" | "event"; eventCategory: string | null; isOnline: boolean; categoryLabel?: LocalizedText | null };

/** A category name in one language, else the Dutch one, else any. */
export const labelIn = (label: LocalizedText | null | undefined, locale: string): string | null =>
  (label?.[locale as keyof LocalizedText] || label?.["nl-BE"] || Object.values(label ?? {}).find(Boolean)) ?? null;

const TONE = {
  day: { panel: "bg-[radial-gradient(circle_at_25%_20%,#fff6dc_0%,#f3d98e_55%,#e2b75a_100%)]", chip: "bg-[#fdf3d7] text-[#7a5410]", icon: "sun" },
  night: { panel: "bg-[radial-gradient(circle_at_70%_25%,#3a4372_0%,#212842_55%,#141829_100%)]", chip: "bg-[#e5e8f4] text-[#212842]", icon: "moon" },
  event: { panel: "bg-[radial-gradient(circle_at_30%_25%,#5b3f6e_0%,#2f2448_55%,#1b1730_100%)]", chip: "bg-[#efe6f6] text-[#4b2c63]", icon: "sparkles" },
} as const;

export function bookingLook(b: Look, tr: (key: string) => string, locale: string) {
  const tone = TONE[b.kind];
  return {
    label: labelIn(b.categoryLabel, locale) ?? (b.kind === "event" && b.eventCategory ? tr(`booking.eventCategory.${b.eventCategory}`) : tr(`booking.kind.${b.kind}`)),
    icon: b.isOnline ? "video" : tone.icon,
    panel: tone.panel,
    chip: tone.chip,
  };
}

/** The small coloured label with its icon ("☀ Day session", "🎥 Webinar"). */
export function KindChip({ look, className }: { look: ReturnType<typeof bookingLook>; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", look.chip, className)} data-testid="booking-kind">
      <NavIcon icon={look.icon} className="size-3.5" />
      {look.label}
    </span>
  );
}

/** The picture of the session, or a panel in the kind's colours with its icon. */
export function KindArt({ look, imageUrl, className }: { look: ReturnType<typeof bookingLook>; imageUrl: string | null; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden", className)} aria-hidden="true">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- session artwork from /api/public/files
        <img src={imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <div className={cn("absolute inset-0 grid place-items-center", look.panel)}>
          <NavIcon icon={look.icon} className={cn("size-12", look.icon === "sun" ? "text-white/80" : "text-[#d1a64a]/80")} />
        </div>
      )}
    </div>
  );
}
