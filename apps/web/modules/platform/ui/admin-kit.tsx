/**
 * The back-office page kit (owner review, November 2026; restyled in the back-office design,
 * `docs/design/back-office.md`): the few building blocks every data page uses, so pages look and
 * read the same. A page has one header (title, one line of context, at most one primary action
 * and a couple of quiet secondary ones), one toolbar (segmented filters, a period switch, a
 * search), and its data in hairline surfaces: tables with a light grey header row of small
 * uppercase labels and right-aligned figures, status shown as a pill with a coloured dot. Server
 * components, no client state; the visual primitives themselves live in `@beam/ui`.
 */
import type { Route } from "next";
import type { UrlObject } from "node:url";
import Link from "next/link";
import type { ReactNode } from "react";
import { HatchedBar, NavIcon, SegmentedTabs, StatusPill as UiStatusPill, cn, type StatusTone, type StepFormLabels } from "@beam/ui";

type Href = Route | UrlObject;

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 md:flex-nowrap" data-slot="page-header">
      <div className="grid min-w-0 gap-1">
        <h1>{title}</h1>
        {description ? <p className="max-w-2xl text-[0.8125rem] text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 md:max-w-[65%] md:shrink-0 md:justify-end">{actions}</div> : null}
    </header>
  );
}

export function PrimaryAction({ href, children, ...rest }: { href: Href; children: ReactNode; "data-testid"?: string }) {
  return (
    <Link href={href} {...rest} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[0.8125rem] font-semibold text-primary-foreground shadow-[var(--bo-shadow)] hover:opacity-90">
      {children}
    </Link>
  );
}

export function SecondaryAction({ href, children }: { href: Href; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[0.8125rem] font-semibold shadow-[var(--bo-shadow)] hover:bg-muted">
      {children}
    </Link>
  );
}

/**
 * The "⋯" menu of a page header: the secondary destinations and actions, so the header keeps one
 * primary action. A native `<details>`; the admin shell's `AutoFilter` closes it on Escape or a
 * click outside.
 */
