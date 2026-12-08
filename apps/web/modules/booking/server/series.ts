/** What a new weekly time or an extra session starts from: the planning that already exists. */
import { LOCALES, t, type LocalizedText } from "@beam/core/i18n";
import type { SessionKind } from "@beam/core/booking";
import type { TemplateRow } from "../queries/schedule";

export type SeriesDefaults = {
  name: LocalizedText;
  description: LocalizedText;
  startTime: string;
  durationMinutes: number;
  capacity: number;
  creditKind: "day" | "night" | "";
  creditCost: number;
  productId: string;
  isMemberOnly: boolean;
  location: string;
};

const FALLBACK: Record<SessionKind, Pick<SeriesDefaults, "startTime" | "durationMinutes" | "capacity" | "creditKind">> = {
  day: { startTime: "10:00", durationMinutes: 120, capacity: 12, creditKind: "day" },
  night: { startTime: "20:00", durationMinutes: 720, capacity: 8, creditKind: "night" },
  event: { startTime: "19:00", durationMinutes: 120, capacity: 20, creditKind: "" },
};

/** The values of one weekly time as the form shows them. */
export function seriesValues(row: TemplateRow): SeriesDefaults {
  return {
    name: row.name,
    description: row.description ?? {},
    startTime: row.startTime.slice(0, 5),
    durationMinutes: row.durationMinutes,
    capacity: (row.kind === "night" ? row.capacityBeds : row.capacitySeats) ?? 0,
    creditKind: row.creditKind ?? "",
    creditCost: row.creditCost,
    productId: row.productId ?? "",
    isMemberOnly: row.isMemberOnly,
    location: row.location ?? "",
  };
}

/**
 * Per kind, the first time already in the planning (`listTemplates` puts active ones first), so
 * staff only choose days, hours and places: the name, the price and the room come along.
 */
export function seriesDefaults(templates: readonly TemplateRow[]): Record<SessionKind, SeriesDefaults> {
  const of = (kind: SessionKind): SeriesDefaults => {
    const row = templates.find((x) => x.kind === kind);
    return row
      ? seriesValues(row)
      : { ...FALLBACK[kind], name: Object.fromEntries(LOCALES.map((l) => [l, t(l, `booking.kind.${kind}`)])), description: {}, creditCost: 1, productId: "", isMemberOnly: false, location: "" };
  };
  return { day: of("day"), night: of("night"), event: of("event") };
}
