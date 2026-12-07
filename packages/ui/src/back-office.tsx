/**
 * Back-office design primitives (`docs/design/back-office.md`): stat card, chart card, status
 * pill, icon badge, segmented tabs, hatched capacity bar, stacked bar with legend and the
 * segmented mini progress. Server-safe (no hooks, no context), every string comes from the
 * caller, and the colours are the back-office tokens (`--status-*`, `--bo-*`) that
 * `apps/web/app/globals.css` defines inside the admin shell. Charts are plain HTML and CSS.
 */
import type { CSSProperties, ElementType, HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";
import { NavIcon } from "./components/nav-icon";

/** The semantic colours: ok (paid, confirmed), warn (attention), bad (overdue, no-show), info, member, gold (brand), full (navy), muted. */
export type StatusTone = "ok" | "warn" | "bad" | "info" | "member" | "gold" | "full" | "muted";

/** Soft background with readable text (4.5:1 or more): pills, soft icon tiles. */
const SOFT: Record<StatusTone, string> = {
  ok: "bg-[var(--status-ok-soft)] text-[var(--status-ok)]",
  warn: "bg-[var(--status-warn-soft)] text-[var(--status-warn)]",
  bad: "bg-[var(--status-bad-soft)] text-[var(--status-bad)]",
  info: "bg-[var(--status-info-soft)] text-[var(--status-info)]",
  member: "bg-[var(--status-member-soft)] text-[var(--status-member)]",
  gold: "bg-[var(--status-gold-soft)] text-[var(--status-gold)]",
  full: "bg-[var(--status-full)] text-white",
  muted: "bg-muted text-muted-foreground",
};

/** The solid colour of a tone: dots, bars, solid icon tiles (never text). */
export const TONE_SOLID: Record<StatusTone, string> = {
  ok: "bg-[var(--status-ok-solid)]",
  warn: "bg-[var(--status-warn-solid)]",
  bad: "bg-[var(--status-bad-solid)]",
  info: "bg-[var(--status-info-solid)]",
  member: "bg-[var(--status-member-solid)]",
  gold: "bg-[var(--status-gold-solid)]",
  full: "bg-[var(--status-full)]",
  muted: "bg-[var(--status-muted-solid)]",
};

const SHADOW = "shadow-[0_1px_2px_rgb(16_16_20/0.04)]";

// -------------------------------------------------------------------------------------------
// Status pill and icon badge
// -------------------------------------------------------------------------------------------

/** A status as a rounded pill with a coloured dot ("● Paid"); always pair the colour with a word. */
export function StatusPill({ tone, children, dot = true, live = false, className, ...rest }: { tone: StatusTone; children: ReactNode; dot?: boolean; /** Happening right now: the dot pulses. */ live?: boolean } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      data-slot="status-pill"
      className={cn("inline-flex h-5 items-center gap-1.5 rounded-full px-2 text-[0.6875rem] leading-none font-semibold whitespace-nowrap", SOFT[tone], className)}
      {...rest}
    >
      {dot ? <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", tone === "full" ? "bg-white" : TONE_SOLID[tone], live && "live-dot")} /> : null}
      {children}
    </span>
  );
}

/**
 * A day as a small calendar page: the weekday on the coloured strip, the day number, the month.
 * Gold for today, grey for a day that is over or empty. Decorative: the full date belongs in the
 * text beside it or in the label of the link around it. `date` is `YYYY-MM-DD`.
 */
export function DayTile({ date, locale, tone = "default", className }: { date: string; locale: string; tone?: "default" | "today" | "muted"; className?: string }) {
  const at = new Date(`${date}T12:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(at).replace(".", "");
  return (
    <span aria-hidden="true" data-slot="day-tile" className={cn("grid w-12 shrink-0 overflow-hidden rounded-lg border bg-card text-center leading-none", SHADOW, tone === "today" ? "border-[var(--bo-gold)]" : "border-border", className)}>
      <span className={cn("py-1 text-[0.625rem] font-semibold tracking-[0.06em] uppercase", tone === "today" ? "bg-[var(--bo-gold)] text-[var(--bo-navy)]" : tone === "muted" ? "bg-[var(--bo-track)] text-muted-foreground" : "bg-[var(--bo-navy)] text-white")}>{part({ weekday: "short" })}</span>
      <span className={cn("pt-1.5 text-[1.125rem] font-semibold tabular-nums", tone === "muted" ? "text-muted-foreground" : "text-foreground")}>{part({ day: "numeric" })}</span>
      <span className="pt-0.5 pb-1.5 text-[0.625rem] text-muted-foreground">{part({ month: "short" })}</span>
    </span>
  );
}

/** A small rounded tile holding an icon (a `NavIcon` name or an element); decorative. */
export function IconBadge({ icon, tone = "muted", variant = "soft", size = "md", className }: { icon: string | ReactNode; tone?: StatusTone; variant?: "soft" | "solid"; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="icon-badge"
      className={cn(
        "grid shrink-0 place-items-center",
        size === "sm" && "size-6 rounded-md [&_svg]:size-3.5",
        size === "md" && "size-8 rounded-lg [&_svg]:size-4",
        size === "lg" && "size-10 rounded-xl [&_svg]:size-5",
        variant === "solid" ? cn(TONE_SOLID[tone], "text-white") : SOFT[tone],
        className,
      )}
    >
      <NavIcon icon={icon} className="size-4" />
    </span>
  );
}

// -------------------------------------------------------------------------------------------
// Stat card
// -------------------------------------------------------------------------------------------

export type StatDelta = {
  direction: "up" | "down" | "flat";
  /** The change, already formatted ("+3", "+€120 (12%)"). */
  value: ReactNode;
  /** What it is compared with ("vs last week"). */
  label?: ReactNode;
  /** Whether a rise is good news (default) or bad news (no-shows, refunds). */
  goodWhen?: "up" | "down";
};

function DeltaLine({ delta }: { delta: StatDelta }) {
  const good = delta.direction !== "flat" && delta.direction === (delta.goodWhen ?? "up");
  const tone = delta.direction === "flat" ? "text-muted-foreground" : good ? "text-[var(--status-ok)]" : "text-[var(--status-bad)]";
  const chip = delta.direction === "flat" ? "bg-muted" : good ? "bg-[var(--status-ok-soft)]" : "bg-[var(--status-bad-soft)]";
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5" data-slot="stat-delta" data-direction={delta.direction}>
      <span className={cn("inline-flex items-center gap-1 font-semibold whitespace-nowrap", tone)}>
        <span aria-hidden="true" className={cn("grid size-4 place-items-center rounded-full", chip)}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-2.5">
            {delta.direction === "up" ? <path d="M4.5 11.5 11.5 4.5M6 4.5h5.5V10" /> : delta.direction === "down" ? <path d="M4.5 4.5l7 7M11.5 6v5.5H6" /> : <path d="M3.5 8h9" />}
          </svg>
        </span>
        {delta.value}
      </span>
      {delta.label ? " " : null}
      {delta.label ? <span className="whitespace-nowrap text-muted-foreground">{delta.label}</span> : null}
    </span>
  );
}

/** The "(i)" after a label; its text is the tooltip and the accessible name. */
export function InfoHint({ text }: { text: string }) {
  return (
    <span role="img" aria-label={text} title={text} className="inline-grid size-3.5 cursor-help place-items-center align-[-2px] text-muted-foreground/80">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className="size-3.5" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 7.25v4M8 4.9v.1" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/**
 * One key figure: label (with an optional info hint), a coloured icon tile in the corner, the
 * number large with tabular figures, then a delta against the previous period and/or a hint.
 */
export function StatCard({
  label,
  value,
  unit,
  icon,
  tone = "gold",
  delta,
  hint,
  info,
  className,
  ...rest
}: {
  label: ReactNode;
  value: ReactNode;
  /** A small muted word after the number ("places", "guests"). */
  unit?: ReactNode;
  icon?: string | ReactNode;
  tone?: StatusTone;
  delta?: StatDelta;
  hint?: ReactNode;
  info?: string;
} & HTMLAttributes<HTMLElement>) {
  return (
    <section data-slot="stat-card" className={cn("relative isolate overflow-hidden rounded-xl border border-border bg-card px-4 pt-3.5 pb-3.5", SHADOW, className)} {...rest}>
      <span aria-hidden="true" className="texture-dots pointer-events-none absolute top-0 right-0 -z-10 h-24 w-36 [mask-image:radial-gradient(ellipse_at_top_right,black_10%,transparent_70%)]" />
      <div className="flex items-start justify-between gap-2">
        <p className="line-clamp-2 min-w-0 pt-0.5 text-[0.8125rem] leading-snug font-medium text-muted-foreground">
          {label}
          {info ? (
            <>
              {" "}
              <InfoHint text={info} />
            </>
          ) : null}
        </p>
        {icon ? <IconBadge icon={icon} tone={tone} variant="solid" size="sm" /> : null}
      </div>
      <p className="mt-2.5 flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-[2rem] leading-[1.1] font-medium tracking-[-0.03em] text-foreground tabular-nums" data-slot="stat-value">
          {value}
        </span>
        {unit ? <span className="text-[0.8125rem] text-muted-foreground">{unit}</span> : null}
      </p>
      {delta || hint ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] text-muted-foreground">
          {delta ? <DeltaLine delta={delta} /> : null}
          {hint ? <span>{hint}</span> : null}
        </p>
      ) : null}
    </section>
  );
}

// -------------------------------------------------------------------------------------------
// Chart card
// -------------------------------------------------------------------------------------------

/**
 * A titled surface for a chart, a list or a table: title and muted subtitle on the left, compact
 * controls on the right, then the body. `flush` drops the body padding (tables, lists).
 */
export function ChartCard({
  title,
  subtitle,
  actions,
  icon,
  titleId,
  footer,
  flush = false,
  children,
  className,
  ...rest
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  icon?: string | ReactNode;
  /** The heading's id (the section is labelled by it, and links can jump to it). */
  titleId?: string;
  footer?: ReactNode;
  flush?: boolean;
  children?: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section data-slot="chart-card" aria-labelledby={titleId} className={cn("flex min-w-0 flex-col rounded-xl border border-border bg-card", SHADOW, className)} {...rest}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4 sm:flex-nowrap">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {icon ? <IconBadge icon={icon} size="sm" className="mt-px" /> : null}
          <div className="grid min-w-0 gap-0.5">
            <h2 id={titleId} className="scroll-mt-4 text-[0.9375rem] leading-6 font-semibold tracking-[-0.01em]">
              {title}
            </h2>
            {subtitle ? <p className="text-[0.75rem] text-muted-foreground">{subtitle}</p> : null}
          </div>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className={cn("min-w-0 flex-1", flush ? "pt-3" : "px-5 pt-4 pb-5")}>{children}</div>
      {footer ? <footer className="border-t border-border px-5 py-3 text-[0.75rem] text-muted-foreground">{footer}</footer> : null}
    </section>
  );
}

// -------------------------------------------------------------------------------------------
// Segmented tabs
// -------------------------------------------------------------------------------------------

export type SegmentedItem = {
  key: string;
  label: ReactNode;
  /** A string, or whatever `linkAs` accepts (a Next.js `UrlObject`). */
  href: string | object;
  active: boolean;
  icon?: string | ReactNode;
  count?: number;
};

/**
 * One choice among a few views, as links: `pill` is the compact segmented control (filters, a
 * period), `underline` the tab row under a page header, `chip` a wrapping row of rounded quick
 * filters for narrow places (the list toolbar's look). `linkAs` renders each item (pass
 * `next/link`'s `Link` for client navigation); props such as `data-testid` land on the `nav`.
 */
export function SegmentedTabs({
  label,
  items,
  variant = "pill",
  linkAs = "a",
  current = "true",
  className,
  ...rest
}: {
  label: string;
  items: SegmentedItem[];
  variant?: "pill" | "underline" | "chip";
  linkAs?: ElementType;
  /** The `aria-current` value of the active item. */
  current?: "true" | "page" | "date";
} & HTMLAttributes<HTMLElement>) {
  const Item = linkAs;
  return (
    <nav
      aria-label={label}
      data-slot="segmented-tabs"
      data-variant={variant}
      className={cn(
        variant === "pill" && "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-muted p-0.5",
        variant === "underline" && "flex max-w-full items-center gap-5 overflow-x-auto border-b border-border",
        variant === "chip" && "flex flex-wrap items-center gap-1.5",
        className,
      )}
      {...rest}
    >
      {items.map((it) => (
        <Item
          key={it.key}
          href={it.href}
          aria-current={it.active ? current : undefined}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors [&_svg]:size-3.5",
            variant === "pill" && cn("h-7 rounded-md px-2.5", it.active ? "bg-card text-foreground shadow-[0_1px_2px_rgb(16_16_20/0.08)] ring-1 ring-border" : "text-muted-foreground hover:text-foreground"),
            variant === "underline" && cn("-mb-px h-10 border-b-2 px-0.5", it.active ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"),
            variant === "chip" &&
              cn(
                "h-7 rounded-full border px-2.5 text-[0.75rem]",
                it.active ? "border-[var(--bo-gold)]/45 bg-[var(--status-gold-soft)] text-[var(--status-gold)]" : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground",
              ),
          )}
        >
          {it.icon ? <NavIcon icon={it.icon} className="size-3.5" /> : null}
          {it.label}
          {it.count !== undefined ? " " : null}
          {it.count !== undefined ? <span className={cn("tabular-nums", it.active ? "text-muted-foreground" : "text-muted-foreground/80")}>{it.count}</span> : null}
        </Item>
      ))}
    </nav>
  );
}

// -------------------------------------------------------------------------------------------
// Bars
// -------------------------------------------------------------------------------------------

const clampPct = (value: number, max: number) => (max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0);

/**
 * A capacity bar: the taken part solid, the remaining part hatched. Vertical (a chart column,
 * it fills its parent's height) or horizontal (a thin bar in a list row). Decorative: put the
 * figures in text or in the parent link's label.
 */
export function HatchedBar({ value, max, tone = "gold", orientation = "horizontal", className, style }: { value: number; max: number; tone?: StatusTone; orientation?: "horizontal" | "vertical"; className?: string; style?: CSSProperties }) {
  const pct = clampPct(value, max);
  // A booked place stays visible as a sliver even at 1 of 40.
  const shown = value > 0 ? Math.max(pct, orientation === "vertical" ? 3 : 4) : 0;
  if (orientation === "vertical") {
    return (
      <span aria-hidden="true" data-slot="hatched-bar" className={cn("texture-hatch relative block h-full w-full overflow-hidden rounded-t-lg rounded-b-[3px]", className)} style={style}>
        <span className={cn("bar-rise absolute inset-x-0 bottom-0 rounded-t-lg rounded-b-[3px]", TONE_SOLID[tone])} style={{ height: `${shown}%` }} />
      </span>
    );
  }
  return (
    <span aria-hidden="true" data-slot="hatched-bar" className={cn("texture-hatch relative block h-1.5 w-full overflow-hidden rounded-full", className)} style={style}>
      <span className={cn("bar-fill absolute inset-y-0 left-0 rounded-full", TONE_SOLID[tone])} style={{ width: `${shown}%` }} />
    </span>
  );
}

export type StackedSegment = { key: string; label: ReactNode; value: number; color: string; display?: ReactNode };

/**
 * Parts of a whole as thin rounded bars side by side (a gap between parts), the rest of `total`
 * hatched, with a dot legend underneath. `display` is the formatted value shown in the legend.
 */
export function StackedBar({ segments, total, legend = true, className }: { segments: StackedSegment[]; total?: number; legend?: boolean; className?: string }) {
  const sum = segments.reduce((n, s) => n + Math.max(0, s.value), 0);
  const whole = Math.max(total ?? sum, sum);
  const shown = segments.filter((s) => s.value > 0);
  return (
    <div data-slot="stacked-bar" className={cn("grid gap-3", className)}>
      <div aria-hidden="true" className="flex h-2 w-full gap-1">
        {shown.map((s) => (
          <span key={s.key} className="bar-fill h-full min-w-1.5 rounded-full" style={{ flexGrow: s.value, flexBasis: 0, background: s.color }} />
        ))}
        {whole > sum || !shown.length ? <span className="texture-hatch h-full rounded-full" style={{ flexGrow: whole > sum ? whole - sum : 1, flexBasis: 0 }} /> : null}
      </div>
      {legend ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[0.75rem]">
          {segments.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5 text-muted-foreground">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />
              <span>{s.label}</span>
              {s.display !== undefined ? " " : null}
              {s.display !== undefined ? <span className="font-semibold text-foreground tabular-nums">{s.display}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * A segmented mini progress ("▮▮▮▯▯"): `value` of `max` fills that share of `segments` ticks.
 * `label` is the accessible text; without it the bar is decorative.
 */
export function MiniProgress({ value, max, segments = 5, tone = "gold", label, className }: { value: number; max: number; segments?: number; tone?: StatusTone; label?: string; className?: string }) {
  const filled = max > 0 ? Math.min(segments, Math.round((value / max) * segments)) : 0;
  const lit = value > 0 && filled === 0 ? 1 : filled;
  return (
    <span data-slot="mini-progress" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cn("inline-flex items-center gap-[3px]", className)}>
      {Array.from({ length: segments }, (_, i) => (
        <span key={i} className={cn("h-3.5 w-1 rounded-full", i < lit ? TONE_SOLID[tone] : "bg-[var(--bo-track)]")} />
      ))}
    </span>
  );
}
