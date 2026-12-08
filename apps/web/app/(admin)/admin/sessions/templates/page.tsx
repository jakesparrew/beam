import Link from "next/link";
import type { Route } from "next";
import { cn, NavIcon } from "@beam/ui";
import { brusselsDate, type SessionKind } from "@beam/core/booking";
import { formatDate, type Locale, type LocalizedText } from "@beam/core/i18n";
import { requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getSetting } from "@/lib/settings";
import { listTemplates, type TemplateRow } from "@/modules/booking/queries";
import { endTime } from "@/modules/booking/ui/end-time";
import { PrimaryAction, StatusPill, Surface } from "@/modules/platform/ui/admin-kit";
import { PlanningHeader } from "../planning-header";

const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const KIND: Record<SessionKind, { icon: string; edge: string }> = {
  day: { icon: "sun", edge: "border-l-[var(--bo-gold)]" },
  night: { icon: "moon", edge: "border-l-[var(--bo-navy)]" },
  event: { icon: "ticket", edge: "border-l-[var(--status-info)]" },
};

const seriesLink = (id: string) => `/admin/sessions/templates/${id}` as Route;

/**
 * `/admin/sessions/templates` (`settings.write`, booking spec 5.1; owner, December 2026): the week
 * that repeats, one column per day with its times, and a warning where the website says otherwise. A time, or the plus under a
 * day, opens the same pop-up (`SeriesCard`). What is switched off or over stands below the week.
 */
export default async function PlanningWeekPage() {
  await requireStaff({ permission: "settings.write" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const p = (k: string, v?: Record<string, string | number>) => tr(`booking.planning.${k}`, v);
  const db = await getAppDb();
  const [templates, hours] = await Promise.all([listTemplates(db), getSetting(db, "business_hours")]);
  const today = brusselsDate(new Date());
  const runs = (t: TemplateRow) => t.isActive && (!t.activeToOn || t.activeToOn >= today);
  const off = templates.filter((t) => !runs(t));
  const span = (t: TemplateRow) => `${t.startTime.slice(0, 5)}–${endTime(t.startTime, t.durationMinutes)}`;
  const places = (t: TemplateRow) => (t.kind === "night" ? tr("booking.common.beds", { count: t.capacityBeds ?? 0 }) : tr("booking.common.places", { count: t.capacitySeats ?? 0 }));

  return (
    <div className="grid gap-5">
      <PlanningHeader tr={tr} active="week" actions={<PrimaryAction href={"/admin/sessions/templates/new" as Route}>+ {p("new")}</PrimaryAction>} />
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7" data-testid="planning-week">
        {WEEKDAYS.map((wd, i) => {
          const n = (i + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
          const day = templates.filter((t) => runs(t) && t.weekdays.includes(n)).sort((a, b) => a.startTime.localeCompare(b.startTime));
          const name = tr(`booking.weekday.${wd}`);
          // The opening hours on the website are a setting of their own: say so when they do not match.
          const siteOpen = !!hours.week[n];
          const mismatch = siteOpen === day.length > 0 ? null : p(siteOpen ? "site_open" : "site_closed");
          return (
            <li key={wd} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-2.5">
              <div className="px-1 pb-1">
                <h2 className="text-[0.8125rem] font-semibold first-letter:uppercase">{name}</h2>
                {mismatch ? (
                  <Link href={"/admin/sessions/rules?tab=hours" as Route} className="text-[0.75rem] text-[var(--status-warn)] hover:underline">
                    {mismatch}
                  </Link>
                ) : (
                  <p className="text-[0.75rem] text-muted-foreground">{day.length ? tr("booking.planning.times", { count: day.length }) : tr("booking.rules.hours_closed")}</p>
                )}
              </div>
              {day.map((t) => (
                <Link
                  key={t.id}
                  href={seriesLink(t.id)}
                  className={cn("grid gap-0.5 rounded-lg border border-l-[3px] border-border bg-background px-2.5 py-2 transition-[transform,box-shadow] hover:shadow-md motion-safe:hover:-translate-y-0.5", KIND[t.kind].edge)}
                >
                  <span className="flex items-center justify-between gap-1 text-[0.8125rem] font-semibold tabular-nums">
                    {span(t)}
                    <NavIcon icon={KIND[t.kind].icon} className="size-3.5 shrink-0 text-muted-foreground" />
                  </span>
                  <span className="truncate text-[0.75rem]">{show(t.name, locale)}</span>
                  <span className="text-[0.75rem] text-muted-foreground">{places(t)}</span>
                  {t.activeFromOn > today ? <span className="text-[0.75rem] text-[var(--status-warn)]">{p("starts_on", { date: formatDate(t.activeFromOn, locale) })}</span> : null}
                  {t.activeToOn ? <span className="text-[0.75rem] text-[var(--status-warn)]">{p("ends_on", { date: formatDate(t.activeToOn, locale) })}</span> : null}
                </Link>
              ))}
              <Link
                href={`/admin/sessions/templates/new?day=${n}` as Route}
                aria-label={p("new_on", { day: name })}
                className="mt-auto grid h-9 place-items-center rounded-lg border border-dashed border-border text-muted-foreground transition-colors hover:border-[var(--bo-gold)] hover:text-foreground"
              >
                <NavIcon icon="plus" className="size-4" />
              </Link>
            </li>
          );
        })}
      </ol>
      {off.length ? (
        <Surface flush aria-labelledby="planning-off">
          <h2 id="planning-off" className="border-b border-border px-5 py-3 text-[0.8125rem] font-semibold">
            {p("off_title")}
          </h2>
          <ul>
            {off.map((t) => (
              <li key={t.id} className="border-b border-border last:border-b-0">
                <Link href={seriesLink(t.id)} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-[0.8125rem] hover:bg-[var(--bo-row-hover)]">
                  <span className="w-28 font-semibold tabular-nums">{span(t)}</span>
                  <span className="min-w-40 flex-1">{show(t.name, locale)}</span>
                  <span className="text-muted-foreground">{t.weekdays.map((d) => tr(`booking.weekday.${WEEKDAYS[d - 1]}`).slice(0, 2)).join(" ")}</span>
                  <StatusPill tone="muted">{t.isActive && t.activeToOn ? p("ended_on", { date: formatDate(t.activeToOn, locale) }) : p("off")}</StatusPill>
                </Link>
              </li>
            ))}
          </ul>
        </Surface>
      ) : null}
    </div>
  );
}
