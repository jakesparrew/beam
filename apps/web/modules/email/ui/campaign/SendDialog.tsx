"use client";
/**
 * "Send" on a draft in the newsletters list: a pop-up with who gets it and what is still missing
 * (each with a link to fix it); when everything is in order, now or later and the send button.
 * Only a staff member with `campaigns.send` sees it, and the server checks everything again.
 */
import { useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Skeleton } from "@beam/ui";
import { checkCampaignSend } from "../../actions";
import { clab, type CampaignLabels } from "./CampaignStepper";
import { ReviewChecklist } from "./ReviewChecklist";
import { SchedulePanel } from "./SchedulePanel";

type Check = Extract<Awaited<ReturnType<typeof checkCampaignSend>>, { ok: true }>["data"];

export function SendDialog({ campaignId, name, locale, labels }: { campaignId: string; name: string; locale: string; labels: CampaignLabels }) {
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [failed, setFailed] = useState(false);

  async function load() {
    setCheck(null);
    setFailed(false);
    const res = await checkCampaignSend({ campaignId }).catch(() => null);
    if (res?.ok) setCheck(res.data);
    else setFailed(true);
  }

  const ready = !!check && check.checks.every((c) => c.ok) && check.reachable > 0;
  const n = new Intl.NumberFormat(locale);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load();
      }}
    >
      <Button type="button" size="sm" onClick={() => (setOpen(true), void load())} data-testid="campaign-send">
        {clab(labels, "send")}
      </Button>
      <DialogContent className="admin-theme gap-5 text-left sm:max-w-lg" closeLabel={clab(labels, "close")}>
        <div className="grid gap-1.5 pr-8">
          <DialogTitle className="leading-snug">{clab(labels, "send_title", { name })}</DialogTitle>
          <DialogDescription>
            {check?.audience ? clab(labels, "send_to", { count: n.format(check.reachable), audience: check.audience }) : check ? clab(labels, "errors.segment_required") : clab(labels, "send_checking")}
          </DialogDescription>
        </div>

        {failed ? (
          <p role="alert" className="text-[0.8125rem] font-medium text-[var(--status-bad)]">
            {clab(labels, "errors.generic")}
          </p>
        ) : !check ? (
          <div className="grid gap-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-6 rounded-md" />
            ))}
          </div>
        ) : (
          <ReviewChecklist campaignId={campaignId} checks={check.checks} labels={labels} />
        )}

        {ready ? (
          <div className="animate-in border-t border-border pt-4 duration-300 fade-in-0">
            <SchedulePanel campaignId={campaignId} version={check.version} canSchedule startNow sendLabel={clab(labels, "send_count", { count: n.format(check.reachable) })} labels={labels} onDone={() => setOpen(false)} />
          </div>
        ) : check ? (
          <p className="text-[0.8125rem] text-muted-foreground">{clab(labels, check.reachable === 0 && check.audience ? "send_nobody" : "send_not_ready")}</p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
