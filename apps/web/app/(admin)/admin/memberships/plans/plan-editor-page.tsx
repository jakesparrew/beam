import { LOCALES, type Locale } from "@beam/core/i18n";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { creditsLabels, listDiscountableProducts, type Plan } from "@/modules/credits/queries";
import { PlanEditor } from "@/modules/credits/ui/plan-editor";
import { productNames } from "@/modules/credits/ui/plan-text";
import { PageHeader } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

/** The screen around the plan form, for a new plan (`plan` null) and an existing one. */
export async function PlanEditorPage({ plan, canPrice }: { plan: Plan | null; canPrice: boolean }) {
  const locale = await adminLocale();
  const tr = translator(locale);
  return (
    <div className="grid gap-4">
      <BackLink href="/admin/memberships/plans">{tr("credits.admin.plans.title")}</BackLink>
      <PageHeader title={plan ? productNames([plan], locale)(plan.productId) : tr("credits.admin.plans.new")} />
      <PlanEditor
        plan={plan}
        products={await listDiscountableProducts(await getAppDb())}
        canPrice={canPrice}
        locale={locale}
        labels={creditsLabels(locale, ["admin.common", "admin.plans", "errors", "enum.discount_scope"])}
        texts={Object.fromEntries(LOCALES.map((l) => [l, creditsLabels(l, ["plan_text"])])) as Record<Locale, Record<string, string>>}
      />
    </div>
  );
}
