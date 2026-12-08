import type { Route } from "next";
import { hasPermission, type requireStaff } from "@/lib/auth";
import { CampaignControls } from "@/modules/email/ui/campaign/CampaignControls";
import { clab, type CampaignLabels } from "@/modules/email/ui/campaign/CampaignStepper";
import type { getCampaign } from "@/modules/email/queries";
import { PageHeader, Segmented, StatusPill } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";
import { CAMPAIGN_TONE } from "../email-header";

type StaffActor = Awaited<ReturnType<typeof requireStaff>>;
type Detail = NonNullable<Awaited<ReturnType<typeof getCampaign>>>;

/**
 * The one header of a newsletter: name and status on one line, kind, audience and moment below it,
 * at most one button and the menu on the right. Once it left `draft`, the tabs Overview |
 * Recipients (`email.write`).
 */
export function CampaignHeader({ detail, actor, active, backLabel, locale, labels }: { detail: Detail; actor: StaffActor; active: "overview" | "recipients"; backLabel: string; locale: string; labels: CampaignLabels }) {
  const { campaign: c, segment, template } = detail;
  const canWrite = hasPermission(actor, "email.write");
  const fmt = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const moment = c.status === "draft" ? null : c.finishedAt ? clab(labels, "finished_at", { at: fmt.format(c.finishedAt) }) : c.startedAt ? clab(labels, "started_at", { at: fmt.format(c.startedAt) }) : c.scheduledAt ? clab(labels, "scheduled_for", { at: fmt.format(c.scheduledAt) }) : null;
  const base = `/admin/campaigns/${c.id}`;
  return (
    <>
      <BackLink href="/admin/campaigns">{backLabel}</BackLink>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {c.name}
            <span data-testid="campaign-status" className="inline-flex">
              <StatusPill tone={CAMPAIGN_TONE[c.status]} live={c.status === "sending" || c.status === "planning"}>
                {clab(labels, `status_${c.status}`)}
              </StatusPill>
            </span>
          </span>
        }
        description={[clab(labels, `purpose_${c.purpose}`), segment?.name, moment].filter(Boolean).join(" · ")}
        actions={
          <CampaignControls
            campaignId={c.id}
            name={c.name}
            status={c.status}
            pausedReason={c.pausedReason}
            version={c.version}
            canSend={hasPermission(actor, "campaigns.send")}
            canWrite={canWrite}
            previewHref={canWrite ? `/admin/templates/${template.id}/preview` : undefined}
            labels={labels}
          />
        }
      />
      {c.status !== "draft" && canWrite ? (
        <Segmented
          label={c.name}
          items={[
            { key: "overview", label: clab(labels, "tab_overview"), href: base as Route, active: active === "overview" },
            { key: "recipients", label: clab(labels, "recipients_link"), href: `${base}/recipients` as Route, active: active === "recipients" },
          ]}
        />
      ) : null}
    </>
  );
}
