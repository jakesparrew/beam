"use client";
/**
 * The Audience step (email spec section 5): filters on the current customers (`audience-filters.ts`,
 * with one-click groups) or a saved audience, who to leave out, and the live estimate on the right:
 * total, reachable, per-locale counts, blocked reasons and the first names. The estimate keeps the
 * last answer while counting and gives up after 10 s with "Estimate unavailable, try again".
 * Saving filters reuses the audience with the same rule or creates one (`setCampaignAudienceRule`);
 * a stale version shows the conflict.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, Button, Checkbox, cn, Skeleton } from "@beam/ui";
import { BLOCKED_REASONS, type MarketingPurpose } from "@beam/core/email";
import { LOCALES, type Locale } from "@beam/core/i18n";
import { estimateAudience, estimateAudienceRule, setCampaignAudienceRule, updateCampaign } from "../../actions";
import { AUDIENCE_FILTER_KEYS, AUDIENCE_FILTERS, AUDIENCE_PRESETS, filterRule, type AudienceFilterKey, type AudienceFilters } from "../../audience-filters";
import { clab, type CampaignLabels } from "./CampaignStepper";

type Estimate = { total: number; reachable: number; byLocale: Record<Locale, number>; blockedByReason: Partial<Record<string, number>>; sample: { id: string; name: string }[] };

/** The estimate times out after this long (spec section 5). */
export const ESTIMATE_TIMEOUT_MS = 10_000;

export type AudiencePickerProps = {
  campaignId: string;
  version: number;
  purpose: MarketingPurpose;
  segments: readonly { id: string; name: string; lastCount: number | null }[];
  segmentId: string | null;
  /** The filters the current audience was made with; null when it was built another way. */
  filters: AudienceFilters | null;
  tags: readonly { value: string; label: string }[];
  excludeSegmentIds: readonly string[];
  editable: boolean;
  localeNames: Record<Locale, string>;
  locale: string;
  labels: CampaignLabels;
};

const same = (a: AudienceFilters, b: AudienceFilters) => AUDIENCE_FILTER_KEYS.every((k) => (a[k] ?? "") === (b[k] ?? ""));

const card = "grid content-start gap-4 rounded-xl border border-border bg-card p-5 shadow-[var(--bo-shadow)]";

