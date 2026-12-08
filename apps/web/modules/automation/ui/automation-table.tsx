/**
 * Server-rendered pieces of the automation screens (automation spec 5): the detail header with the
 * section tabs and the stats strip in the back-office look (owner review, November 2026; the list
 * renders in its page with the kit), and the plain-words summaries of a trigger and a step offset.
 * Every string comes from the `automation` catalogue through `labels`; times are Europe/Brussels.
 */
import Link from "next/link";
import { type At, type Definition, type Filter } from "@beam/core/automation";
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

/** How it is going, on one line: the people in it (`v_automation_stats`), its mails and the bookings they brought; failures only when there are any. */
export function StatLine({ stats, mails, bookings, l, locale }: { stats: Record<"activeCount" | "completedCount" | "failed7d", number>; mails: Record<"sent" | "tracked" | "opened" | "clicked", number> | null; bookings: number; l: Labels; locale: string }) {
  const pct = (n: number, of: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(n / of);
  const items: [string, string | number][] = [
    ["stat_active", stats.activeCount],
    ["stat_completed", stats.completedCount],
    ...(mails ? ([["stat_mails", mails.sent]] as [string, number][]) : []),
    ...(mails?.tracked ? ([["stat_opened", pct(mails.opened, mails.tracked)], ["stat_clicked", pct(mails.clicked, mails.tracked)], ["stat_bookings", bookings]] as [string, number | string][]) : []),
    ...(stats.failed7d ? ([["stat_failed_7d", stats.failed7d]] as [string, number][]) : []),
  ];
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-[0.8125rem]" data-testid="automation-stats">
      {items.map(([key, n]) => (
        <div key={key} className="flex items-baseline gap-1.5">
          <dd className={`order-first font-semibold tabular-nums ${key === "stat_failed_7d" ? "text-[var(--status-bad)]" : ""}`}>{n}</dd>
          <dt className="text-muted-foreground">{l[`detail.${key}`]}</dt>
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

/** Minutes in words: "7 dagen", "1 dag 2 uur". */
export function duration(minutes: number, locale: string): string {
  const m = Math.abs(minutes);
  const parts = [["day", Math.floor(m / 1440)], ["hour", Math.floor((m % 1440) / 60)], ["minute", m % 60]] as const;
  return parts
    .filter(([, n]) => n)
    .map(([unit, n]) => new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(n))
    .join(" ");
}

/** When a step runs, in words: "7 dagen voor de datum, om 10:00", "Meteen na de start". */
export function describeAt(at: At, l: Labels, locale: string): string {
  const side = at.minutes === 0 ? "now" : at.minutes < 0 ? "before" : "after";
  const words = fill(l[`detail.at_${at.from}_${side}`], { time: duration(at.minutes, locale) });
  return at.snap_to ? fill(l["detail.at_snap"], { when: words, time: at.snap_to }) : words;
}
