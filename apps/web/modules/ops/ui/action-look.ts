import type { StatusTone } from "@beam/ui";
import type { ActionCardKey } from "@beam/core/ops";

/** Each follow-up list's icon tile and the tone of its count (back-office design: red for what is overdue or failed). */
export const ACTION_LOOK: Record<ActionCardKey, { icon: string; tone: StatusTone }> = {
  packages_nearing_completion: { icon: "package", tone: "warn" },
  vip_inactive: { icon: "user-x", tone: "warn" },
  new_leads_follow_up: { icon: "user-plus", tone: "info" },
  b2b_proposals: { icon: "briefcase", tone: "info" },
  memberships_expiring: { icon: "badge-check", tone: "member" },
  failed_payments: { icon: "credit-card", tone: "bad" },
  open_accounts: { icon: "receipt", tone: "warn" },
  webinar_leads_not_booked: { icon: "video", tone: "info" },
  unused_packages_expiring: { icon: "hourglass", tone: "warn" },
  shared_package_abuse: { icon: "shield", tone: "bad" },
  overdue_tasks: { icon: "clipboard-list", tone: "bad" },
  overdue_privacy_requests: { icon: "shield-check", tone: "bad" },
};
