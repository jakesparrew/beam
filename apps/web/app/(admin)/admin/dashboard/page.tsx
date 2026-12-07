import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChartCard, NavIcon, SegmentedTabs } from "@beam/ui";
import { ACTION_CARD_KEYS, type ActionCardKey } from "@beam/core/ops";
import { formatDate, formatMoney, type Locale } from "@beam/core/i18n";
import { getSession } from "@/lib/auth";
import type { Actor } from "@/lib/ctx";
import { translator } from "@/lib/i18n";
import { getActionDashboard, type ActionCardRow } from "@/modules/ops/dashboard/queries";
import { DASHBOARD_PERMISSIONS } from "@/modules/ops/dashboard/cards";
import { dailyAccess, parseDay, shiftDay } from "@/modules/ops/dashboard/daily";
import { staffReadCtx } from "@/modules/ops/reports/queries";
import { brusselsDate } from "@/modules/ops/reports/revenue";
import { holdsAny } from "@/modules/ops/reports/registry";
import { ActionCard, type ActionCardRowView } from "@/modules/ops/ui/ActionCard";
import { PrimaryAction } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";
import { DashboardOverview } from "./overview";

/**
 * `/admin/dashboard` in the back-office design (`docs/design/back-office.md`): a greeting with the
 * day (`?day=YYYY-MM-DD`, today by default, one step back or forward), "New booking", and the
 * overview (`./overview.tsx`). `?card=<key>` opens one follow-up list (ops spec 5, rules 22a-33;
 * 50 rows), where `?view=week` widens its horizon (rule 22b). `reports.read` or `tasks.all`;
 * blocks and lists are filtered by their own permission.
 */
export const dynamic = "force-dynamic";

const DAY = 86_400_000;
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
    stage: typeof p.stage === "string" ? tr(`crm.enums.opportunity_stage.${p.stage}`).toLowerCase() : "-",
    guests: p.guests ?? "-",
  };
  return tr(`ops.dashboard.card.${card}.row`, params);
}

function rowFlag(card: ActionCardKey, row: ActionCardRow, now: Date, label: string): string | undefined {
  if (!DATED_FLAG_CARDS.has(card) || typeof row.params.date !== "string") return undefined;
  const at = new Date(row.params.date.length === 10 ? `${row.params.date}T12:00:00Z` : row.params.date);
  return at.getTime() - now.getTime() < 5 * DAY ? label : undefined;
}

