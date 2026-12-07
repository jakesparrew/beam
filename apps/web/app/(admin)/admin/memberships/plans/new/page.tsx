import { notFound } from "next/navigation";
import { hasPermission, requireStaff } from "@/lib/auth";
import { PlanEditorPage } from "../plan-editor-page";

/** `/admin/memberships/plans/new` (`memberships.write` and `pricing.write`): a new membership plan. */
export default async function NewPlanPage() {
  const actor = await requireStaff({ permission: "memberships.write" });
  if (!hasPermission(actor, "pricing.write")) notFound();
  return <PlanEditorPage plan={null} canPrice />;
}
