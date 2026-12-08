/**
 * One day of the planning (owner, December 2026), shown in the pop-up: the day as usual, closed or
 * with other hours (`settings.write`), each session of the day on or off (`bookings.write`) and an
 * extra session on this day only (`bookings.override`). `ClosePeriodCard` is the same form with the
 * dates still to choose. The day's own page keeps the attendees, check-in and the printed list.
 */
import Link from "next/link";
import type { Route } from "next";
import type { ReactElement } from "react";
import { DayTile, cn } from "@beam/ui";
import type { DbOrTx } from "@beam/db";
import { addDays, brusselsDate, brusselsTime } from "@beam/core/booking";
import { formatDate, type Locale, type LocalizedText } from "@beam/core/i18n";
import { hasPermission } from "@/lib/auth";
import type { Actor } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getDayView, listTemplates } from "../queries/schedule";
import { seriesDefaults } from "../server/series";
import { DayPlanForm, ExtraSession, SessionSwitch, type DayPlanLabels } from "./day-plan";
import { StatusPill } from "./kit";

type Tr = (key: string, params?: Record<string, string | number>) => string;
const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";

function dayPlanLabels(tr: Tr): DayPlanLabels {
  const p = (k: string) => tr(`booking.planning.${k}`);
  return {
    modes: { usual: p("mode_usual"), closed: p("mode_closed"), special_hours: p("mode_special") },
    mode: p("mode"),
    from: p("from"),
    until: p("until"),
    reason: p("reason"),
    reasonHint: p("reason_hint"),
    opensAt: tr("booking.exceptions.opens_at"),
    closesAt: tr("booking.exceptions.closes_at"),
    save: { usual: p("save_usual"), closed: p("save_closed"), special_hours: p("save_special") },
    saving: tr("booking.common.saving"),
    saved: p("saved"),
    conflicts: p("conflicts"),
    booked: p("booked"),
    errors: { closesAt: p("error_hours"), toOn: p("error_period"), fromOn: p("error_past"), forbidden: tr("platform.errors.forbidden"), other: tr("platform.errors.conflict") },
  };
}

export async function ClosePeriodCard({ now }: { now: Date }): Promise<ReactElement> {
  const locale = await adminLocale();
  const tr = translator(locale);
  return (
    <div className="grid gap-5">
      <div className="grid gap-1 pr-8">
        <h2 className="text-[1.0625rem] font-semibold">{tr("booking.planning.close_period")}</h2>
        <p className="text-[0.8125rem] text-muted-foreground">{tr("booking.planning.close_period_intro")}</p>
      </div>
      <DayPlanForm locale={locale} onDate={addDays(brusselsDate(now), 1)} period current={{ mode: null, reason: "", opensAt: "", closesAt: "" }} labels={dayPlanLabels(tr)} />
    </div>
  );
}

