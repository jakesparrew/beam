/**
 * The insights of the client profile: the navy card (rings and deep analysis) and, for a client
 * with any history, four charts in two rows of equal height: visits per period, what they spent,
 * contact per period and when they come. Formats everything on the server.
 */
import { formatDateTime, type Locale } from "@beam/core/i18n";
import { cn } from "@beam/ui";
import type { InsightPanel, ProfileInsights } from "../../api";
import { StackedBars, WhenGrid } from "./activity-charts";
import { DeepAnalysis, type DeepLabels, type ReportView, type RingView } from "./deep-analysis";
import { AreaLine } from "./profile-charts";

type Tr = (key: string, params?: Record<string, string | number>) => string;

const pctOf = (part: number, all: number) => (all ? Math.round((part / all) * 100) : null);

export function ringsOf(i: ProfileInsights, tr: Tr): RingView[] {
  const t = (k: string, p?: Record<string, string | number>) => tr(`assistant.admin.deep.ring.${k}`, p);
  const { ranks, attendance, reading } = i;
  const due = attendance.came + attendance.missed;
  return [
    { key: "spend", label: t("spend"), value: ranks.spend, sub: ranks.spend === null ? t("spendNone") : t("spendSub", { pct: ranks.spend }) },
    { key: "visits", label: t("visits"), value: ranks.visits, sub: ranks.visits === null ? t("visitsNone") : t("visitsSub", { pct: ranks.visits }) },
    { key: "shows", label: t("shows"), value: pctOf(attendance.came, due), sub: due ? t("showsSub", { came: attendance.came, total: due }) : t("visitsNone") },
    { key: "reads", label: t("reads"), value: pctOf(reading.opened, reading.sent), sub: reading.sent ? t("readsSub", { opened: reading.opened, sent: reading.sent }) : t("readsNone") },
  ];
}

export function ProfileInsightsPanel({ personId, data, withReport, canApply, tr, locale }: { personId: string; data: InsightPanel; withReport: boolean; canApply: boolean; tr: Tr; locale: Locale }) {
  const t = (k: string, p?: Record<string, string | number>) => tr(`assistant.admin.activity.${k}`, p);
  const d = (k: string, p?: Record<string, string | number>) => tr(`assistant.admin.deep.${k}`, p);
  const b = (k: string) => tr(`assistant.admin.behaviour.${k}`);
  const { insights, advice: saved } = data;
  const { activity } = insights;

  const period = new Intl.DateTimeFormat(locale, activity.unit === "week" ? { day: "numeric", month: "short", timeZone: "UTC" } : { month: "short", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const common = { labels: activity.buckets.map((x) => period.format(new Date(`${x}T00:00:00Z`))), tableLabel: t("table"), totalLabel: t("total") };
  const spent = insights.spend.some((m) => m.cents);
  const hasHistory = activity.totals.visits + activity.totals.missed + activity.totals.interactions > 0 || spent;

  const labels: DeepLabels = {
    title: d("title"),
    intro: d("intro"),
    run: d("run"),
    again: d("again"),
    generating: d("generating"),
    generatingHint: d("generatingHint"),
    failed: d("failed"),
    retry: d("retry"),
    budget: d("budget"),
    full: d("full"),
    approach: d("approach"),
    steps: d("steps"),
    apply: b("advice.apply"),
    older: d("older"),
    privacy: d("privacy"),
    sources: ["bookings", "payments", "emails", "messages", "app"].map((s) => d(`source.${s}`)),
    topics: Object.fromEntries(["booking", "spending", "reading", "communication", "app"].map((s) => [s, d(`topic.${s}`)])),
  };
  const report = saved?.advice.report ?? null;
  const view: ReportView | null = saved
    ? {
        actionId: saved.actionId,
        at: formatDateTime(saved.at, locale),
        persona: saved.advice.persona,
        summary: saved.advice.summary,
        steps: saved.advice.recommendations.map((r) => ({ type: b(`advice.type.${r.type}`), title: r.title, reason: r.reason, status: r.status, outcome: r.status === "open" ? null : r.result ? b(`advice.result.${r.result}`) : b(`advice.${r.status}`) })),
        report,
        read: report ? d("read", { bookings: report.read.bookings, orders: report.read.orders, emails: report.read.emails, messages: report.read.messages }) : null,
      }
    : null;
  const card = "grid min-w-0 content-start rounded-xl border border-border bg-card p-5";

  return (
    <>
      <DeepAnalysis
        personId={personId}
        rings={ringsOf(insights, tr)}
        signals={data.signals.slice(0, 3).map((s) => b(`signal.${s}`))}
        state={data.state}
        startedAt={data.startedAt?.toISOString() ?? null}
        view={view}
        history={data.history.map((r) => ({ href: `/admin/persons/${personId}?report=${r.actionId}`, label: formatDateTime(r.at, locale), current: r.actionId === view?.actionId }))}
        canRun={withReport}
        canApply={canApply}
        labels={labels}
      />
      {hasHistory ? (
        <div className="grid gap-4 lg:grid-cols-3" data-testid="panel-activity">
          <div className={cn(card, "lg:col-span-2")}>
            <StackedBars
              {...common}
              title={t("visits")}
              emptyText={t("noVisits")}
              series={[
                { key: "day", label: t("series.day"), values: activity.visits.day },
                { key: "night", label: t("series.night"), values: activity.visits.night },
                // Fixed palette order: gold, blue, terracotta, green. "Did not come" takes
                // terracotta, never the green that reads as "good".
                { key: "missed", label: t("series.missed"), values: activity.visits.missed },
                { key: "event", label: t("series.event"), values: activity.visits.event },
              ]}
            />
          </div>
          <div className={card}>
            <WhenGrid
              title={t("when")}
              heat={activity.heat}
              weekdays={[1, 2, 3, 4, 5, 6, 7].map((x) => t(`weekday.${x}`))}
              dayparts={["morning", "afternoon", "evening"].map((x) => t(`daypart.${x}`))}
              emptyText={t("noVisits")}
              visitsLabel={t("visitsUnit")}
            />
          </div>
          <div className={card}>
            <AreaLine title={t("spend")} labels={insights.spend.map((m) => month.format(new Date(`${m.month}-15T00:00:00Z`)))} values={insights.spend.map((m) => m.cents)} locale={locale} emptyText={t("noSpend")} />
          </div>
          <div className={cn(card, "lg:col-span-2")}>
            <StackedBars
              {...common}
              title={t("interactions")}
              emptyText={t("noInteractions")}
              series={[
                { key: "bookings", label: t("series.bookings"), values: activity.interactions.bookings },
                { key: "emails", label: t("series.emails"), values: activity.interactions.emails },
                { key: "purchases", label: t("series.purchases"), values: activity.interactions.purchases },
                { key: "chat", label: t("series.chat"), values: activity.interactions.chat },
                { key: "events", label: t("series.events"), values: activity.interactions.events },
              ]}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
