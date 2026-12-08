/**
 * The steps of a draft on `/admin/campaigns/[id]` (email spec section 5): Content, Audience, Send,
 * as one line over the full width. Each step is a link (`?step=`), ticked when its checks pass.
 * No hooks, so server pages and client components can share it.
 */
import Link from "next/link";
import { cn } from "@beam/ui";

export type CampaignLabels = Readonly<Record<string, string>>;

/** A label with `{name}` parameters filled; the key itself when missing. */
export const clab = (labels: CampaignLabels, key: string, params: Record<string, string | number> = {}): string =>
  (labels[key] ?? key).replace(/\{(\w+)\}/g, (_, p: string) => String(params[p] ?? `{${p}}`));

export const CAMPAIGN_STEPS = ["content", "audience", "review"] as const;
export type CampaignStep = (typeof CAMPAIGN_STEPS)[number];

export function CampaignStepper(props: { campaignId: string; current: CampaignStep; done: Readonly<Record<CampaignStep, boolean>>; labels: CampaignLabels }) {
  return (
    <nav aria-label={clab(props.labels, "steps")} data-testid="campaign-stepper">
      <ol className="grid grid-cols-3 overflow-hidden rounded-xl border border-border bg-card shadow-[var(--bo-shadow)]">
        {CAMPAIGN_STEPS.map((key, i) => {
          const active = key === props.current;
          const done = props.done[key];
          return (
            <li key={key} className="border-l border-border first:border-l-0">
              <Link
                href={`/admin/campaigns/${props.campaignId}?step=${key}`}
                aria-current={active ? "step" : undefined}
                data-step={key}
                className={cn(
                  "flex h-11 items-center justify-center gap-2.5 border-b-2 px-3 text-[0.8125rem] transition-colors",
                  active ? "border-[var(--bo-gold)] font-semibold" : "border-transparent text-muted-foreground hover:bg-[var(--bo-row-hover)] hover:text-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold tabular-nums",
                    done ? "bg-[var(--status-ok-solid)] text-white" : active ? "bg-primary text-primary-foreground" : "bg-muted",
                  )}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span className="truncate">{clab(props.labels, `step_${key}`)}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
