import Link from "next/link";
import type { Route } from "next";
import { buttonVariants, cn, DayTile, NavIcon } from "@beam/ui";
import { addDays, brusselsDate, brusselsTime, isoWeekday, zonedTimeToUtc, type SessionKind } from "@beam/core/booking";
import { formatDate, formatTime, type Locale, type LocalizedText } from "@beam/core/i18n";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { listExceptions, listSessionsInRange, type SessionBlock } from "@/modules/booking/queries";
import { CalendarWeek, type CalendarDay } from "@/modules/booking/ui/calendar-week";
import { OccupancyBar, PeriodSwitch, PrimaryAction, SecondaryAction, Segmented, StatusPill, Surface, td, th, type Tone } from "@/modules/platform/ui/admin-kit";
import { ListToolbar, listToolbarLabels } from "@/modules/platform/ui/admin-list-kit";

const KINDS = ["day", "night", "event"] as const;
const KIND_ICON: Partial<Record<SessionKind, string>> = { day: "sun", night: "moon" };
const L = "booking.list";

const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";

/** The Monday of the Brussels week of `onDate`. */
const mondayOf = (onDate: string) => addDays(onDate, 1 - isoWeekday(onDate));

/**
 * `/admin/sessions` (`bookings.read`, booking spec 5.1): the sessions of one week, Monday to
 * Sunday, filtered by kind. The list view (default, owner review November and December 2026)
 * shows each day as a calendar page with its totals, which opens that day, and beside it the day's
 * sessions in fixed columns: time, session, occupancy, free places, waiting list and status; `?view=week` keeps the week calendar. A day opens its pop-up (`DayCard`): close it, other hours,
 * sessions on or off, an extra one. One primary action (a new session, `bookings.override`) and the
 * way to the planning (`settings.write`).
 */