/** The thing the row is about where it has a page the viewer can open (order, membership, company), else the client. */
function rowHref(card: ActionCardKey, row: ActionCardRow, actor: Actor): Route | null {
  if (card === "overdue_tasks") return "/admin/tasks";
  if (card === "open_accounts" && dailyAccess(actor).payments) return `/admin/orders/${row.refId}` as Route;
  if (card === "memberships_expiring" && holdsAny(actor, "credits.read")) return `/admin/memberships/${row.refId}` as Route;
  if (card === "b2b_proposals" && typeof row.params.companyId === "string") return `/admin/companies/${row.params.companyId}` as Route;
  return row.personId ? (`/admin/persons/${row.personId}` as Route) : null;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ view?: string; card?: string; day?: string }> }) {
  const ctx = await staffReadCtx();
  if (!holdsAny(ctx.actor, ...DASHBOARD_PERMISSIONS)) notFound();
  const sp = await searchParams;
  const view = sp.view === "week" ? "week" : "today";
  const expand = (ACTION_CARD_KEYS as readonly string[]).includes(sp.card ?? "") ? (sp.card as ActionCardKey) : undefined;
  const tr = translator(ctx.locale);
  const cards = await getActionDashboard(ctx, { view, expand });
  const errors = Object.fromEntries(["unauthorized", "forbidden", "validation", "not_found", "conflict", "rate_limited"].map((c) => [c, tr(`platform.errors.${c}`)]));
  const cardHref = (key: ActionCardKey, v: "today" | "week" = "today") => ({ pathname: "/admin/dashboard" as Route, query: { card: key, ...(v === "week" ? { view: v } : {}) } });

  if (expand) {
    const card = cards.find((c) => c.key === expand);
    if (!card) notFound();
    const rows: ActionCardRowView[] = card.rows.map((row) => ({
      personId: row.personId,
      refId: row.refId,
      name: row.name ?? "-",
      text: rowText(card.key, row, ctx.locale, tr),
      flag: rowFlag(card.key, row, ctx.now, tr("ops.privacy.due_soon")),
      href: rowHref(card.key, row, ctx.actor),
    }));
    return (
      <div className="grid gap-4">
        <BackLink href="/admin/dashboard">{tr("ops.nav.dashboard")}</BackLink>
        <ChartCard
          title={tr("ops.dashboard.overview.to_do")}
          titleId="dashboard-follow-up"
          flush
          actions={
            <SegmentedTabs
              label={tr("ops.nav.dashboard")}
              data-testid="dashboard-view"
              current="page"
              linkAs={Link}
              items={(["today", "week"] as const).map((v) => ({ key: v, label: tr(`ops.dashboard.view.${v}`), href: cardHref(expand, v), active: v === view }))}
            />
          }
        >
          <ActionCard
            cardKey={card.key}
            open
            count={card.count}
            rows={rows}
            // Tasks are greyed out in the menu for now (owner), so nothing here makes one.
            canCreateTask={false}
            listHref={card.key === "overdue_tasks" ? "/admin/tasks" : null}
            linkHref={card.linkHref ? (card.linkHref as Route) : null}
            labels={{
              title: tr(`ops.dashboard.card.${card.key}.title`),
              count: tr(card.key === "overdue_tasks" ? "ops.dashboard.count_tasks" : "ops.dashboard.count", { count: card.count }),
              hint: tr(`ops.dashboard.card.${card.key}.hint`),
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
        </ChartCard>
      </div>
    );
  }

  const day = parseDay(sp.day, ctx.now);
  const today = brusselsDate(ctx.now);
  const dayHref = (d: string) => ({ pathname: "/admin/dashboard" as Route, query: (d === today ? {} : { day: d }) as Record<string, string> });
  const firstName = ((await getSession())?.user.name ?? "").split(" ")[0] || "";
  // Awaited here (not rendered as an async child) so the page renders in one pass.
  const overview = await DashboardOverview({ ctx, tr, day, access: dailyAccess(ctx.actor), errors, cards: cards.filter((c) => c.key !== "overdue_tasks"), cardHref: (key) => cardHref(key) });
  const step = "grid size-6 place-items-center rounded-md hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <div className="grid gap-4">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="grid min-w-0 gap-0.5">
          <h1>{tr(`ops.dashboard.overview.greeting_${dayPart(ctx.now)}`, { name: firstName })}</h1>
          <nav aria-label={tr("ops.dashboard.daily.day_switch")} className="-ml-1 flex flex-wrap items-center gap-0.5 text-[0.8125rem] text-muted-foreground" data-testid="dashboard-day-switch">
            <Link href={dayHref(shiftDay(day, -1))} className={step} aria-label={tr("ops.dashboard.daily.day_previous")}>
              <NavIcon icon="chevron-left" className="size-4" />
            </Link>
            <span className="inline-block whitespace-nowrap first-letter:uppercase" data-testid="dashboard-day" data-day={day}>
              {formatDate(day, ctx.locale, "full")}
            </span>
            <Link href={dayHref(shiftDay(day, 1))} className={step} aria-label={tr("ops.dashboard.daily.day_next")}>
              <NavIcon icon="chevron-right" className="size-4" />
            </Link>
            {day === today ? null : (
              <Link href={dayHref(today)} className="ml-1 font-semibold whitespace-nowrap text-foreground hover:underline">
                {tr("ops.dashboard.daily.back_to_today")}
              </Link>
            )}
          </nav>
        </div>
        {holdsAny(ctx.actor, "bookings.write") ? <PrimaryAction href="/admin/bookings/new">+ {tr("ops.dashboard.daily.new_booking")}</PrimaryAction> : null}
      </header>
      {overview}
    </div>
  );
}
