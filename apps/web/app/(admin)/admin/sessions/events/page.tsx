import Link from "next/link";
import type { Route } from "next";
import { cn, DayTile, EmptyState } from "@beam/ui";
import { brusselsDate, brusselsTime } from "@beam/core/booking";
import { type Locale, type LocalizedText } from "@beam/core/i18n";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { customCategoryLabels, listSessionsInRange, type SessionBlock } from "@/modules/booking/queries";
import { labelIn } from "@/modules/booking/ui/portal/booking-look";
import { OccupancyBar, PrimaryAction, SecondaryAction, StatusPill, Surface, td, th, type Tone } from "@/modules/platform/ui/admin-kit";
import { ListToolbar, listToolbarLabels } from "@/modules/platform/ui/admin-list-kit";

const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";
const DAY = 86_400_000;
const FILTERS = ["all", "events", "webinars"] as const;
const L = "booking.list";

/**
 * `/admin/sessions/events` (`bookings.read`, owner requirements 4 and 5): events and WebinarGeek
 * webinars from a week ago on, any date, outside the day and night schedules, as one table (date,
 * title and kind, place, occupancy, status). Each row opens the session page (details, artwork,
 * materials, registrations and the CSV export); "New event" and "New webinar" open
 * `/admin/sessions/new` with the category chosen (`bookings.override`).
 */
export default async function EventsPage({ searchParams }: { searchParams: Promise<{ show?: string; q?: string }> }) {
  const actor = await requireStaff({ permission: "bookings.read" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const sp = await searchParams;
  const wanted = sp.show;
  const filter = (FILTERS as readonly string[]).includes(wanted ?? "") ? (wanted as (typeof FILTERS)[number]) : "all";
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const needle = q?.toLowerCase();
  const now = new Date().getTime();
  const db = await getAppDb();
  const [upcoming, custom] = await Promise.all([listSessionsInRange(db, { from: new Date(now - 7 * DAY), to: new Date(now + 3 * 365 * DAY), kind: "event" }), customCategoryLabels(db)]);
  const isWebinar = (s: SessionBlock) => s.eventCategory === "webinar";
  const matches = (f: (typeof FILTERS)[number]) => (s: SessionBlock) => (f === "webinars" ? isWebinar(s) : f === "events" ? !isWebinar(s) : true);
  // ponytail: the search runs on the loaded events (title in any language, place); a query filter if the list grows past a few hundred.
  const all = needle ? upcoming.filter((s) => [...Object.values(s.title ?? {}), s.location].some((t) => t?.toLowerCase().includes(needle))) : upcoming;
  const rows = all.filter(matches(filter));
  const href = (f: (typeof FILTERS)[number]) => {
    const p = new URLSearchParams({ ...(f === "all" ? {} : { show: f }), ...(q ? { q } : {}) }).toString();
    return `/admin/sessions/events${p ? `?${p}` : ""}` as Route;
  };
  const canCreate = hasPermission(actor, "bookings.override");
  const state = (s: SessionBlock): { tone: Tone; label: string } => {
    if (s.status === "cancelled") return { tone: "bad", label: tr(`${L}.status_cancelled`) };
    if (!s.publishedAt) return { tone: "gold", label: tr(`${L}.status_draft`) };
    if (s.endsAt.getTime() < now) return { tone: "muted", label: tr(`${L}.status_past`) };
    if (s.capacity && s.availableTotal <= 0) return { tone: "full", label: tr(`${L}.status_full`) };
    return { tone: "ok", label: tr(`${L}.status_open`) };
  };
  const weekday = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", weekday: "long" });

  return (
    <div className="grid gap-5">
      <ListToolbar
        title={tr("booking.event.list_title")}
        actions={
          canCreate ? (
            <>
              <SecondaryAction href="/admin/sessions/new?category=webinar">+ {tr("booking.event.new_webinar")}</SecondaryAction>
              <PrimaryAction href="/admin/sessions/new?category=lecture">+ {tr("booking.event.new_event")}</PrimaryAction>
            </>
          ) : null
        }
        labels={listToolbarLabels(tr)}
        search={{ placeholder: tr("booking.event.search_placeholder"), defaultValue: q }}
        hidden={{ show: filter === "all" ? undefined : filter }}
        chips={{ label: tr("booking.event.filter"), items: FILTERS.map((f) => ({ key: f, label: tr(`booking.event.filter_${f}`), href: href(f), active: f === filter, count: all.filter(matches(f)).length })) }}
      />
      {rows.length === 0 ? (
        <EmptyState title={tr("booking.event.list_empty")} />
      ) : (
        <Surface flush data-testid="events-list">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-[0.8125rem]">
              <thead className="bg-[#faf9f6]">
                <tr className="border-b border-border">
                  <th scope="col" className={cn(th, "w-52")}>{tr(`${L}.col_date`)}</th>
                  <th scope="col" className={th}>{tr("booking.event.details")}</th>
                  <th scope="col" className={cn(th, "w-48")}>{tr(`${L}.col_occupancy`)}</th>
                  <th scope="col" className={cn(th, "w-28")}>{tr(`${L}.col_status`)}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const st = state(s);
                  const past = s.endsAt.getTime() < now;
                  const link = `/admin/sessions/${s.id}` as Route;
                  return (
                    <tr key={s.id} className={cn("border-b border-border last:border-b-0 hover:bg-[#faf9f6]", past && "text-muted-foreground")}>
                      <td className={td}>
                        <Link href={link} className="flex items-center gap-3">
                          <DayTile date={brusselsDate(s.startsAt)} locale={locale} tone={past ? "muted" : brusselsDate(s.startsAt) === brusselsDate(new Date(now)) ? "today" : "default"} />
                          <span className="grid leading-tight">
                            <span className="font-medium text-foreground first-letter:uppercase">{weekday.format(s.startsAt)}</span>
                            <span className="text-[0.75rem] whitespace-nowrap text-muted-foreground">
                              {brusselsTime(s.startsAt)}–{brusselsTime(s.endsAt)}
                            </span>
                          </span>
                        </Link>
                      </td>
                      <td className={td}>
                        <Link href={link} className="grid gap-0.5 hover:underline">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className={cn("font-semibold", !past && "text-foreground")}>{show(s.title, locale)}</span>
                            <StatusPill tone={isWebinar(s) ? "info" : "gold"}>{(s.categoryKey && labelIn(custom.get(s.categoryKey), locale)) || tr(`booking.eventCategory.${s.eventCategory ?? "special_activity"}`)}</StatusPill>
                          </span>
                          <span className="text-[0.75rem] text-muted-foreground">{isWebinar(s) ? "WebinarGeek" : (s.location ?? "–")}</span>
                        </Link>
                      </td>
                      <td className={td}>{s.capacity ? <OccupancyBar taken={s.booked + s.held} capacity={s.capacity} full={s.availableTotal <= 0} /> : <span className="text-muted-foreground">{s.booked}</span>}</td>
                      <td className={td}>
                        <StatusPill tone={st.tone}>{st.label}</StatusPill>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}
