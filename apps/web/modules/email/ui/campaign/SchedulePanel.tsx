"use client";
/**
 * When a newsletter goes out (email spec rule 26, section 5): now, or a date and time in Brussels.
 * The Send step of a newsletter and the Send pop-up of the list show it. A time outside
 * 08:00-21:00, on a Sunday or on a Belgian public holiday is a warning that needs the "send
 * anyway" confirmation; every other failed check comes back from `scheduleCampaign` as a
 * `validation` list and is shown item by item.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle, Button, Checkbox, Input, Label } from "@beam/ui";
import { brusselsInstant, firstGoodMoment, sendWindowWarnings } from "@beam/core/email";
import { scheduleCampaign } from "../../actions";
import { clab, type CampaignLabels } from "./CampaignStepper";

export type SchedulePanelProps = {
  campaignId: string;
  version: number;
  /** `YYYY-MM-DDTHH:mm` in Brussels, the draft's `scheduled_at`; by default the first good moment. */
  initialLocal?: string;
  canSchedule: boolean;
  /** False while a check is still open: the button waits and says why. */
  ready?: boolean;
  /** Opens on "Send now" (the Send pop-up) instead of on a date. */
  startNow?: boolean;
  /** The text of the send-now button ("Send to 1,204 people"). */
  sendLabel?: string;
  labels: CampaignLabels;
  onDone?: () => void;
};

/** `YYYY-MM-DDTHH:mm` read as Brussels wall-clock time. */
export function brusselsFromLocal(value: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value);
  return m ? brusselsInstant(m[1]!, Number(m[2]), Number(m[3])) : null;
}

/** The text of one failed check of a `validation` answer (`field: code`). */
function failureText(labels: CampaignLabels, field: string, code: string): string {
  if (field.startsWith("locale:")) return `${field.slice(7)}: ${clab(labels, "errors.missing_locale")}`;
  const key = code.startsWith("outside_window") ? "errors.outside_window" : `errors.${code}`;
  return labels[key] ?? `${field}: ${code}`;
}

export function SchedulePanel(props: SchedulePanelProps) {
  const { labels } = props;
  const router = useRouter();
  const [local, setLocal] = useState(() => props.initialLocal ?? firstGoodMoment());
  const [now, setNow] = useState(props.startNow ?? false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; items: string[] } | null>(null);

  const at = now ? new Date() : brusselsFromLocal(local);
  const warnings = at ? sendWindowWarnings(at) : [];

  async function submit() {
    if (!at) return;
    setBusy(true);
    setError(null);
    const result = await scheduleCampaign({ campaignId: props.campaignId, expectedVersion: props.version, scheduledAt: now ? "now" : at, confirmOutsideWindow: confirm });
    setBusy(false);
    if (result.ok) {
      props.onDone?.();
      router.refresh();
      return;
    }
    if (result.error.code === "conflict") setError({ title: clab(labels, "errors.conflict"), items: [] });
    else if (result.error.fields) setError({ title: clab(labels, "errors.schedule_refused"), items: Object.entries(result.error.fields).map(([f, c]) => failureText(labels, f, String(c))) });
    else setError({ title: labels[`errors.${result.error.message}`] ?? clab(labels, "errors.generic"), items: [] });
  }

  return (
    <section className="flex h-full flex-col gap-4" data-testid="schedule-panel">
      <fieldset className="min-w-0">
        <legend className="mb-4 text-[0.9375rem] font-semibold">{clab(labels, "schedule_title")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map((value) => (
            <label
              key={String(value)}
              className="relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border px-3 text-[0.8125rem] font-medium transition duration-150 hover:border-[var(--bo-navy)] has-checked:border-[var(--bo-navy)] has-checked:bg-muted has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
            >
              <input type="radio" name={`when-${props.campaignId}`} checked={now === value} onChange={() => setNow(value)} disabled={!props.canSchedule} className="peer sr-only" data-testid={value ? "schedule-now" : "schedule-later"} />
              <span aria-hidden className="size-4 shrink-0 rounded-full border border-border transition-all duration-200 peer-checked:border-[5px] peer-checked:border-[var(--bo-navy)]" />
              {clab(labels, value ? "send_now" : "send_later")}
            </label>
          ))}
        </div>
      </fieldset>
      {!now ? (
        <div className="grid animate-in gap-1 duration-200 fade-in-0 slide-in-from-top-1">
          <Label htmlFor={`scheduled-at-${props.campaignId}`}>{clab(labels, "scheduled_at")}</Label>
          <Input id={`scheduled-at-${props.campaignId}`} type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} disabled={!props.canSchedule} />
        </div>
      ) : null}
      {warnings.length ? (
        <div className="grid animate-in gap-2 rounded-xl bg-[var(--status-warn-soft)] p-3 text-[0.8125rem] duration-200 fade-in-0" role="status">
          <p>{clab(labels, "outside_window", { reasons: warnings.map((w) => clab(labels, `outside_${w}`)).join(", ") })}</p>
          <label className="flex items-center gap-2 font-medium">
            <Checkbox checked={confirm} onCheckedChange={(v) => setConfirm(v === true)} disabled={!props.canSchedule} data-testid="schedule-confirm-outside" />
            {clab(labels, "confirm_outside")}
          </label>
        </div>
      ) : null}
      {error ? (
        <Alert variant="destructive" data-testid="schedule-error">
          <AlertTitle>{error.title}</AlertTitle>
          {error.items.length ? (
            <AlertDescription>
              <ul className="list-disc pl-5">
                {error.items.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </AlertDescription>
          ) : null}
        </Alert>
      ) : null}
      {props.canSchedule ? (
        <div className="mt-auto flex items-center justify-between gap-3">
          <span className="text-[0.75rem] text-muted-foreground">{props.ready === false ? clab(labels, "send_not_ready") : null}</span>
          <Button onClick={() => void submit()} disabled={busy || props.ready === false || !at || (warnings.length > 0 && !confirm)} className="shrink-0" data-testid="schedule-submit">
            {now ? (props.sendLabel ?? clab(labels, "send_now")) : clab(labels, "schedule")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{clab(labels, "errors.forbidden")}</p>
      )}
    </section>
  );
}
