import { redirect } from "next/navigation";

/** The results moved to the newsletter itself; links to the old report page still work. */
export default async function CampaignReportPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/campaigns/${encodeURIComponent((await params).id)}` as never);
}
