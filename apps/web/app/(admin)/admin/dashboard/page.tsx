import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChartCard, IconBadge, NavIcon, SegmentedTabs, cn } from "@beam/ui";
import { ACTION_CARD_KEYS, type ActionCardKey } from "@beam/core/ops";
import { formatDate, formatMoney, type Locale } from "@beam/core/i18n";
import { getSession } from "@/lib/auth";
import { flag } from "@/lib/flags";
import { translator } from "@/lib/i18n";
import type { AskExample } from "@/modules/ops/ai/queries";
import { getActionDashboard, type ActionCard as ActionCardData, type ActionCardRow } from "@/modules/ops/dashboard/queries";
import { DASHBOARD_PERMISSIONS } from "@/modules/ops/dashboard/cards";
import { dailyAccess, parseDay, shiftDay } from "@/modules/ops/dashboard/daily";
import { staffReadCtx } from "@/modules/ops/reports/queries";
import { brusselsDate } from "@/modules/ops/reports/revenue";
import { holdsAny } from "@/modules/ops/reports/registry";
import { ActionCard, type ActionCardRowView } from "@/modules/ops/ui/ActionCard";
import { CLIENT_FILTERS, DailyDashboard, dashboardHref, type CapacityView, type ClientFilter, type DashboardQuery } from "@/modules/ops/ui/DailyDashboard";

/**
 * `/admin/dashboard` in the back-office design (`docs/design/back-office.md`): a greeting with the
 * day switch and the two daily actions; then the day (owner requirements 6, `?day=YYYY-MM-DD`,
 * today by default): stat cards, the capacity chart (`?chart=day` for the day, the week by
 * default), revenue and sessions to fill (`DailyDashboard`), with "To follow up", the action
 * cards (ops spec 5, rules 22a-33), at the end of the main column; and a right rail with the
 * day's sessions, who is coming and, for staff who may use it, the assistant. `?view=week`
 * widens the card horizons (rule 22b); `?card=<key>` opens one card's list (50 rows).
 * `reports.read` or `tasks.all`; blocks and cards are filtered by their own permission.
 */
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
/** The three questions the assistant card suggests (short chip, full question on the ask page). */
const ASSISTANT_CHIPS: readonly AskExample[] = ["contact_week", "top_revenue", "month_change"];

type Tr = (key: string, params?: Record<string, string | number>) => string;

/** Morning before 12:00, afternoon before 18:00, evening after (Brussels). */
function dayPart(now: Date): "morning" | "afternoon" | "evening" {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Brussels", hour: "2-digit", hourCycle: "h23" }).format(now));
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}
const DATED_FLAG_CARDS: ReadonlySet<ActionCardKey> = new Set(["memberships_expiring", "unused_packages_expiring", "overdue_privacy_requests"]);

function rowText(card: ActionCardKey, row: ActionCardRow, locale: Locale, tr: Tr): string {
  const p = row.params;
  const date = typeof p.date === "string" ? formatDate(p.date.length === 10 ? p.date : new Date(p.date), locale) : "-";
  const params: Record<string, string | number> = {
    date,
    amount: typeof p.amount === "number" ? formatMoney(p.amount, locale) : "-",
    remaining: p.remaining ?? "-",
    total: p.total ?? "-",
    days: p.days ?? "-",
    kind: typeof p.kind === "string" ? tr(`ops.privacy.kind.${p.kind}`) : "-",
    company: p.company ?? "-",
    stage: p.stage ?? "-",
    guests: p.guests ?? "-",
  };
  return tr(`ops.dashboard.card.${card}.row`, params);
}

function rowFlag(card: ActionCardKey, row: ActionCardRow, now: Date, label: string): string | undefined {
  if (!DATED_FLAG_CARDS.has(card) || typeof row.params.date !== "string") return undefined;
  const at = new Date(row.params.date.length === 10 ? `${row.params.date}T12:00:00Z` : row.params.date);
  return at.getTime() - now.getTime() < 5 * DAY ? label : undefined;
}

function rowHref(card: ActionCardKey, row: ActionCardRow): Route | null {
  if (card === "overdue_tasks") return "/admin/tasks";
  return row.personId ? (`/admin/persons/${row.personId}` as Route) : null;
}

