"use client";

/**
 * The navy card on top of the client profile (owner, December 2026): four rings with counted
 * figures, and the deep analysis. It starts the analysis, shows "Generating" with a moving bar
 * while the job runs (also after a reload: the state comes from the server), then the saved report
 * with a small chart per finding and the steps staff can carry out. Older reports stay one click away.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cn, NavIcon } from "@beam/ui";
import { deepAnalysisState, startDeepAnalysis } from "../../actions";
import type { DeepReport, DeepState, ProfileInsights } from "../../api";
import { ApplyStep } from "./behaviour-controls";
import { Ring, Spark } from "./profile-charts";

export type StepView = { type: string; title: string; reason: string; status: "open" | "done" | "skipped"; outcome: string | null };
export type ReportView = {
  actionId: string;
  /** "8 December, 14:20". */
  at: string;
  persona: string;
  summary: string;
  steps: StepView[];
  /** Null for the short advice the agent writes by itself: persona, summary and steps only. */
  report: DeepReport | null;
  /** "60 bookings, 12 payments, 34 emails and 8 messages read". */
  read: string | null;
};
export type DeepLabels = Record<
  "title" | "intro" | "run" | "again" | "generating" | "generatingHint" | "failed" | "retry" | "budget" | "full" | "approach" | "steps" | "apply" | "older" | "privacy",
  string
> & { sources: string[]; topics: Record<string, string> };
export type RingView = { key: string; label: string; value: number | null; sub: string };

const TOPIC_ICON: Record<string, string> = { booking: "calendar-check", spending: "euro", reading: "mail", communication: "messages-square", app: "activity" };
const POLL_MS = 3000;

const sum = (...rows: number[][]) => (rows[0] ?? []).map((_, i) => rows.reduce((s, r) => s + (r[i] ?? 0), 0));

/** The report's own figures behind a finding, as tiny columns. */
function sparkOf(topic: string, i: ProfileInsights): number[] {
  const { visits, interactions } = i.activity;
  if (topic === "booking") return sum(visits.day, visits.night, visits.event);
  if (topic === "spending") return i.spend.map((m) => m.cents);
  if (topic === "reading") return interactions.emails;
  if (topic === "communication") return interactions.chat;
  return sum(interactions.bookings, interactions.events);
}

const button = "inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[0.8125rem] font-semibold whitespace-nowrap transition-colors disabled:opacity-60";

function Generating({ labels, startedAt }: { labels: DeepLabels; startedAt: string | null }) {
  // The bar picks up where it was after a reload: it starts as many seconds into its animation.
  const [delay] = useState(() => (startedAt ? Math.min(0, new Date(startedAt).getTime() - Date.now()) : 0));
  return (
    <div role="status" className="grid gap-3" data-testid="deep-generating">
      <p className="flex items-center gap-2.5 text-[0.9375rem] font-semibold">
        <span aria-hidden="true" className="live-dot size-2 rounded-full bg-[#e8c26a]" />
        {labels.generating}
      </p>
      <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-white/10">
        <span className="shimmer nav-progress block h-full origin-left rounded-full bg-[linear-gradient(90deg,#b57627,#f7cc78)]" style={{ animationDuration: "100s", animationDelay: `${delay}ms` }} suppressHydrationWarning />
      </span>
      <ul className="flex flex-wrap gap-1.5">
        {labels.sources.map((s, i) => (
          <li key={s} className="animate-pulse rounded-full bg-white/10 px-2.5 py-1 text-[0.75rem]" style={{ animationDelay: `${i * 320}ms` }}>
            {s}
          </li>
        ))}
      </ul>
      <p className="text-[0.75rem] text-[#fffaef]/65">{labels.generatingHint}</p>
    </div>
  );
}

