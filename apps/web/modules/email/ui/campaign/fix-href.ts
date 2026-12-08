import type { ReviewChecklistData } from "./ReviewChecklist";

/** Where a failed check of a campaign is put right. */
export function fixHref(campaignId: string, key: ReviewChecklistData["checks"][number]["key"]) {
  switch (key) {
    case "segment":
      return `/admin/campaigns/${campaignId}?step=audience` as const;
    case "content":
    case "locales":
      return `/admin/campaigns/${campaignId}?step=content` as const;
    case "test_send":
      return `/admin/campaigns/${campaignId}?step=review` as const;
    case "footer":
      return "/admin/settings" as const;
  }
}