/** The assistant in the rail: the ask page (`ai.use`, `ff_ops_ai`) or, else, the website assistant's pages (`assistant.read`). */
function AssistantCard({ mode, greeting, tr }: { mode: "ask" | "assistant"; greeting: string; tr: Tr }) {
  const chips =
    mode === "ask"
      ? ASSISTANT_CHIPS.map((key) => ({ key, label: tr(`ops.dashboard.assistant.chip_${key}`), href: { pathname: "/admin/dashboard/ask", query: { q: tr(`ops.ask.example.${key}`) } } }))
      : [
          { key: "overview", label: tr("assistant.nav.section"), href: { pathname: "/admin/assistant" as Route } },
          { key: "conversations", label: tr("assistant.nav.conversations"), href: { pathname: "/admin/assistant/conversations" as Route } },
        ];
  return (
    <section aria-labelledby="dashboard-assistant-title" className="relative isolate overflow-hidden rounded-xl border border-border bg-card px-4 pt-5 pb-4 shadow-[var(--bo-shadow)]" data-testid="dashboard-assistant">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-24 bg-[linear-gradient(180deg,var(--status-gold-soft),transparent)]" />
      <span aria-hidden="true" className="texture-dots absolute top-0 right-0 -z-10 h-20 w-28 [mask-image:radial-gradient(ellipse_at_top_right,black_10%,transparent_70%)]" />
      <div className="grid justify-items-center gap-1.5 text-center">
        <IconBadge icon="sparkles" tone="gold" variant="solid" size="lg" className="rounded-full shadow-[0_6px_16px_-6px_rgb(201_151_58/0.7)]" />
        <h2 id="dashboard-assistant-title" className="mt-1.5 text-[0.9375rem] font-semibold tracking-[-0.01em]">
          {greeting}
        </h2>
        <p className="text-[0.75rem] text-muted-foreground">{tr(mode === "ask" ? "ops.dashboard.assistant.intro_ask" : "ops.dashboard.assistant.intro_assistant")}</p>
        <ul className="mt-2 flex flex-wrap justify-center gap-1.5">
          {chips.map((c) => (
            <li key={c.key}>
              <Link href={c.href} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[0.75rem] font-medium shadow-[var(--bo-shadow)] hover:border-[var(--bo-gold)] hover:bg-[var(--bo-row-hover)]">
                <NavIcon icon={mode === "ask" ? "sparkles" : "arrow-right"} className="size-3.5 text-[var(--bo-gold)]" />
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
        {mode === "ask" ? (
          <form action="/admin/dashboard/ask" method="get" className="relative mt-3 w-full">
            <label htmlFor="dashboard-ask" className="sr-only">
              {tr("ops.ask.label")}
            </label>
            <input id="dashboard-ask" name="q" type="text" required minLength={3} maxLength={500} autoComplete="off" placeholder={tr("ops.dashboard.assistant.placeholder")} className="w-full pr-11 text-[0.8125rem]" />
            <button type="submit" aria-label={tr("ops.ask.submit")} className="absolute top-1 right-1 grid size-7 place-items-center rounded-md bg-primary text-primary-foreground hover:opacity-90">
              <NavIcon icon="arrow-up" className="size-4" />
            </button>
          </form>
        ) : null}
      </div>
    </section>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ view?: string; card?: string; day?: string; who?: string; chart?: string }> }) {
  const ctx = await staffReadCtx();
  if (!holdsAny(ctx.actor, ...DASHBOARD_PERMISSIONS)) notFound();
  const sp = await searchParams;
  const view = sp.view === "week" ? "week" : "today";
  const expand = (ACTION_CARD_KEYS as readonly string[]).includes(sp.card ?? "") ? (sp.card as ActionCardKey) : undefined;
  const tr = translator(ctx.locale);
  const session = await getSession();
  const firstName = (session?.user.name ?? "").split(" ")[0] || "";
  const day = parseDay(sp.day, ctx.now);
  const today = brusselsDate(ctx.now);
  const who: ClientFilter = (CLIENT_FILTERS as readonly string[]).includes(sp.who ?? "") ? (sp.who as ClientFilter) : "all";
  const chart: CapacityView = sp.chart === "day" ? "day" : "week";
  const q: DashboardQuery = { day, today, who, chart, view };
  const cards = await getActionDashboard(ctx, { view, expand });
  const errors = Object.fromEntries(["unauthorized", "forbidden", "validation", "not_found", "conflict", "rate_limited"].map((c) => [c, tr(`platform.errors.${c}`)]));
  const part = dayPart(ctx.now);
  const greeting = tr(`ops.dashboard.overview.greeting_${part}`, { name: firstName });
  const canAsk = holdsAny(ctx.actor, "ai.use") && holdsAny(ctx.actor, "reports.read") && (await flag("ff_ops_ai", ctx.actor).catch(() => false));
  const assistant = canAsk ? "ask" : holdsAny(ctx.actor, "assistant.read") ? "assistant" : null;
  const shown: ActionCardData[] = expand ? cards.filter((c) => c.key === expand) : cards;
  // Lists that ask for something come first; the empty ones are only named, not drawn as rows.
  const busy = shown.filter((c) => c.count > 0);
  const quiet = shown.filter((c) => c.count === 0);
  const cardHref = (key: ActionCardKey) => ({ pathname: "/admin/dashboard" as Route, query: (view === "week" ? { view, card: key } : { card: key }) as Record<string, string> });
  const viewHref = (v: "today" | "week") => (expand ? { pathname: "/admin/dashboard" as Route, query: v === "week" ? { view: v, card: expand } : { card: expand } } : dashboardHref(q, { view: v }, "dashboard-follow-up"));
  const listed = [...busy, ...(expand ? quiet : [])];

  const followUp = (
    <ChartCard
      title={tr("ops.dashboard.overview.to_do")}
      subtitle={tr("ops.dashboard.overview.to_do_hint")}
      titleId="dashboard-follow-up"
      flush
      actions={
        <SegmentedTabs
          label={tr("ops.nav.dashboard")}
          data-testid="dashboard-view"
          current="page"
          linkAs={Link}
          items={(["today", "week"] as const).map((v) => ({ key: v, label: tr(`ops.dashboard.view.${v}`), href: viewHref(v), active: v === view }))}
        />
      }
      footer={
        !expand && quiet.length ? (
          <p className="flex flex-wrap items-center gap-1.5" data-testid="dashboard-quiet">
            <span className="mr-1 inline-flex items-center gap-1.5 font-medium text-[var(--status-ok)]">
              <span aria-hidden="true">✓</span> {tr("ops.dashboard.overview.nothing_needed")}
            </span>
            {quiet.map((c) => (
              <Link key={c.key} href={cardHref(c.key)} className="rounded-full border border-border bg-card px-2.5 py-0.5 hover:border-foreground/20 hover:text-foreground">
                {tr(`ops.dashboard.card.${c.key}.title`)}
              </Link>
            ))}
          </p>
        ) : undefined
      }
    >
      <div aria-hidden="true" className="flex justify-between border-y border-border bg-muted py-2 pr-[3.5rem] pl-[4rem] text-[0.6875rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
        <span>{tr("ops.dashboard.overview.col_list")}</span>
        <span>{tr("ops.dashboard.overview.col_count")}</span>
      </div>
      {listed.length === 0 ? <p className="px-5 py-6 text-center text-[0.8125rem] text-muted-foreground">{tr("ops.dashboard.overview.all_clear")}</p> : null}
      {listed.map((card) => {
        const rows: ActionCardRowView[] = card.rows.map((row) => ({
          personId: row.personId,
          refId: row.refId,
          name: row.name ?? "-",
          text: rowText(card.key, row, ctx.locale, tr),
          flag: rowFlag(card.key, row, ctx.now, tr("ops.privacy.due_soon")),
          href: rowHref(card.key, row),
        }));
        return (
          <ActionCard
            key={card.key}
            cardKey={card.key}
            open={!!expand}
            count={card.count}
            rows={rows}
            canCreateTask={card.canCreateTask}
            listHref={card.key === "overdue_tasks" ? "/admin/tasks" : expand ? null : cardHref(card.key)}
            linkHref={card.linkHref ? (card.linkHref as Route) : null}
            labels={{
              title: tr(`ops.dashboard.card.${card.key}.title`),
              count: tr(card.key === "overdue_tasks" ? "ops.dashboard.count_tasks" : "ops.dashboard.count", { count: card.count }),
              hint: tr(`ops.dashboard.card.${card.key}.hint`),
              preview: card.key === "overdue_tasks" ? [] : card.rows.slice(0, 3).map((r) => r.name ?? "-"),
              empty: tr(`ops.dashboard.card.${card.key}.empty`),
              createTask: tr("ops.dashboard.create_task"),
              taskCreated: tr("ops.dashboard.task_created"),
              taskExists: tr("ops.dashboard.task_exists"),
              openList: tr("ops.dashboard.open_list"),
              openPerson: tr("ops.common.open_person"),
              secondary: card.secondary ? tr(`ops.dashboard.card.${card.key}.secondary`, { count: card.secondary.count }) : undefined,
              link: card.linkHref ? tr(`ops.dashboard.card.${card.key}.review`) : undefined,
              error: tr("platform.errors.internal", { requestId: "-" }),
              errors,
            }}
          />
        );
      })}
    </ChartCard>
  );

  if (expand) {
    return (
      <div className="grid gap-5">
        <div className="grid gap-1">
          <Link href={{ pathname: "/admin/dashboard", query: view === "week" ? { view } : {} }} className="w-fit text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground">
            ← {tr("ops.nav.dashboard")}
          </Link>
          <h1>{tr("ops.dashboard.title")}</h1>
        </div>
        {followUp}
      </div>
    );
  }

  // Awaited here (not rendered as an async child) so the page renders in one pass.
  const daily = await DailyDashboard({
    ctx,
    tr,
    day,
    access: dailyAccess(ctx.actor),
    errors,
    who,
    chart,
    view,
    children: followUp,
    rail: assistant ? <AssistantCard mode={assistant} greeting={greeting} tr={tr} /> : null,
  });
  const dayLink = "grid h-full place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <IconBadge icon={part === "evening" ? "moon" : "sun"} tone="gold" size="lg" />
          <div className="grid min-w-0 gap-0.5">
            <h1>{greeting}</h1>
            <p className="text-[0.8125rem] text-muted-foreground first-letter:uppercase" data-testid="dashboard-day" data-day={day}>
              {formatDate(day, ctx.locale, "full")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label={tr("ops.dashboard.daily.day_switch")} className="flex h-9 items-center gap-0.5 rounded-lg border border-border bg-card p-0.5 shadow-[var(--bo-shadow)]" data-testid="dashboard-day-switch">
            <Link href={dashboardHref(q, { day: shiftDay(day, -1) })} className={cn(dayLink, "w-8")} aria-label={tr("ops.dashboard.daily.day_previous")}>
              <NavIcon icon="chevron-left" className="size-4" />
            </Link>
            <Link
              href={dashboardHref(q, { day: today })}
              aria-current={day === today ? "date" : undefined}
              className={cn(dayLink, "px-3 text-[0.8125rem] font-semibold", day === today && "bg-muted text-foreground")}
            >
              {tr("ops.dashboard.view.today")}
            </Link>
            <Link href={dashboardHref(q, { day: shiftDay(day, 1) })} className={cn(dayLink, "w-8")} aria-label={tr("ops.dashboard.daily.day_next")}>
              <NavIcon icon="chevron-right" className="size-4" />
            </Link>
          </nav>
          <Link href="/admin/bookings/checkin" className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-[0.8125rem] font-semibold shadow-[var(--bo-shadow)] hover:bg-muted">
            <NavIcon icon="clipboard-list" className="size-4 text-muted-foreground" />
            {tr("ops.dashboard.daily.reception")}
          </Link>
          <Link href="/admin/bookings/new" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[0.8125rem] font-semibold text-primary-foreground shadow-[var(--bo-shadow)] hover:opacity-90">
            <NavIcon icon="plus" className="size-4" />
            {tr("ops.dashboard.daily.new_booking")}
          </Link>
        </div>
      </header>
      {daily}
    </div>
  );
}