export function AudiencePicker(props: AudiencePickerProps) {
  const { labels } = props;
  const router = useRouter();
  const [mode, setMode] = useState<"filters" | "saved">(props.filters ? "filters" : "saved");
  const [filters, setFilters] = useState<AudienceFilters>(props.filters ?? {});
  const [segmentId, setSegmentId] = useState(props.segmentId ?? "");
  const [excluded, setExcluded] = useState<string[]>([...props.excludeSegmentIds]);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [counting, setCounting] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const request = useRef(0);

  const count = useCallback(async () => {
    const id = ++request.current;
    if (mode === "saved" && !segmentId) {
      setEstimate(null);
      setCounting(false);
      return;
    }
    setCounting(true);
    setUnavailable(false);
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), ESTIMATE_TIMEOUT_MS));
    const result = await Promise.race([
      mode === "filters"
        ? estimateAudienceRule({ definition: filterRule(filters), excludeSegmentIds: excluded, purpose: props.purpose })
        : estimateAudience({ segmentId, excludeSegmentIds: excluded.filter((e) => e !== segmentId), purpose: props.purpose }),
      timeout,
    ]);
    if (id !== request.current) return;
    setCounting(false);
    if (result && result.ok) setEstimate(result.data);
    else setUnavailable(true);
  }, [mode, filters, segmentId, excluded, props.purpose]);

  // Debounced, so ticking several exclusions counts once.
  useEffect(() => {
    const timer = setTimeout(() => void count(), 300);
    return () => clearTimeout(timer);
  }, [count]);

  const optionsOf = (key: AudienceFilterKey): { value: string; label: string }[] =>
    key === "tag" ? [...props.tags] : Object.keys(AUDIENCE_FILTERS[key]).map((o) => ({ value: o, label: key === "language" ? props.localeNames[o as Locale] : clab(labels, `filters.${key}.${o}`) }));
  // "Taal: Nederlands, Lidmaatschap: Lid": also the name of the audience this saves.
  const chosen = AUDIENCE_FILTER_KEYS.filter((k) => filters[k]).map((k) => `${clab(labels, `filters.${k}.label`)}: ${optionsOf(k).find((o) => o.value === filters[k])?.label ?? filters[k]}`);

  async function save() {
    setBusy(true);
    setMessage(null);
    const target = { campaignId: props.campaignId, expectedVersion: props.version };
    const result =
      mode === "filters"
        ? await setCampaignAudienceRule({ ...target, name: (chosen.join(", ") || clab(labels, "presets.everyone")).slice(0, 200), definition: filterRule(filters), excludeSegmentIds: excluded })
        : await updateCampaign({ ...target, segmentId: segmentId || null, excludeSegmentIds: excluded.filter((e) => e !== segmentId) });
    setBusy(false);
    if (result.ok) {
      // Owner: saving the audience moves on to the next step instead of staying here.
      router.push(`/admin/campaigns/${props.campaignId}?step=review`);
    } else {
      const key = `errors.${result.error.code === "conflict" ? "conflict" : result.error.message}`;
      setMessage({ kind: "error", text: labels[key] ?? clab(labels, "errors.generic") });
    }
  }

  const others = props.segments.filter((s) => mode === "filters" || s.id !== segmentId);
  const n = new Intl.NumberFormat(props.locale);
  const blocked = estimate ? BLOCKED_REASONS.filter((r) => estimate.blockedByReason[r]) : [];
  return (
    <section className="grid gap-4" data-testid="audience-picker">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_20rem]">
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[0.9375rem] font-semibold">{clab(labels, mode === "filters" ? "filters_title" : "segment")}</h2>
            <div className="flex rounded-lg bg-muted p-0.5 text-[0.8125rem] font-medium" role="group" aria-label={clab(labels, "segment")}>
              {(["filters", "saved"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  data-mode={m}
                  onClick={() => setMode(m)}
                  className={cn("rounded-md px-3 py-1 transition-colors", mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  {clab(labels, `mode_${m}`)}
                </button>
              ))}
            </div>
          </div>
          {mode === "filters" ? (
            <div className="grid animate-in gap-4 duration-200 fade-in-0" data-testid="audience-filters">
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(AUDIENCE_PRESETS).map(([key, preset]) => {
                  const on = same(filters, preset);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={on}
                      data-preset={key}
                      disabled={!props.editable}
                      onClick={() => setFilters(preset)}
                      className={cn(
                        "h-8 rounded-full border px-3 text-[0.8125rem] font-medium transition-colors",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-[var(--bo-gold)]",
                      )}
                    >
                      {clab(labels, `presets.${key}`)}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 items-end gap-x-4 gap-y-3">
                {AUDIENCE_FILTER_KEYS.filter((k) => k !== "tag" || props.tags.length).map((key) => (
                  <label key={key} className="grid gap-1 text-[0.75rem] font-medium text-muted-foreground">
                    {clab(labels, `filters.${key}.label`)}
                    <select
                      data-filter={key}
                      disabled={!props.editable}
                      value={filters[key] ?? ""}
                      onChange={(e) => setFilters((f) => ({ ...f, [key]: e.target.value || undefined }))}
                      className={cn(
                        "h-9 w-full rounded-lg border bg-card px-2.5 text-[0.8125rem] font-normal transition-colors",
                        filters[key] ? "border-[var(--bo-gold)]! font-medium text-foreground!" : "border-input text-muted-foreground",
                      )}
                    >
                      <option value="">{clab(labels, "filters.any")}</option>
                      {optionsOf(key).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid animate-in gap-2 duration-200 fade-in-0">
              <select
                id="campaign-segment"
                aria-label={clab(labels, "segment")}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-[0.875rem]"
                value={segmentId}
                disabled={!props.editable}
                onChange={(e) => setSegmentId(e.target.value)}
              >
                <option value="">{clab(labels, props.segments.length ? "segment_pick" : "segment_none")}</option>
                {props.segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.lastCount === null ? s.name : `${s.name} (${s.lastCount})`}
                  </option>
                ))}
              </select>
              <Link href="/admin/segments/new" className="w-fit text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
                + {clab(labels, "segment_new")}
              </Link>
            </div>
          )}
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
          {mode === "saved" && !segmentId ? (
            <p className="text-[0.8125rem] text-muted-foreground">{clab(labels, "estimate_pick")}</p>
          ) : counting && !estimate ? (
            <Skeleton className="h-16 rounded-lg" aria-label={clab(labels, "counting")} />
          ) : unavailable ? (
            <div className="flex items-center gap-2 text-[0.8125rem]">
              <span>{clab(labels, "estimate_unavailable")}</span>
              <Button size="sm" variant="outline" onClick={() => void count()}>
                {clab(labels, "retry")}
              </Button>
            </div>
          ) : estimate ? (
            <div className={cn("grid animate-in gap-3 transition-opacity duration-300 fade-in-0", counting && "opacity-50")} aria-busy={counting}>
              <p className="flex items-baseline gap-2">
                <span className="text-[1.75rem] leading-none font-semibold tabular-nums" data-testid="estimate-reachable">
                  {n.format(estimate.reachable)}
                </span>
                <span className="text-[0.875rem] text-muted-foreground">{clab(labels, "reachable_of", { total: n.format(estimate.total) })}</span>
              </p>
              <span className="flex h-2 overflow-hidden rounded-full bg-[var(--bo-track)]" aria-hidden="true">
                <span className="bar-fill h-full bg-[var(--status-ok-solid)] transition-[width] duration-500" style={{ width: `${estimate.total ? (estimate.reachable / estimate.total) * 100 : 0}%` }} />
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
              {estimate.sample.length ? (
                <ul className="flex flex-wrap gap-1.5 border-t border-border pt-3" data-testid="estimate-sample">
                  {estimate.sample.map((p) => (
                    <li key={p.id} className="max-w-full truncate rounded-full bg-muted px-2.5 py-0.5 text-[0.75rem]">
                      {p.name}
                    </li>
                  ))}
                  {estimate.reachable > estimate.sample.length ? <li className="px-1 py-0.5 text-[0.75rem] text-muted-foreground">{clab(labels, "sample_more", { count: n.format(estimate.reachable - estimate.sample.length) })}</li> : null}
                </ul>
              ) : null}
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
        <Button onClick={() => void save()} disabled={busy || (mode === "saved" && !segmentId)} className="justify-self-end" data-testid="audience-save">
          {clab(labels, "save_continue")} →
        </Button>
      ) : null}
    </section>
  );
}
