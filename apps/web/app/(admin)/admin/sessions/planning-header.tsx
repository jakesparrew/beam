import type { ReactNode } from "react";
import { PageHeader, Segmented } from "@/modules/platform/ui/admin-kit";

const TABS = [
  ["week", "/admin/sessions/templates"],
  ["calendar", "/admin/sessions/exceptions"],
  ["hours", "/admin/sessions/rules?tab=hours"],
  ["rules", "/admin/sessions/rules"],
] as const;

/** The head of the four planning pages (owner, December 2026): one title, one row of tabs. */
export function PlanningHeader({ tr, active, actions }: { tr: (key: string) => string; active: (typeof TABS)[number][0]; actions?: ReactNode }) {
  return (
    <div className="grid gap-4">
      <PageHeader title={tr("booking.templates.title")} description={tr(`booking.planning.intro_${active}`)} actions={actions} />
      <Segmented label={tr("booking.templates.title")} items={TABS.map(([key, href]) => ({ key, label: tr(`booking.planning.tab_${key}`), href, active: key === active }))} />
    </div>
  );
}