export function DeepAnalysis({
  personId,
  rings,
  signals,
  state: initial,
  startedAt,
  view,
  history,
  canRun,
  canApply,
  labels,
}: {
  personId: string;
  rings: RingView[];
  signals: string[];
  state: DeepState;
  startedAt: string | null;
  view: ReportView | null;
  history: { href: string; label: string; current: boolean }[];
  canRun: boolean;
  canApply: boolean;
  labels: DeepLabels;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState(initial);
  const [since, setSince] = useState(startedAt);
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = state === "running";

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    const timer = setInterval(async () => {
      const r = await deepAnalysisState({ personId }).catch(() => null);
      if (stopped || !r?.ok || r.data.state === "running") return;
      clearInterval(timer);
      setState(r.data.state);
      setFresh(r.data.state === "idle");
      router.refresh();
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [running, personId, router]);

  const run = () =>
    start(async () => {
      setError(null);
      const r = await startDeepAnalysis({ personId });
      if (!r.ok) return setError(r.error.message === "ai_budget_reached" ? labels.budget : labels.failed);
      setSince(new Date().toISOString());
      setState("running");
    });

  const problem = error ?? (state === "failed" ? labels.failed : null);
  const hasRings = rings.some((r) => r.value !== null);
  const report = view?.report ?? null;
  const runLabel = problem ? labels.retry : report ? labels.again : labels.run;

  return (
    <section aria-label={labels.title} data-testid="panel-deep-analysis" className="relative grid gap-5 overflow-hidden rounded-xl bg-[#212842] p-5 text-[#fffaef] sm:p-6">
      <span aria-hidden="true" className="glow-drift pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-[#c9973a] opacity-25 blur-3xl" />
      {hasRings ? (
        <div className="relative grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {rings.map(({ key, ...r }) => (
            <Ring key={key} {...r} />
          ))}
        </div>
      ) : null}

      <div className={cn("relative grid gap-4", hasRings && "border-t border-white/10 pt-5")}>
        {running ? (
          <Generating labels={labels} startedAt={since} />
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="grid min-w-0 flex-1 basis-80 gap-1.5">
              <h2 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.9375rem] font-semibold text-[#fffaef]">
                <NavIcon icon="sparkles" className="size-4 text-[#e8c26a]" />
                {view ? view.persona : labels.title}
                {signals.map((s) => (
                  <span key={s} className="rounded-full bg-white/10 px-2 py-0.5 text-[0.6875rem] font-medium">
                    {s}
                  </span>
                ))}
              </h2>
              {view ? (
                <>
                  {report ? <p className="text-[1.125rem] leading-snug font-semibold text-balance">{report.headline}</p> : null}
                  <p className="max-w-3xl text-[0.8125rem] leading-relaxed text-[#fffaef]/80">{view.summary}</p>
                </>
              ) : (
                <p className="max-w-2xl text-[0.8125rem] text-[#fffaef]/75">{labels.intro}</p>
              )}
              {problem ? (
                <p role="alert" className="text-[0.8125rem] font-medium text-[#f7cc78]">
                  {problem}
                </p>
              ) : null}
            </div>
            {canRun ? (
              <button type="button" onClick={run} disabled={pending} data-testid="deep-run" className={cn(button, report && !problem ? "bg-white/10 hover:bg-white/20" : "bg-[#e8c26a] text-[#212842] hover:bg-[#f7cc78]")}>
                <NavIcon icon="sparkles" className="size-4" />
                {runLabel}
              </button>
            ) : null}
          </div>
        )}

        {view && !running ? (
          <>
            {view.steps.length ? (
              <ol aria-label={labels.steps} className="grid gap-2 lg:auto-cols-fr lg:grid-flow-col">
                {view.steps.map((s, i) => (
                  <li key={i} className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-[#fffaef] p-3.5 text-[#212842]">
                    <span className="text-[0.8125rem] font-semibold">{s.title}</span>
                    <span className="text-[0.75rem] text-[#212842]/75">{s.reason}</span>
                    <span className="mt-auto flex items-center justify-between gap-2 pt-1 text-[0.75rem]">
                      <span className="text-[#212842]/60">{s.type}</span>
                      {s.status !== "open" ? <span className={cn("font-medium", s.status === "done" ? "text-[#2f6d44]" : "text-[#a0621e]")}>{s.outcome}</span> : canApply ? <ApplyStep actionId={view.actionId} index={i} label={labels.apply} /> : null}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
            {report ? (
              <details open={fresh || undefined} className="group">
                <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-[0.8125rem] font-semibold text-[#e8c26a] [&::-webkit-details-marker]:hidden">
                  {labels.full}
                  <NavIcon icon="chevron-right" className="size-4 transition-transform group-open:rotate-90" />
                </summary>
                <div className="grid gap-4 pt-4">
                  <ul className={cn("grid gap-3 md:grid-cols-2", report.findings.length % 3 !== 1 && "xl:grid-cols-3")}>
                    {report.findings.map((f, i) => (
                      <li key={i} className="flex min-w-0 flex-col gap-2 rounded-lg border border-white/10 bg-white/5 p-4">
                        <span className="flex items-center gap-1.5 text-[0.75rem] text-[#fffaef]/65">
                          <NavIcon icon={TOPIC_ICON[f.topic] ?? "activity"} className="size-3.5" />
                          {labels.topics[f.topic]}
                        </span>
                        <span className="text-[0.875rem] leading-snug font-semibold">{f.title}</span>
                        <span className="text-[0.8125rem] leading-relaxed text-[#fffaef]/80">{f.text}</span>
                        <Spark values={sparkOf(f.topic, report.insights)} className="mt-auto pt-2" />
                      </li>
                    ))}
                  </ul>
                  <p className="rounded-lg border border-white/10 bg-white/5 px-4 py-3 text-[0.8125rem]">
                    <span className="font-semibold">{labels.approach}</span> {[report.approach.channel, report.approach.moment].filter(Boolean).join(" · ")}
                    <span className="block text-[#fffaef]/80">{report.approach.tip}</span>
                  </p>
                </div>
              </details>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75rem] text-[#fffaef]/60">
              <span>{view.at}</span>
              {view.read ? <span>{view.read}</span> : null}
              {history.length > 1 ? (
                <details data-popover className="relative">
                  <summary className="cursor-pointer list-none underline underline-offset-2 hover:text-[#fffaef] [&::-webkit-details-marker]:hidden">{labels.older}</summary>
                  <ul className="absolute bottom-full left-0 z-20 mb-1.5 grid w-max rounded-lg border border-border bg-card p-1 text-foreground shadow-lg">
                    {history.map((h) => (
                      <li key={h.href}>
                        <Link href={h.href as never} scroll={false} aria-current={h.current || undefined} className={cn("block rounded-md px-3 py-1.5 hover:bg-muted", h.current && "font-semibold")}>
                          {h.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </>
        ) : null}
        {!report || running ? <p className="text-[0.75rem] text-[#fffaef]/55">{labels.privacy}</p> : null}
      </div>
    </section>
  );
}