export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ week?: string; kind?: string; view?: string; q?: string }> }) {
  const actor = await requireStaff({ permission: "bookings.read" });
  const sp = await searchParams;
  const locale = await adminLocale();
  const tr = translator(locale);
  const db = await getAppDb();
  const now = new Date();
  const today = brusselsDate(now);
  const week = mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? "") ? sp.week! : today);
  const kind = (KINDS as readonly string[]).includes(sp.kind ?? "") ? (sp.kind as SessionKind) : undefined;
  const view = sp.view === "week" ? "week" : "list";

  const q = sp.q?.trim().slice(0, 100) || undefined;
  const needle = q?.toLowerCase();

  const [weekBlocks, exceptions] = await Promise.all([
    listSessionsInRange(db, { from: zonedTimeToUtc(week, "00:00"), to: zonedTimeToUtc(addDays(week, 7), "00:00"), ...(kind ? { kind } : {}) }),
    listExceptions(db, { from: week, to: addDays(week, 6) }),
  ]);
  // One week of sessions is small, so the title search runs here, in every language.
  const blocks = needle ? weekBlocks.filter((b) => Object.values(b.title ?? {}).some((t) => t?.toLowerCase().includes(needle))) : weekBlocks;

  const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => {
    const onDate = addDays(week, i);
    const closed = exceptions.find((e) => e.onDate === onDate && (!e.templateIds || e.templateIds.length === 0) && e.kind !== "special_hours");
    return {
      onDate,
      label: formatDate(onDate, locale, "full"),
      isToday: onDate === today,
      closedLabel: closed ? tr("booking.day.closed_banner", { name: show(closed.name, locale) }) : null,
      blocks: blocks
        .filter((b) => brusselsDate(b.startsAt) === onDate)
        .map((b) => ({
          id: b.id,
          time: brusselsTime(b.startsAt),
          title: show(b.title, locale),
          kindLabel: b.eventCategory ? tr(`booking.eventCategory.${b.eventCategory}`) : tr(`booking.kind.${b.kind}`),
          status: b.status,
          statusLabel: b.status === "open" ? null : tr(`booking.availability.${b.status}`),
          booked: tr("booking.calendar.booked_of_capacity", { booked: b.booked, capacity: b.capacity }),
          held: b.held > 0 ? tr("booking.calendar.held", { count: b.held }) : null,
          waiting: b.waiting > 0 ? tr("booking.calendar.waiting", { count: b.waiting }) : null,
          lead: b.isLeadMagnet ? tr("booking.calendar.lead_badge") : null,
          draft: b.publishedAt ? null : tr("booking.session.draft"),
          full: b.availableTotal === 0 && b.status !== "cancelled",
        })),
    };
  });

  const href = (to: { week?: string; kind?: string; view?: string }) => {
    const p = new URLSearchParams();
    if (to.week) p.set("week", to.week);
    if (to.kind) p.set("kind", to.kind);
    if (to.view && to.view !== "list") p.set("view", to.view);
    if (q) p.set("q", q);
    const s = p.toString();
    return (s ? `/admin/sessions?${s}` : "/admin/sessions") as Route;
  };
  const state = (b: SessionBlock): { tone: Tone; label: string } => {
    if (b.status === "cancelled") return { tone: "bad", label: tr(`${L}.status_cancelled`) };
    if (b.status === "closed") return { tone: "muted", label: tr(`${L}.status_closed`) };
    if (!b.publishedAt) return { tone: "gold", label: tr(`${L}.status_draft`) };
    if (b.endsAt.getTime() < now.getTime()) return { tone: "muted", label: tr(`${L}.status_past`) };
    if (b.availableTotal <= 0) return { tone: "full", label: tr(`${L}.status_full`) };
    if (b.capacity && (b.booked + b.held) / b.capacity >= 0.75) return { tone: "warn", label: tr(`${L}.status_almost`) };
    return { tone: "ok", label: tr(`${L}.status_open`) };
  };

  const canBook = hasPermission(actor, "bookings.write");

  return (
    <div className="grid gap-5">
      <ListToolbar
        title={tr("booking.calendar.title")}
        actions={
          <>
            {hasPermission(actor, "settings.write") ? <SecondaryAction href="/admin/sessions/templates">{tr("booking.nav.templates")}</SecondaryAction> : null}
            {hasPermission(actor, "bookings.override") ? <PrimaryAction href="/admin/sessions/new">+ {tr("booking.calendar.new_session")}</PrimaryAction> : null}
          </>
        }
        labels={listToolbarLabels(tr)}
        search={{ placeholder: tr(`${L}.search_placeholder`), defaultValue: q }}
        hidden={{ week: sp.week ? week : undefined, kind, view: view === "week" ? view : undefined }}
        chips={{
          label: tr("booking.calendar.filter_kind"),
          items: [
            { key: "all", label: tr("booking.calendar.all_kinds"), href: href({ week, view }), active: !kind },
            ...KINDS.map((k) => ({ key: k, label: tr(`booking.kind.${k}`), href: href({ week, kind: k, view }), active: kind === k })),
          ],
        }}
        aside={
          <>
            <PeriodSwitch
              label={tr(`${L}.week_range`, { from: formatDate(week, locale), to: formatDate(addDays(week, 6), locale) })}
              previous={href({ week: addDays(week, -7), kind, view })}
              next={href({ week: addDays(week, 7), kind, view })}
              today={href({ kind, view })}
              todayLabel={tr("booking.calendar.today")}
              previousLabel={tr("booking.calendar.previous_week")}
              nextLabel={tr("booking.calendar.next_week")}
            />
            <Segmented
              label={tr(`${L}.view_label`)}
              items={[
                { key: "list", label: tr(`${L}.view_list`), href: href({ week, kind }), active: view === "list" },
                { key: "week", label: tr(`${L}.view_week`), href: href({ week, kind, view: "week" }), active: view === "week" },
              ]}
            />
          </>
        }
      />
      {view === "week" ? (
        <CalendarWeek days={days} empty={blocks.length === 0 ? tr("booking.calendar.empty") : null} />
      ) : (
        <Surface flush data-testid="sessions-list">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[50rem] text-[0.8125rem]">
              <thead className="bg-[#faf9f6]">
                <tr className="border-b border-border">
                  <th scope="col" className={cn(th, "w-20 sm:w-56")}>{tr(`${L}.col_day`)}</th>
                  <th scope="col" className={cn(th, "w-40")}>{tr(`${L}.col_time`)}</th>
                  <th scope="col" className={th}>{tr(`${L}.col_session`)}</th>
                  <th scope="col" className={cn(th, "w-48")}>{tr(`${L}.col_occupancy`)}</th>
                  <th scope="col" className={cn(th, "w-20 text-right")}>{tr(`${L}.col_free`)}</th>
                  <th scope="col" className={cn(th, "w-24 text-right")}>{tr(`${L}.col_waiting`)}</th>
                  <th scope="col" className={cn(th, "w-28")}>{tr(`${L}.col_status`)}</th>
                  {canBook ? (
                    <th scope="col" className={cn(th, "w-20")}>
                      <span className="sr-only">{tr(`${L}.book`)}</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              {days.map((d) => {
                const dayBlocks = blocks.filter((b) => brusselsDate(b.startsAt) === d.onDate);
                const booked = dayBlocks.reduce((n, b) => n + b.booked + b.held, 0);
                const capacity = dayBlocks.reduce((n, b) => n + b.capacity, 0);
                const dayHead = (
                  <th scope="rowgroup" rowSpan={dayBlocks.length || 1} className="border-r border-border bg-[#fcfbf9] p-0 text-left align-top font-normal">
                    <Link href={`/admin/sessions/day/${d.onDate}` as Route} title={d.label} className="group/day flex items-center gap-3 py-2.5 pr-3 pl-4 text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                      <DayTile date={d.onDate} locale={locale} tone={d.isToday ? "today" : d.onDate < today || !dayBlocks.length ? "muted" : "default"} />
                      <span className="sr-only">{d.label}</span>
                      <span className="hidden min-w-0 gap-0.5 text-[0.75rem] leading-snug text-muted-foreground sm:grid">
                        {d.isToday ? <StatusPill tone="gold" className="w-fit">{tr(`${L}.today_badge`)}</StatusPill> : null}
                        {d.closedLabel ? <span className="font-medium text-[var(--status-bad)]">{d.closedLabel}</span> : null}
                        {dayBlocks.length ? (
                          <>
                            <span className="font-semibold text-foreground group-hover/day:underline">{tr(`${L}.day_sessions`, { count: dayBlocks.length })}</span>
                            <span className="tabular-nums">{tr(`${L}.day_booked`, { booked, capacity })}</span>
                          </>
                        ) : null}
                      </span>
                    </Link>
                  </th>
                );
                return (
                  <tbody key={d.onDate} data-day={d.onDate} className="border-t-2 border-[var(--bo-track)] first-of-type:border-t-0">
                    {dayBlocks.length === 0 ? (
                      <tr>
                        {dayHead}
                        <td colSpan={canBook ? 7 : 6} className={cn(td, "text-muted-foreground")}>{tr(`${L}.day_empty`)}</td>
                      </tr>
                    ) : null}
                    {dayBlocks.map((b, i) => {
                      const st = state(b);
                      const past = b.endsAt.getTime() < now.getTime();
                      const link = `/admin/sessions/${b.id}` as Route;
                      return (
                        <tr key={b.id} className={cn("border-b border-border last:border-b-0 hover:bg-[#faf9f6]", past && "text-muted-foreground")} data-testid="sessions-row">
                          {i === 0 ? dayHead : null}
                          <td className={cn(td, "font-semibold whitespace-nowrap first:pl-3")}>
                            <Link href={link} className="hover:underline">
                              {formatTime(b.startsAt, locale)}–{formatTime(b.endsAt, locale)}
                            </Link>
                          </td>
                          <td className={td}>
                            <Link href={link} className="flex flex-wrap items-center gap-x-2 gap-y-1 hover:underline">
                              <span className={cn("flex items-center gap-2 font-medium", !past && "text-foreground")}>
                                <NavIcon icon={KIND_ICON[b.kind] ?? "calendar-days"} className="size-4 shrink-0 text-muted-foreground" />
                                {show(b.title, locale)}
                              </span>
                              {(() => {
                                const kindText = b.eventCategory ? tr(`booking.eventCategory.${b.eventCategory}`) : tr(`booking.kind.${b.kind}`);
                                return kindText === show(b.title, locale) ? null : <span className="text-[0.75rem] text-muted-foreground">{kindText}</span>;
                              })()}
                              {b.isLeadMagnet ? <StatusPill tone="gold">{tr("booking.calendar.lead_badge")}</StatusPill> : null}
                            </Link>
                          </td>
                          <td className={td}>
                            <OccupancyBar taken={b.booked + b.held} capacity={b.capacity} full={b.availableTotal <= 0} />
                          </td>
                          <td className={cn(td, "text-right font-semibold tabular-nums")}>{b.status === "cancelled" ? "–" : Math.max(0, b.availableTotal)}</td>
                          <td className={cn(td, "text-right tabular-nums")}>{b.waiting ? <span className="font-semibold text-[var(--status-warn)]">{b.waiting}</span> : <span className="text-muted-foreground">–</span>}</td>
                          <td className={td}>
                            <StatusPill tone={st.tone}>{st.label}</StatusPill>
                          </td>
                          {canBook ? (
                            <td className={cn(td, "text-right")}>
                              {!past && b.status === "open" && b.availableTotal > 0 ? (
                                <Link href={`/admin/bookings/new?sessionId=${b.id}` as Route} className={buttonVariants({ variant: "outline", size: "sm" })}>
                                  {tr(`${L}.book`)}
                                </Link>
                              ) : null}
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}
