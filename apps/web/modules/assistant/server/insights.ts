/**
 * The figures behind the client profile's charts (owner, December 2026), all counted, none
 * estimated: how the client ranks among BEAM's customers on spending and visits, how often they
 * turn up, what they open and click, what they paid per month, and the activity charts. The deep
 * analysis stores this snapshot with its report, so an old report keeps its own charts.
 */
import type { DbOrTx } from "@/lib/ctx";
import { loadActivity, type ActivityData } from "./activity";

export type ProfileInsights = {
  /** Percentage of BEAM's customers this client is above; null without any spending or visit. */
  ranks: { spend: number | null; visits: number | null };
  attendance: { came: number; missed: number };
  /** Newsletters and automated mails only: BEAM does not track opens of booking mails. */
  reading: { sent: number; opened: number; clicked: number };
  /** Paid per Brussels month (YYYY-MM), the last twelve, oldest first. */
  spend: { month: string; cents: number }[];
  activity: ActivityData;
};

const PAID = new Set(["paid", "partially_refunded"]);
const monthOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels", year: "numeric", month: "2-digit" }).format(d);

/** What was paid per month for the twelve months up to `now`'s (an order counts in full, also when partly refunded). */
export function spendByMonth(orders: readonly { status: string; paidAt: Date | null; totalCents: number }[], now: Date): ProfileInsights["spend"] {
  const [y, m] = monthOf(now).split("-").map(Number) as [number, number];
  const months = Array.from({ length: 12 }, (_, i) => ({ month: new Date(Date.UTC(y, m - 12 + i, 15)).toISOString().slice(0, 7), cents: 0 }));
  const byMonth = new Map(months.map((x) => [x.month, x]));
  for (const o of orders) {
    const hit = PAID.has(o.status) && o.paidAt ? byMonth.get(monthOf(o.paidAt)) : undefined;
    if (hit) hit.cents += o.totalCents;
  }
  return months;
}

export async function loadInsights(db: DbOrTx, personId: string, now: Date = new Date()): Promise<ProfileInsights> {
  // Loaded on use, like `behaviour.ts` (the facades import each other at module load).
  const [{ listPersonOrders }, { getPersonReading }, { getPersonRanks }] = await Promise.all([import("@/modules/commerce/api"), import("@/modules/email/api"), import("@/modules/ops/api")]);
  const [activity, orders, reading, ranks] = await Promise.all([loadActivity(db, personId, now), listPersonOrders(db, personId, { limit: 200 }), getPersonReading(db, personId), getPersonRanks(db, personId)]);
  return {
    ranks,
    attendance: { came: activity.totals.visits, missed: activity.totals.missed },
    reading: { sent: reading.sent, opened: reading.opened, clicked: reading.clicked },
    spend: spendByMonth(orders, now),
    activity,
  };
}
