/**
 * ops cross-module api, area `reports` (ops spec 4.7): the totals platform's Claude connector
 * gives. Sums only, from the revenue and the capacity report; never a row about one customer.
 */
import { periodRange, type Period } from "@beam/core/ops";
import type { CapacityReport } from "./capacity";
import type { RevenueReport } from "./revenue";
import type { OpsReadCtx } from "./registry";

export type PeriodFigures = {
  /** The period as instants, `to` exclusive. */
  from: Date;
  to: Date;
  revenue: Pick<RevenueReport, "range" | "net" | "sales" | "refunds" | "orders" | "byKind" | "byChannel">;
  /** Sessions that take place in the period. */
  sessions: CapacityReport["total"];
};

/** Revenue (VAT included) and occupancy of `period` around `at` (`reports.read`, as the report pages). */
export async function getPeriodFigures(ctx: OpsReadCtx, input: { period: Period; at: Date }): Promise<PeriodFigures> {
  // Loaded on use: the reports import email, commerce and credits, which import ops' api.
  const [{ getRevenueReport }, { computeCapacityReport }] = await Promise.all([import("./queries"), import("./capacity")]);
  const { range, net, sales, refunds, orders, byKind, byChannel } = await getRevenueReport(ctx, input);
  // The revenue range ends before `to`, the capacity range on its last day.
  const last = new Date(Date.parse(`${range.to}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const { total } = await computeCapacityReport(ctx.tx, { range: { from: range.from, to: last }, groupBy: "month" });
  const { from, to } = periodRange(input.period, input.at);
  return { from, to, revenue: { range, net, sales, refunds, orders, byKind, byChannel }, sessions: total };
}
