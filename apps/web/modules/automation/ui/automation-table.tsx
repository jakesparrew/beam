/**
 * Server-rendered pieces of the automation screens (automation spec 5): the detail header with the
 * section tabs and the stats strip in the back-office look (owner review, November 2026; the list
 * renders in its page with the kit), and the plain-words summaries of a trigger and a step offset.
 * Every string comes from the `automation` catalogue through `labels`; times are Europe/Brussels.
 */
import Link from "next/link";
import { type At, type Definition, type Filter, type Step } from "@beam/core/automation";
import { AutomationStatusBadge, fill, type Labels } from "./outcome-badge";

type AutomationStatus = "draft" | "active" | "paused" | "archived";

export type AutomationTab = "overview" | "edit" | "builder" | "versions" | "enrolments" | "runs";

/** Title, status badge and the section tabs of one automation (links; the current one is marked). */
export function AutomationHeader({
  id,
  name,
  status,
  current,
  l,
  actions,
}: {
  id: string;
  name: string;
  status: AutomationStatus;
  current: AutomationTab;
  l: Labels;
  actions?: React.ReactNode;
}) {
  const tabs: { key: AutomationTab; href: string }[] = [
    { key: "overview", href: `/admin/automations/${id}` },
    { key: "builder", href: `/admin/automations/${id}/builder` },
    { key: "enrolments", href: `/admin/automations/${id}/enrolments` },
    { key: "runs", href: `/admin/automations/${id}/runs` },
    { key: "versions", href: `/admin/automations/${id}/versions` },
    { key: "edit", href: `/admin/automations/${id}/edit` },
  ];
  return (
    <div className="grid gap-4">
      <Link href="/admin/automations" className="w-fit text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">
        ← {l["list.title"] ?? l["common.back"]}
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <h1 className="flex flex-wrap items-center gap-3">
          {name}
          <AutomationStatusBadge status={status} label={l[`status.${status}`] ?? status} />
        </h1>
        {actions}
      </header>
      <nav aria-label={l["detail.tabs_label"]} className="flex w-fit max-w-full flex-wrap rounded-lg bg-muted p-0.5 text-[0.8125rem] font-medium">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href as never}
            aria-current={t.key === current ? "page" : undefined}
            className={`rounded-md px-3 py-1 whitespace-nowrap ${t.key === current ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            {l[`detail.tab_${t.key}`]}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** The stats tiles of `v_automation_stats`. */
export function StatTiles({ stats, l }: { stats: Record<"activeCount" | "completedCount" | "entered7d" | "sent7d" | "failed7d", number>; l: Labels }) {
  const tiles = [
    ["stat_active", stats.activeCount],
    ["stat_completed", stats.completedCount],
    ["stat_entered_7d", stats.entered7d],
    ["stat_sent_7d", stats.sent7d],
    ["stat_failed_7d", stats.failed7d],
  ] as const;
  return (
    <dl className="grid grid-cols-2 divide-border rounded-xl border border-border bg-card sm:grid-cols-5 sm:divide-x" data-testid="automation-stats">
      {tiles.map(([key, n]) => (
        <div key={key} className="grid content-start gap-0.5 px-5 py-3">
          <dt className="text-[0.75rem] font-medium text-muted-foreground">{l[`detail.${key}`]}</dt>
          <dd className={`text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] tabular-nums ${key === "stat_failed_7d" && n > 0 ? "text-[var(--status-bad)]" : ""}`}>{n}</dd>
        </div>
      ))}
    </dl>
  );
}

function filterWords(where: Filter | undefined, l: Labels): string {
  if (!where) return "";
  return Object.entries(where)
    .map(([path, v]) => {
      if (v === null || typeof v !== "object") return `${path} ${l["editor.op.eq"]} ${String(v)}`;
      return Object.entries(v)
        .map(([op, x]) => `${path} ${l[`editor.op.${op}`] ?? op} ${Array.isArray(x) ? x.join(", ") : String(x)}`)
        .join(", ");
    })
    .join("; ");
}

/** When it starts, in plain words ("Someone books"); an event without its own words shows its name. */
export function triggerWords(trigger: unknown, l: Labels, segmentNames: Record<string, string> = {}): string {
  const t = (trigger ?? {}) as { event?: string | string[]; segment_enter?: string };
  if (t.segment_enter) return fill(l["detail.trigger_segment"], { segment: segmentNames[t.segment_enter] ?? t.segment_enter });
  const kinds = ([] as string[]).concat(t.event ?? []);
  if (!kinds.length) return l["detail.trigger_manual"] ?? "";
  return kinds.map((k) => l[`when.${k.replaceAll(".", "_")}`] ?? fill(l["detail.trigger_event"], { kinds: k })).join(" / ");
}

/** `triggerWords` with the trigger's conditions: "Someone books, only if data.kind equals event". */
export function describeTrigger(def: Definition, l: Labels, segmentNames: Record<string, string> = {}): string {
  const t = def.trigger;
  const base = triggerWords(t, l, segmentNames);
  const where = "event" in t ? filterWords(t.where, l) : "";
  return where ? `${base}, ${fill(l["detail.trigger_where"], { conditions: where })}` : base;
}

/** A step offset in words: "+1 d 2 h after the enrolment", "-7 d from the event date at 10:00". */
export function describeAt(at: At | undefined, l: Labels): string {
  if (!at) return l["editor.at_none"] ?? "";
  const sign = at.minutes < 0 ? "-" : "+";
  const m = Math.abs(at.minutes);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const min = m % 60;
  const parts = [d ? `${d} d` : "", h ? `${h} h` : "", min || (!d && !h) ? `${min} min` : ""].filter(Boolean).join(" ");
  const from = l[`editor.at_${at.from}`] ?? at.from;
  return `${sign}${parts} · ${from}${at.snap_to ? ` · ${at.snap_to}` : ""}`;
}
