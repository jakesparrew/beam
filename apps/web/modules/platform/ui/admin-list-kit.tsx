/**
 * List-page additions to the back-office page kit (`./admin-kit`, owner review November 2026):
 * the toolbar's wide search field, a native `<details>` disclosure for the rarely used filters
 * (with the number of active ones) or a period, a compact KPI strip, a one-line notice, a small
 * back link and the initials avatar of a person. Server components, no client state: the fields
 * sit inside a `<form method="get" data-auto-filter>` and apply through `AutoFilter`.
 */
import type { Route } from "next";
import type { UrlObject } from "node:url";
import Link from "next/link";
import type { ReactNode } from "react";
import { TONE_SOLID, cn } from "@beam/ui";
import type { Tone } from "./admin-kit";
import { ListSearch } from "./list-search";

type Href = Route | UrlObject;

/** Field classes inside a disclosure panel (a select or a date input). */
export const fieldClass = "h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[0.8125rem] text-foreground";

/** The search of a list, in its filter form: staff type in the top bar, the active text shows here as a chip. */
export function SearchField({ label, placeholder, defaultValue, name }: { label: string; placeholder: string; defaultValue?: string | undefined; name?: string }) {
  return <ListSearch placeholder={placeholder} defaultValue={defaultValue ?? ""} {...(name ? { name } : {})} removeLabel={label} />;
}

/**
 * A toolbar disclosure ("Filters", "Periode"): a quiet button that opens a small panel. `count`
 * shows how many of its filters are active; `value` names the current choice (a period).
 */
export function Disclosure({
  label,
  count,
  value,
  clear,
  children,
  align = "left",
  icon,
  compact = false,
}: {
  label: string;
  count?: number;
  value?: ReactNode;
  clear?: { href: Href; label: string } | null;
  children: ReactNode;
  align?: "left" | "right";
  icon?: ReactNode;
  /** Only the icon below `lg` (the label stays for screen readers). */
  compact?: boolean;
}) {
  return (
    <details className="relative" data-popover="">
      <summary title={label} className="flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[0.8125rem] font-semibold whitespace-nowrap hover:bg-muted [&::-webkit-details-marker]:hidden">
        {icon}
        <span className={cn(compact && "max-lg:sr-only")}>{label}</span>
        {value ? <span className="font-normal text-muted-foreground">{value}</span> : null}
        {count ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[0.6875rem] text-primary-foreground">{count}</span> : null}
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5 text-muted-foreground">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className={cn("absolute z-20 mt-1.5 grid w-72 max-w-[calc(100vw-2rem)] gap-3 rounded-xl border border-border bg-card p-4 shadow-lg", align === "right" ? "right-0" : "left-0")}>
        {children}
        {clear ? (
          <Link href={clear.href} className="w-fit text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
            {clear.label}
          </Link>
        ) : null}
      </div>
    </details>
  );
}

/** A labelled field inside a disclosure panel. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-[0.75rem] font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

export type ToolbarLabels = { search: string; filters: string; clearAll: string; remove: string };

/** The shared labels of `ListToolbar`, from `platform.table`. */
export function listToolbarLabels(tr: (key: string) => string): ToolbarLabels {
  return { search: tr("platform.table.search"), filters: tr("platform.table.filters"), clearAll: tr("platform.table.clear_all"), remove: tr("platform.table.remove_filter") };
}

/** A quick filter of the chip row (one active), with an optional count. */
export type ToolbarChip = { key: string; label: ReactNode; href: Href; active: boolean; count?: number };
/** An applied filter shown as a removable chip; `href` is the list without it. */
export type AppliedFilter = { key: string; label: ReactNode; value?: ReactNode; href: Href };

/**
 * The toolbar of every back-office list (owner reviews, November and December 2026): one row with
 * the page title (below `lg`; on a wide screen the top bar already shows it), the three or four
 * most used views as chips, the active search and filters as removable chips, and on the right an
 * optional `aside` (a period switch), the "Filters" popover and the page's `actions`. Staff search
 * the list from the top bar (`ListSearch`). The fields sit in one GET form with `data-auto-filter`,
 * so every URL keeps working and fields apply as they change; `hidden` carries the query params the
 * visible fields do not.
 */
export function ListToolbar({
  labels,
  title,
  actions,
  search,
  hidden,
  filters,
  chips,
  applied = [],
  clearAll,
  aside,
  className,
}: {
  labels: ToolbarLabels;
  title?: ReactNode;
  actions?: ReactNode;
  search?: { placeholder: string; defaultValue?: string | undefined; name?: string; label?: string };
  hidden?: Record<string, string | undefined>;
  filters?: { count: number; children: ReactNode; label?: string };
  chips?: { label: string; items: ToolbarChip[] };
  applied?: AppliedFilter[];
  clearAll?: Href | null;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2.5", className)} data-slot="list-toolbar">
      {title ? <h1 className="order-1 lg:sr-only">{title}</h1> : null}
      <form data-auto-filter="" method="get" className="order-3 flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-2 md:order-2 md:w-auto md:flex-1">
        {Object.entries(hidden ?? {}).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
        {chips?.items.length ? (
          <nav aria-label={chips.label} className="flex flex-wrap items-center gap-1.5">
            {chips.items.map((c) => (
              <Link
                key={c.key}
                href={c.href}
                aria-current={c.active ? "true" : undefined}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[0.75rem] font-medium whitespace-nowrap transition-colors",
                  c.active ? "border-[var(--bo-gold)]/45 bg-[var(--status-gold-soft)] text-[var(--status-gold)]" : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground",
                )}
              >
                {c.label}
                {c.count !== undefined ? <span className={cn("tabular-nums", c.active ? "text-[var(--status-gold)]/70" : "text-muted-foreground/70")}>{c.count}</span> : null}
              </Link>
            ))}
          </nav>
        ) : null}
        {search ? <ListSearch placeholder={search.placeholder} defaultValue={search.defaultValue ?? ""} {...(search.name ? { name: search.name } : {})} removeLabel={labels.remove} /> : null}
        {applied.map((a) => (
          <Link key={a.key} href={a.href} className="inline-flex h-7 items-center gap-1 rounded-full bg-muted pr-1.5 pl-2.5 text-[0.75rem] whitespace-nowrap hover:bg-[var(--bo-track)]" data-applied-filter={a.key}>
            <span className="text-muted-foreground">
              {a.label}
              {a.value !== undefined ? ":" : ""}
            </span>
            {a.value !== undefined ? <span className="font-semibold text-foreground">{a.value}</span> : null}
            <span aria-hidden="true" className="ml-0.5 grid size-4 place-items-center rounded-full text-muted-foreground">
              ×
            </span>
            <span className="sr-only">{labels.remove}</span>
          </Link>
        ))}
        {applied.length > 1 && clearAll ? (
          <Link href={clearAll} className="ml-1 text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
            {labels.clearAll}
          </Link>
        ) : null}
        {aside || filters ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {aside}
            {filters ? (
              <Disclosure
                label={filters.label ?? labels.filters}
                count={filters.count}
                align="right"
                compact
                icon={
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4 text-muted-foreground">
                    <path d="M4 6h16M7 12h10M10 18h4" />
                  </svg>
                }
              >
                {filters.children}
              </Disclosure>
            ) : null}
          </div>
        ) : null}
      </form>
      {actions ? <div className="order-2 ml-auto flex items-center gap-2 md:order-3 md:ml-0">{actions}</div> : null}
    </div>
  );
}

