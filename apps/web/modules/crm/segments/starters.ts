/**
 * Ready-made audiences on `/admin/segments` (owner review, December 2026): each opens the builder
 * filled in (`/admin/segments/new?start=<key>`), so staff see the rules, change them and save
 * their own. Texts: `crm.segments.starters.<key>`.
 */
import type { SegmentRule } from "@beam/core/crm";
import type { DbOrTx } from "@beam/db";
import { sql } from "@/lib/ctx";
import { rowsOf } from "@/lib/sensitive";
import { previewAudienceSql } from "./sql";

const is = (field: string, cmp: "is_true" | "is_false"): SegmentRule => ({ type: "field", field, cmp });
const num = (field: string, cmp: "eq" | "gt", value: number): SegmentRule => ({ type: "field", field, cmp, value });

export const SEGMENT_STARTERS = {
  newsletter: { op: "and", rules: [is("consent_newsletter", "is_true")] },
  members: { op: "and", rules: [is("is_member", "is_true")] },
  lapsed: { op: "and", rules: [{ type: "field", field: "last_visit_at", cmp: "more_than_days_ago", value: 60 }, is("has_future_booking", "is_false")] },
  leads: { op: "and", rules: [num("visits", "eq", 0), is("has_future_booking", "is_false")] },
  credits: { op: "or", rules: [num("credits_day_remaining", "gt", 0), num("credits_night_remaining", "gt", 0)] },
  events: { op: "and", rules: [num("events_attended", "gt", 0)] },
} as const satisfies Record<string, SegmentRule>;

export type SegmentStarter = keyof typeof SEGMENT_STARTERS;
export const STARTER_KEYS = Object.keys(SEGMENT_STARTERS) as SegmentStarter[];

/** How many people each ready-made audience holds now. */
export async function countStarters(db: DbOrTx, now: Date): Promise<Record<SegmentStarter, number>> {
  const counts = await Promise.all(
    STARTER_KEYS.map(async (key) => {
      const [row] = rowsOf<{ n: number | string }>(await db.execute(sql`select count(*)::int as n from (${previewAudienceSql(SEGMENT_STARTERS[key], [], now)}) a`));
      return [key, Number(row?.n ?? 0)] as const;
    }),
  );
  return Object.fromEntries(counts) as Record<SegmentStarter, number>;
}
