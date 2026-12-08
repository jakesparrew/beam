"use client";
/**
 * The Audience step (email spec section 5): the segment, the exclusion segments and the live
 * estimate (`estimateAudience`: total, reachable, per-locale counts and blocked reasons). The
 * estimate shows a placeholder while counting and gives up after 10 s with "Estimate unavailable, try again".
 * Saving calls `updateCampaign` with the version the page read; a stale one shows the conflict.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, Button, Checkbox, cn, Label, Skeleton } from "@beam/ui";
import { BLOCKED_REASONS, type MarketingPurpose } from "@beam/core/email";
import { LOCALES, type Locale } from "@beam/core/i18n";
import { estimateAudience, updateCampaign } from "../../actions";
import { clab, type CampaignLabels } from "./CampaignStepper";

type Estimate = { total: number; reachable: number; byLocale: Record<Locale, number>; blockedByReason: Partial<Record<string, number>> };

/** The estimate times out after this long (spec section 5). */
export const ESTIMATE_TIMEOUT_MS = 10_000;

export type AudiencePickerProps = {
  campaignId: string;
  version: number;
  purpose: MarketingPurpose;
  segments: readonly { id: string; name: string; lastCount: number | null }[];
  segmentId: string | null;
  excludeSegmentIds: readonly string[];
  editable: boolean;
  localeNames: Record<Locale, string>;
  locale: string;
  labels: CampaignLabels;
};

const card = "grid content-start gap-4 rounded-xl border border-border bg-card p-5 shadow-[var(--bo-shadow)]";

export function AudiencePicker(props: AudiencePickerProps) {
  const { labels } = props;
  const router = useRouter();
  const [segmentId, setSegmentId] = useState(props.segmentId ?? "");
  const [excluded, setExcluded] = useState<string[]>([...props.excludeSegmentIds]);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [counting, setCounting] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const request = useRef(0);

  const count = useCallback(async () => {
    if (!segmentId) {
      setEstimate(null);
      return;
    }
    const id = ++request.current;
    setCounting(true);
    setUnavailable(false);
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), ESTIMATE_TIMEOUT_MS));
    const result = await Promise.race([estimateAudience({ segmentId, excludeSegmentIds: excluded.filter((e) => e !== segmentId), purpose: props.purpose }), timeout]);
    if (id !== request.current) return;
    setCounting(false);
    if (result && result.ok) setEstimate(result.data);
    else setUnavailable(true);
  }, [segmentId, excluded, props.purpose]);

  // Debounced, so ticking several exclusions counts once.
  useEffect(() => {
    const timer = setTimeout(() => void count(), 300);
    return () => clearTimeout(timer);
  }, [count]);

  async function save() {
    setBusy(true);
    setMessage(null);
    const result = await updateCampaign({ campaignId: props.campaignId, expectedVersion: props.version, segmentId: segmentId || null, excludeSegmentIds: excluded.filter((e) => e !== segmentId) });
    setBusy(false);
    if (result.ok) {
      // Owner: saving the audience moves on to the next step instead of staying here.
      router.push(`/admin/campaigns/${props.campaignId}?step=review`);
    } else {
      const key = `errors.${result.error.code === "conflict" ? "conflict" : result.error.message}`;
      setMessage({ kind: "error", text: labels[key] ?? clab(labels, "errors.generic") });
    }
  }

  const others = props.segments.filter((s) => s.id !== segmentId);
  const n = new Intl.NumberFormat(props.locale);
  const blocked = estimate ? BLOCKED_REASONS.filter((r) => estimate.blockedByReason[r]) : [];
  return (
    <section className="grid gap-4" data-testid="audience-picker">
      <div className="grid gap-4 md:grid-cols-2">
        <div className={card}>
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor="campaign-segment" className="text-[0.9375rem] font-semibold">
                {clab(labels, "segment")}
              </Label>
              <Link href="/admin/segments/new" className="text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
                + {clab(labels, "segment_new")}
              </Link>
            </div>
            <select id="campaign-segment" className="h-10 w-full rounded-lg border border-input bg-card px-3 text-[0.875rem]" value={segmentId} disabled={!props.editable} onChange={(e) => setSegmentId(e.target.value)}>
              <option value="">{clab(labels, "segment_pick")}</option>
              {props.segments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.lastCount === null ? s.name : `${s.name} (${s.lastCount})`}
                </option>
              ))}
            </select>
          </div>
          {others.length ? (
            <details open={excluded.length > 0}>
              <summary className="cursor-pointer text-[0.8125rem] font-medium">{clab(labels, "exclude")}</summary>
              <div className="mt-3 grid gap-2">
                {others.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-[0.8125rem]">
                    <Checkbox
                      checked={excluded.includes(s.id)}
                      disabled={!props.editable}
                      data-exclude-segment={s.id}
                      onCheckedChange={(v) => setExcluded((xs) => (v === true ? [...new Set([...xs, s.id])] : xs.filter((x) => x !== s.id)))}
                    />
                    {s.name}
                  </label>
                ))}
              </div>
            </details>
          ) : null}
        </div>

        <div className={card} aria-live="polite" data-testid="audience-estimate">
          <h2 className="text-[0.9375rem] font-semibold">{clab(labels, "estimate_title")}</h2>
          {!segmentId ? (
            <p className="text-[0.8125rem] text-muted-foreground">{clab(labels, "estimate_pick")}</p>
          ) : counting ? (
            <Skeleton className="h-16 rounded-lg" aria-label={clab(labels, "counting")} />
          ) : unavailable ? (
            <div className="flex items-center gap-2 text-[0.8125rem]">
              <span>{clab(labels, "estimate_unavailable")}</span>
              <Button size="sm" variant="outline" onClick={() => void count()}>
                {clab(labels, "retry")}
              </Button>
            </div>
          ) : estimate ? (
            <div className="grid animate-in gap-3 duration-300 fade-in-0">
              <p className="flex items-baseline gap-2">
                <span className="text-[1.75rem] leading-none font-semibold tabular-nums" data-testid="estimate-reachable">
                  {n.format(estimate.reachable)}
                </span>
                <span className="text-[0.875rem] text-muted-foreground">{clab(labels, "reachable_of", { total: n.format(estimate.total) })}</span>
              </p>
              <span className="flex h-2 overflow-hidden rounded-full bg-[var(--bo-track)]" aria-hidden="true">
                <span className="bar-fill h-full bg-[var(--status-ok-solid)]" style={{ width: `${estimate.total ? (estimate.reachable / estimate.total) * 100 : 0}%` }} />
              </span>
              <dl className="grid gap-1.5 text-[0.8125rem]">
                {LOCALES.filter((l) => estimate.byLocale[l]).map((l) => (
                  <div key={l} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{props.localeNames[l]}</dt>
                    <dd className="tabular-nums">{n.format(estimate.byLocale[l])}</dd>
                  </div>
                ))}
                {blocked.map((r, i) => (
                  <div key={r} className={cn("flex justify-between gap-3", i === 0 && "border-t border-border pt-1.5")}>
                    <dt className="text-muted-foreground">{clab(labels, `blocked_${r}`)}</dt>
                    <dd className="tabular-nums">{n.format(estimate.blockedByReason[r] ?? 0)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>

      {message ? (
        <Alert variant={message.kind === "error" ? "destructive" : "default"}>
          <AlertDescription>{message.text}</AlertDescription>
        </Alert>
      ) : null}
      {props.editable ? (
        <Button onClick={() => void save()} disabled={busy || !segmentId} className="justify-self-end" data-testid="audience-save">
          {clab(labels, "save_continue")} →
        </Button>
      ) : null}
    </section>
  );
}