export type Kpi ={ key: string; label: string; value: ReactNode; sub?: ReactNode; href?: Href; tone?: Tone };

/** Key figures in one slim hairline row (two by two on a phone): the label, then the figure with its note beside it. */
export function KpiStrip({ items, ...rest }: { items: Kpi[] } & React.HTMLAttributes<HTMLElement>) {
  const tone: Partial<Record<Tone, string>> = { bad: "text-[var(--status-bad)]", warn: "text-[var(--status-warn)]", ok: "text-[var(--status-ok)]" };
  return (
    <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border shadow-[var(--bo-shadow)] lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none" {...rest}>
      {items.map((k) => {
        const body = (
          <>
            <span className="flex items-center gap-1.5 text-[0.75rem] font-medium text-muted-foreground">
              {k.tone ? <span aria-hidden="true" className={cn("size-1.5 rounded-full", TONE_SOLID[k.tone])} /> : null}
              {k.label}
            </span>
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className={cn("text-[1.125rem] leading-6 font-semibold tracking-[-0.015em] tabular-nums", k.tone && tone[k.tone])}>{k.value}</span>
              {k.sub ? <span className="text-[0.75rem] text-muted-foreground">{k.sub}</span> : null}
            </span>
          </>
        );
        const cell = "grid content-start gap-0.5 bg-card px-4 py-2.5 last:odd:col-span-2 lg:last:odd:col-span-1";
        return k.href ? (
          <Link key={k.key} href={k.href} className={cn(cell, "transition-colors hover:bg-[var(--bo-row-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring")} data-kpi={k.key}>
            {body}
          </Link>
        ) : (
          <div key={k.key} className={cell} data-kpi={k.key}>
            {body}
          </div>
        );
      })}
    </section>
  );
}

/** One calm line above the data: a coloured dot, the message and its link. */
export function Notice({ tone, children, action, ...rest }: { tone: Tone; children: ReactNode; action?: { href: Href; label: string } } & React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-border bg-card px-3.5 py-2 text-[0.8125rem] shadow-[var(--bo-shadow)]" {...rest}>
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", TONE_SOLID[tone])} />
      <span>{children}</span>
      {action ? (
        <Link href={action.href} className="font-semibold text-[var(--status-gold)] hover:underline">
          {action.label} →
        </Link>
      ) : null}
    </p>
  );
}

/** A small "← Facturen" link above a page header, for pages reached from another page. */
export function BackLink({ href, children }: { href: Href; children: ReactNode }) {
  return (
    <Link href={href} className="w-fit text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">
      ← {children}
    </Link>
  );
}

/** The initials of a name in a small round avatar (decorative: the name sits next to it). */
export function Initials({ name }: { name: string | null | undefined }) {
  const letters =
    (name ?? "")
      .split(/[\s-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => Array.from(w)[0]!.toUpperCase())
      .join("") || "–";
  return (
    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[0.6875rem] font-semibold text-muted-foreground">
      {letters}
    </span>
  );
}

/** Classes that make a whole table row open the link in its first cell (`tr` gets `rowClass`). */
export const rowClass = "relative border-b border-border transition-colors last:border-b-0 hover:bg-[var(--bo-row-hover)]";
export const rowLink = "after:absolute after:inset-0 after:content-['']";
/** Lifts a second link or button of a clickable row above the row's link. */
export const aboveRow = "relative z-10";