export async function DayCard({ db, actor, onDate, now }: { db: DbOrTx; actor: Extract<Actor, { kind: "staff" }>; onDate: string; now: Date }): Promise<ReactElement> {
  const locale = await adminLocale();
  const tr = translator(locale);
  const p = (k: string, v?: Record<string, string | number>) => tr(`booking.planning.${k}`, v);
  const day = await getDayView(db, { onDate });
  const today = brusselsDate(now);
  const ahead = onDate >= today;
  const canPlan = ahead && hasPermission(actor, "settings.write");
  const canAdd = ahead && hasPermission(actor, "bookings.override");
  const canSwitch = hasPermission(actor, "bookings.write");
  const whole = day.exceptions.find((e) => !e.templateIds?.length);
  const part = day.exceptions.filter((e) => e !== whole);
  const defaults = canAdd ? seriesDefaults(await listTemplates(db)) : null;
  const closed = !!whole && whole.kind !== "special_hours";
  const live = day.sessions.filter((s) => s.status !== "cancelled");
  const booked = live.reduce((n, s) => n + s.booked + s.held, 0);

  return (
    <div className="grid gap-4" data-testid="day-card">
      <div className="flex items-center gap-4 pr-8">
        <DayTile date={onDate} locale={locale} tone={onDate === today ? "today" : ahead ? "default" : "muted"} />
        <div className="grid min-w-0 gap-1">
          <h2 className="text-[1.0625rem] font-semibold first-letter:uppercase">{formatDate(onDate, locale, "full")}</h2>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground">
            {closed ? (
              <StatusPill tone="bad">{tr("booking.day.closed_banner", { name: show(whole.name, locale) })}</StatusPill>
            ) : day.openingHours ? (
              <StatusPill tone={whole ? "warn" : "ok"}>{tr("booking.day.opening_hours", { opens: day.openingHours.opensAt.slice(0, 5), closes: day.openingHours.closesAt.slice(0, 5) })}</StatusPill>
            ) : null}
            {live.length ? `${tr("booking.list.day_sessions", { count: live.length })} · ${tr("booking.list.day_booked", { booked, capacity: live.reduce((n, s) => n + s.capacity, 0) })}` : null}
          </p>
        </div>
      </div>

      {canPlan ? (
        <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
          {part.length ? <p className="text-[0.8125rem] text-[var(--status-warn)]">{p("partly", { name: part.map((e) => show(e.name, locale)).join(", ") })}</p> : null}
          <DayPlanForm
            locale={locale}
            onDate={onDate}
            current={{
              mode: whole ? (closed ? "closed" : "special_hours") : part.length ? null : "usual",
              // One text in every language was typed; the standard names stay out of the field.
              reason: whole && new Set(Object.values(whole.name)).size === 1 ? show(whole.name, locale) : "",
              opensAt: (whole?.opensAt ?? day.openingHours?.opensAt ?? "").slice(0, 5),
              closesAt: (whole?.closesAt ?? day.openingHours?.closesAt ?? "").slice(0, 5),
            }}
            labels={dayPlanLabels(tr)}
          />
        </section>
      ) : null}

      <section className="grid rounded-xl border border-border bg-card">
        {day.sessions.length ? (
          <ul>
            {day.sessions.map((s) => {
              const past = s.startsAt.getTime() <= now.getTime();
              const title = show(s.title, locale);
              const taken = s.booked + s.held;
              return (
                <li key={s.id} className="flex items-center gap-3 border-b border-border px-4 py-2.5 text-[0.8125rem] last:border-b-0">
                  <Link href={`/admin/sessions/${s.id}` as Route} className={cn("grid min-w-0 flex-1 gap-0.5 hover:underline", s.status !== "open" && "text-muted-foreground")}>
                    <span className="truncate">
                      <span className="font-semibold tabular-nums">
                        {brusselsTime(s.startsAt)}–{brusselsTime(s.endsAt)}
                      </span>{" "}
                      {title}
                    </span>
                    {s.status === "closed" && taken > 0 ? <span className="text-[0.75rem] text-[var(--status-warn)]">{p("off_with_bookings")}</span> : null}
                  </Link>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{tr("booking.list.day_booked", { booked: taken, capacity: s.capacity })}</span>
                  <span className="flex w-24 shrink-0 justify-end">
                    {s.status === "cancelled" ? (
                      <StatusPill tone="bad">{tr("booking.list.status_cancelled")}</StatusPill>
                    ) : !s.publishedAt ? (
                      <StatusPill tone="gold">{tr("booking.list.status_draft")}</StatusPill>
                    ) : past || !canSwitch ? (
                      <StatusPill tone={past ? "muted" : s.status === "open" ? "ok" : "muted"}>{past ? tr("booking.list.status_past") : s.status === "open" ? tr("booking.list.status_open") : tr("booking.list.status_closed")}</StatusPill>
                    ) : (
                      <SessionSwitch id={s.id} open={s.status === "open"} name={`${brusselsTime(s.startsAt)} ${title}`} on={p("on")} off={p("off")} error={tr("platform.errors.conflict")} />
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-4 py-5 text-center text-[0.8125rem] text-muted-foreground">{tr("booking.day.empty")}</p>
        )}
        {defaults ? (
          <ExtraSession
            onDate={onDate}
            defaults={defaults}
            labels={{
              open: p("extra"),
              kinds: { day: tr("booking.kind.day"), night: tr("booking.kind.night") },
              start: p("start"),
              hours: p("hours"),
              seats: tr("booking.templates.capacity_seats"),
              beds: tr("booking.templates.capacity_beds"),
              add: p("add"),
              cancel: tr("booking.common.cancel"),
              saving: tr("booking.common.saving"),
              saved: p("extra_saved"),
              error: tr("platform.errors.validation"),
            }}
          />
        ) : null}
      </section>

      <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[0.8125rem]">
        <Link href={`/admin/sessions/day/${onDate}?view=list` as Route} className="font-medium hover:underline">
          {p("day_list")} →
        </Link>
        {hasPermission(actor, "settings.write") ? (
          <Link href="/admin/sessions/templates" className="text-muted-foreground hover:underline">
            {p("to_week")} →
          </Link>
        ) : null}
      </p>
    </div>
  );
}
