import type { Route } from "next";
import Link from "next/link";
import { EmptyState } from "@beam/ui";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { listDiscountableProducts, listPlans } from "@/modules/credits/queries";
import { PlanSummary } from "@/modules/credits/ui/plan-summary";
import { planLines, priceText, productNames } from "@/modules/credits/ui/plan-text";
import { PageHeader, PrimaryAction, StatusPill } from "@/modules/platform/ui/admin-kit";
import { BackLink, rowLink } from "@/modules/platform/ui/admin-list-kit";

/**
 * `/admin/memberships/plans` (`memberships.write`): one card per plan that reads like what a client
 * buys. The whole card opens the plan; a new plan needs `pricing.write`.
 */
export default async function PlansPage() {
  const actor = await requireStaff({ permission: "memberships.write" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const p = (k: string, params?: Record<string, string | number>) => tr(`credits.admin.plans.${k}`, params);
  const say = (k: string, params?: Record<string, string | number>) => tr(`credits.plan_text.${k}`, params);
  const db = await getAppDb();
  const plans = await listPlans(db);
  const productName = productNames(await listDiscountableProducts(db), locale);
  const newPlan = hasPermission(actor, "pricing.write") ? <PrimaryAction href={"/admin/memberships/plans/new" as Route}>{p("new")}</PrimaryAction> : null;
  return (
    <div className="grid gap-4">
      <BackLink href="/admin/memberships">{tr("credits.admin.memberships.title")}</BackLink>
      <PageHeader title={p("title")} actions={plans.length > 0 ? newPlan : null} />
      {plans.length === 0 ? (
        <EmptyState title={p("empty")} action={newPlan} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => {
            const name = productNames([plan], locale)(plan.productId);
            return (
              <li key={plan.productId} className="relative flex flex-col gap-4 rounded-xl border border-border bg-card px-5 pt-4 pb-3 shadow-[var(--bo-shadow)] transition-colors hover:bg-[var(--bo-row-hover)]">
                <PlanSummary
                  name={name}
                  price={plan.amountCents === null ? p("no_price") : priceText(plan.amountCents, plan.interval, locale, say)}
                  lines={planLines(plan, locale, say, productName)}
                  empty={p("nothing")}
                  badge={<StatusPill tone={plan.isActive ? "ok" : "muted"}>{p(plan.isActive ? "on_sale" : "off_sale")}</StatusPill>}
                />
                <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-3 text-[0.8125rem]">
                  <span className="text-muted-foreground tabular-nums">{p("members", { count: plan.activeMembers })}</span>
                  <Link href={`/admin/memberships/plans/${plan.productId}` as Route} aria-label={p("edit_named", { name })} className={`font-semibold ${rowLink}`}>
                    {p("edit")}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
