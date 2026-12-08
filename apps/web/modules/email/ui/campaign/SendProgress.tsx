"use client";
/**
 * How far a newsletter is, live: while BEAM prepares the audience or sends, it asks every few
 * seconds and the bar moves along; the part still to send is the drifting hatch. When the status
 * changes the page is refreshed once. `size="row"` is the cell of the newsletters list,
 * `size="card"` the progress step of one newsletter.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@beam/ui";
import type { CampaignStatus } from "@beam/core/email";
import { getSendProgress } from "../../actions";
import type { SendProgressData } from "../../server/campaigns";
import { clab, type CampaignLabels } from "./CampaignStepper";

const POLL_MS = 2500;
/** `scheduled` is live only once its time has come. */
const isLive = (status: CampaignStatus, due: boolean) => status === "planning" || status === "sending" || (status === "scheduled" && due);

export function SendProgress({ initial, due = false, locale, labels, size = "row" }: { initial: SendProgressData; due?: boolean; locale: string; labels: CampaignLabels; size?: "row" | "card" }) {
  const router = useRouter();
  const [polled, setPolled] = useState(initial);
  // A refreshed page brings newer figures than the last poll once the polling has stopped.
  const live = isLive(initial.status, due);
  const p = live ? polled : initial;
  const seen = useRef(initial.status);

  useEffect(() => {
    seen.current = initial.status;
    if (!live) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (document.visibilityState === "visible") {
        const res = await getSendProgress({ campaignIds: [initial.id] }).catch(() => null);
        if (stopped) return;
        const next = res?.ok ? res.data[0] : undefined;
        if (next) {
          setPolled(next);
          if (next.status !== seen.current) {
            seen.current = next.status;
            router.refresh();
          }
        }
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    timer = setTimeout(() => void poll(), 600);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [initial.id, initial.status, live, router]);

  const n = new Intl.NumberFormat(locale);
  const done = p.sent + p.skipped + p.failed;
  const share = (v: number) => (p.total ? `${(v / p.total) * 100}%` : "0%");
  const percent = p.total ? Math.floor((done / p.total) * 100) : p.status === "sent" ? 100 : 0;
  const text = p.status === "planning" || (p.status === "scheduled" && due) ? clab(labels, "progress_preparing") : clab(labels, "progress_count", { sent: n.format(p.sent), total: n.format(p.total) });
  const eta = p.minutesLeft ? clab(labels, p.minutesLeft === 1 ? "progress_minute" : "progress_minutes", { count: p.minutesLeft }) : null;

  const bar = (
    <div
      role="progressbar"
      aria-label={clab(labels, "progress_title")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={text}
      className={cn("flex w-full overflow-hidden rounded-full bg-[var(--bo-track)]", live && "texture-hatch", size === "card" ? "h-4" : "h-2")}
    >
      <span className={cn("relative h-full transition-[width] duration-700 ease-out", p.status === "sent" ? "bg-[var(--status-ok-solid)]" : "bg-[var(--bo-gold)]")} style={{ width: share(p.sent) }} />
      <span className="relative h-full bg-[var(--status-warn-solid)] transition-[width] duration-700 ease-out" style={{ width: share(p.skipped) }} />
      <span className="relative h-full bg-[var(--status-bad-solid)] transition-[width] duration-700 ease-out" style={{ width: share(p.failed) }} />
    </div>
  );

  if (size === "row") {
    return (
      <div className="grid w-full min-w-40 gap-1" data-testid="send-progress">
        {bar}
        <span className="flex justify-between gap-2 text-[0.75rem] text-muted-foreground tabular-nums">
          <span>{text}</span>
          {eta ? <span className="whitespace-nowrap">{eta}</span> : null}
        </span>
      </div>
    );
  }

  const left = Math.max(0, p.total - done);
  const parts = [
    { key: "count_sent", value: p.sent, dot: p.status === "sent" ? "bg-[var(--status-ok-solid)]" : "bg-[var(--bo-gold)]", show: true },
    { key: p.status === "stopped" ? "count_not_sent_stopped" : "count_planned", value: left, dot: "bg-[var(--bo-hatch,#dfddd8)]", show: left > 0 },
    { key: "count_skipped", value: p.skipped, dot: "bg-[var(--status-warn-solid)]", show: p.skipped > 0 },
    { key: "count_failed", value: p.failed, dot: "bg-[var(--status-bad-solid)]", show: p.failed > 0 },
  ];
  return (
    <div className="grid gap-3" data-testid="send-progress">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="flex items-baseline gap-2">
          <span className="text-[1.75rem] leading-none font-semibold tabular-nums">{percent}%</span>
          <span className="text-[0.875rem] text-muted-foreground tabular-nums">{text}</span>
        </span>
        {eta ? <span className="text-[0.8125rem] font-medium tabular-nums">{eta}</span> : null}
      </div>
      {bar}
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem]">
        {parts
          .filter((x) => x.show)
          .map((x) => (
            <li key={x.key} className="flex items-center gap-1.5" data-count={x.key}>
              <span aria-hidden className={cn("size-2 rounded-full", x.dot)} />
              <span className="text-muted-foreground">{clab(labels, x.key)}</span>
              <span className="font-semibold tabular-nums">{n.format(x.value)}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}
