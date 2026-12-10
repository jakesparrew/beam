/**
 * The filters of a newsletter's Audience step (owner's review, December 2026): what staff know
 * about current customers, each as one select. The chosen options together are one audience rule
 * (`filterRule`, all must match), and a saved rule made this way opens as the same filters again
 * (`filtersOf`). Texts: `email.campaigns.filters.<filter>.<option>`.
 */
import type { SegmentRule } from "@beam/core/crm";
import { LOCALES } from "@beam/core/i18n";

type FieldRule = Extract<SegmentRule, { type: "field" }>;
const field = (name: string, cmp: FieldRule["cmp"], value?: unknown): SegmentRule => ({ type: "field", field: name, cmp, ...(value === undefined ? {} : { value }) });
const mail = (kind: "email.opened" | "email.clicked", negate = false): SegmentRule => ({ type: "event", kind, withinDays: 90, ...(negate ? { negate } : {}) });
const seen = (kind: Extract<SegmentRule, { type: "event" }>["kind"], withinDays: number): SegmentRule => ({ type: "event", kind, withinDays });

export const AUDIENCE_FILTERS = {
  language: Object.fromEntries(LOCALES.map((l) => [l, [field("locale", "eq", l)]])),
  member: { yes: [field("is_member", "is_true")], no: [field("is_member", "is_false")] },
  last_visit: {
    month: [field("last_visit_at", "within_last_days", 30)],
    quarter: [field("last_visit_at", "within_last_days", 90)],
    lapsed: [field("last_visit_at", "more_than_days_ago", 60)],
    long: [field("last_visit_at", "more_than_days_ago", 180)],
    never: [field("visits", "eq", 0)],
  },
  visits: { one: [field("visits", "eq", 1)], few: [field("visits", "between", [2, 5])], many: [field("visits", "gt", 5)] },
  upcoming: { yes: [field("has_future_booking", "is_true")], no: [field("has_future_booking", "is_false")] },
  credits: {
    any: [{ op: "or", rules: [field("credits_day_remaining", "gt", 0), field("credits_night_remaining", "gt", 0)] }],
    day: [field("credits_day_remaining", "gt", 0)],
    night: [field("credits_night_remaining", "gt", 0)],
    none: [field("credits_day_remaining", "eq", 0), field("credits_night_remaining", "eq", 0)],
  },
  spent: { some: [field("revenue_cents", "gte", 10_000)], more: [field("revenue_cents", "gte", 50_000)], most: [field("revenue_cents", "gte", 100_000)] },
  events: { yes: [field("events_attended", "gt", 0)], no: [field("events_attended", "eq", 0)] },
  webinars: { watched: [seen("webinar.attended", 365)], missed: [seen("webinar.no_show", 90)], registered: [seen("webinar.registered", 365)] },
  engaged: { clicked: [mail("email.clicked")], opened: [mail("email.opened")], quiet: [mail("email.opened", true)] },
} satisfies Record<string, Record<string, SegmentRule[]>>;

/** `tag` holds a tag key; its options come from the database. */
export type AudienceFilterKey = keyof typeof AUDIENCE_FILTERS | "tag";
export type AudienceFilters = Partial<Record<AudienceFilterKey, string>>;
export const AUDIENCE_FILTER_KEYS = [...Object.keys(AUDIENCE_FILTERS), "tag"] as AudienceFilterKey[];

/** One click fills in the filters. */
export const AUDIENCE_PRESETS = {
  everyone: {},
  members: { member: "yes" },
  lapsed: { last_visit: "lapsed", upcoming: "no" },
  leads: { last_visit: "never", upcoming: "no" },
  credits: { credits: "any" },
  events: { events: "yes" },
} as const satisfies Record<string, AudienceFilters>;

const rulesOf = (key: AudienceFilterKey, option: string): SegmentRule[] =>
  key === "tag" ? [{ type: "tag", tagKey: option, has: true }] : ((AUDIENCE_FILTERS[key] as Record<string, SegmentRule[]>)[option] ?? []);

export function filterRule(filters: AudienceFilters): SegmentRule {
  return { op: "and", rules: AUDIENCE_FILTER_KEYS.flatMap((key) => (filters[key] ? rulesOf(key, filters[key]) : [])) };
}

/** The same text for the same rule, whatever order the database returns the keys in. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** The filters that make up `rule`, or null when it was built another way. */
export function filtersOf(rule: unknown): AudienceFilters | null {
  const group = rule as { op?: string; rules?: SegmentRule[] } | null;
  if (group?.op !== "and" || !Array.isArray(group.rules)) return null;
  const left = new Set(group.rules.map(canonical));
  const filters: AudienceFilters = {};
  for (const r of group.rules) if ("type" in r && r.type === "tag" && r.has) filters.tag ??= r.tagKey;
  for (const key of AUDIENCE_FILTER_KEYS) {
    if (key === "tag") continue;
    // The option with the most rules first, so "none left" wins over a part of it.
    const options = Object.entries(AUDIENCE_FILTERS[key] as Record<string, SegmentRule[]>).sort(([, a], [, b]) => b.length - a.length);
    const hit = options.find(([, rules]) => rules.every((r) => left.has(canonical(r))));
    if (hit) filters[key] = hit[0];
  }
  return canonical(filterRule(filters)) === canonical(rule) ? filters : null;
}
