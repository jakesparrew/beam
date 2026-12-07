import { notFound } from "next/navigation";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { getPlan } from "@/modules/credits/queries";
import { PlanEditorPage } from "../plan-editor-page";

/** `/admin/memberships/plans/[productId]` (`memberships.write`; name, price and sale need `pricing.write`). */
export default async function EditPlanPage({ params }: { params: Promise<{ productId: string }> }) {
  const actor = await requireStaff({ permission: "memberships.write" });
  const plan = await getPlan(await getAppDb(), (await params).productId);
  if (!plan) notFound();
  return <PlanEditorPage plan={plan} canPrice={hasPermission(actor, "pricing.write")} />;
}