export function MoreMenu({ label, items }: { label: string; items: { key: string; href: Href; label: ReactNode }[] }) {
  if (!items.length) return null;
  const item = "block rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap hover:bg-muted";
  return (
    <details className="relative" data-popover="" data-testid="page-more-menu">
      <summary aria-label={label} title={label} className="grid size-9 cursor-pointer list-none place-items-center rounded-lg border border-border bg-card text-muted-foreground shadow-[var(--bo-shadow)] hover:bg-muted hover:text-foreground [&::-webkit-details-marker]:hidden">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-4">
          <circle cx="5" cy="12" r="1.75" />
          <circle cx="12" cy="12" r="1.75" />
          <circle cx="19" cy="12" r="1.75" />
        </svg>
      </summary>
      <ul className="absolute right-0 z-20 mt-1.5 grid min-w-48 gap-0.5 rounded-xl border border-border bg-card p-1.5 text-[0.8125rem] shadow-lg">
        {items.map((it) => (
          <li key={it.key}>
            <Link href={it.href} className={item}>
              {it.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The look of a row in `ActionMenu`: links and dialog triggers alike. */
export const menuItem = "flex h-8 w-full items-center rounded-md px-2.5 text-left text-[0.8125rem] font-medium whitespace-nowrap hover:bg-muted";

/** A labelled "Actions" button that opens a list of rows (links or pop-up triggers styled with `menuItem`); closed by the shell on Escape or a click outside. */
export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="relative" data-popover="" data-testid="action-menu">
      <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[0.8125rem] font-semibold hover:bg-muted [&::-webkit-details-marker]:hidden">
        {label}
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="absolute right-0 z-20 mt-1.5 grid min-w-56 gap-0.5 rounded-xl border border-border bg-card p-1.5 shadow-lg">{children}</div>
    </details>
  );
}

/** A row of filters and switches above the data. */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}

/** A segmented control of links (one active); `label` names it for screen readers. */
export function Segmented({ label, items }: { label: string; items: { key: string; label: ReactNode; href: Href; active: boolean; count?: number; icon?: string }[] }) {
  return <SegmentedTabs label={label} items={items} linkAs={Link} />;
}

/** Previous / label / next, for weeks, days or months. */
export function PeriodSwitch({ label, previous, next, today, todayLabel, previousLabel, nextLabel }: { label: ReactNode; previous: Href; next: Href; today?: Href; todayLabel?: string; previousLabel: string; nextLabel: string }) {
  const btn = "grid h-8 min-w-8 place-items-center rounded-md px-2 text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-0.5 text-[0.8125rem] shadow-[var(--bo-shadow)]">
      <Link href={previous} aria-label={previousLabel} className={btn}>
        <NavIcon icon="chevron-left" className="size-4" />
      </Link>
      <span className="px-1.5 font-semibold whitespace-nowrap">{label}</span>
      <Link href={next} aria-label={nextLabel} className={btn}>
        <NavIcon icon="chevron-right" className="size-4" />
      </Link>
      {today && todayLabel ? (
        <Link href={today} className="ml-0.5 rounded-md px-2.5 py-1 font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
          {todayLabel}
        </Link>
      ) : null}
    </div>
  );
}

/** The status colours (ok, warn, bad, info, member, gold, full, muted) of `@beam/ui`. */
export type Tone = StatusTone;

/** A status as a pill with a coloured dot (`@beam/ui`'s `StatusPill`). */
export function StatusPill({ tone, children, className, live }: { tone: Tone; children: ReactNode; className?: string; live?: boolean }) {
  return (
    <UiStatusPill tone={tone} className={className} live={live}>
      {children}
    </UiStatusPill>
  );
}

/** A hairline surface (white, 12px corners, a very soft shadow); `flush` drops the padding for tables. */
export function Surface({ children, className, flush = false, ...rest }: { children: ReactNode; className?: string; flush?: boolean } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("rounded-xl border border-border bg-card shadow-[var(--bo-shadow)]", !flush && "p-5", flush && "overflow-hidden", className)} {...rest}>
      {children}
    </section>
  );
}

/** A thin occupancy bar with the figure next to it (booked/capacity): gold, orange from 75%, navy when full, free places hatched. */
export function OccupancyBar({ taken, capacity, full }: { taken: number; capacity: number; full?: boolean }) {
  const pct = capacity ? Math.min(100, Math.round((taken / capacity) * 100)) : 0;
  return (
    <span className="flex items-center gap-2.5">
      <HatchedBar value={taken} max={capacity} tone={full ? "full" : pct >= 75 ? "warn" : "gold"} className="w-24" />
      <span className="font-semibold tabular-nums">
        {taken}
        <span className="font-normal text-muted-foreground">/{capacity}</span>
      </span>
    </span>
  );
}

/** The labels of `StepForm` (`@beam/ui`), the Typeform-style long forms, from `platform.step_form`. */
export function stepFormLabels(tr: (key: string, params?: Record<string, string | number>) => string): StepFormLabels {
  const t = (k: string) => tr(`platform.step_form.${k}`);
  return {
    next: t("next"),
    previous: t("previous"),
    progress: tr("platform.step_form.progress", { current: "{current}", total: "{total}" }),
    review: t("review"),
    reviewIntro: t("review_intro"),
    edit: t("edit"),
    enterHint: t("enter_hint"),
    yes: t("yes"),
    no: t("no"),
  };
}

/** Column header cell (a light grey row of small uppercase labels) and body cell classes for hairline data tables. */
export const th = "bg-muted px-3 py-2.5 text-left text-[0.6875rem] font-semibold tracking-[0.06em] whitespace-nowrap text-muted-foreground uppercase first:pl-5 last:pr-5";
export const td = "px-3 py-3 align-middle first:pl-5 last:pr-5";
