/**
 * One time of the weekly planning (owner, December 2026), shown in the pop-up and on
 * `/admin/sessions/templates/[id]` (`settings.write`): on or off, the days, the hour, the length
 * and the places; everything else sits behind "More settings". A new one starts from the planning
 * that exists (`seriesDefaults`).
 */
import type { ReactElement } from "react";
import type { DbOrTx } from "@beam/db";
import { BOOKING_CONFLICT_REASONS, brusselsDate } from "@beam/core/booking";
import type { Locale, LocalizedText } from "@beam/core/i18n";
import { NotFoundError } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getTemplate, listProductOptions, listTemplates } from "../queries/schedule";
import { seriesDefaults, seriesValues } from "../server/series";
import { SeriesForm } from "./series-form";

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";

export async function SeriesCard({ db, id, weekday, now }: { db: DbOrTx; id: string | null; weekday: number | null; now: Date }): Promise<ReactElement> {
  const locale = await adminLocale();
  const tr = translator(locale);
  const p = (k: string, v?: Record<string, string | number>) => tr(`booking.planning.${k}`, v);
  const found = id ? await getTemplate(db, id, now) : null;
  if (id && !found) throw new NotFoundError("template_not_found");
  const row = found?.template ?? null;
  const defaults = seriesDefaults(await listTemplates(db));
  const products = await listProductOptions(db);
  const booked = found?.kept.filter((k) => k.bookings > 0).length ?? 0;
  const today = brusselsDate(now);
  const localeNames = { "nl-BE": tr("platform.shell.locale_nl"), "fr-BE": tr("platform.shell.locale_fr"), en: tr("platform.shell.locale_en") };
  const localized = (field: string) => ({ field, locales: localeNames, missing: tr("platform.settings.locale_missing"), complete: tr("platform.settings.locale_complete") });

  return (
    <SeriesForm
      key={row ? `${row.id}:${row.version}` : "new"}
      series={row ? { id: row.id, version: row.version, isActive: row.isActive } : null}
      today={today}
      initial={{
        ...(row ? seriesValues(row) : defaults.day),
        kind: row?.kind ?? "day",
        weekdays: row?.weekdays ?? (weekday ? [weekday] : []),
        activeFromOn: row?.activeFromOn ?? today,
        activeToOn: row?.activeToOn ?? "",
      }}
      defaults={defaults}
      products={products.map((x) => ({ id: x.id, label: `${show(x.name, locale)} (${x.sku})` }))}
      labels={{
        title: row ? `${show(row.name, locale)} · ${row.startTime.slice(0, 5)}` : p("new_title"),
        intro: row ? (booked ? p("edit_booked", { count: booked }) : p("edit_intro")) : p("new_intro"),
        active: p("active"),
        kinds: { day: tr("booking.kind.day"), night: tr("booking.kind.night"), event: tr("booking.kind.event") },
        kind: tr("booking.templates.kind"),
        days: p("days"),
        weekdays: WEEKDAYS.map((d) => tr(`booking.weekday.${d}`)),
        start: p("start"),
        addTime: p("add_time"),
        removeTime: p("remove_time"),
        hours: p("hours"),
        seats: tr("booking.templates.capacity_seats"),
        beds: tr("booking.templates.capacity_beds"),
        more: p("more"),
        name: localized(tr("booking.templates.name")),
        description: localized(tr("booking.templates.description")),
        location: tr("booking.templates.location"),
        from: tr("booking.templates.active_from"),
        until: tr("booking.templates.active_to"),
        creditKind: tr("booking.templates.credit_kind"),
        creditCost: tr("booking.templates.credit_cost"),
        product: tr("booking.templates.product"),
        memberOnly: tr("booking.templates.member_only"),
        none: "–",
        save: tr("booking.common.save"),
        add: p("add"),
        saving: tr("booking.common.saving"),
        saved: p("saved"),
        pickDay: p("pick_day"),
        incomplete: tr("booking.templates.incomplete_name"),
        warningOverlap: tr("booking.session.warning_location_overlap"),
        warningHours: p("warning_hours"),
        errors: {
          ...Object.fromEntries(BOOKING_CONFLICT_REASONS.map((r) => [r, tr(`booking.errors.${r}`)])),
          validation: tr("platform.errors.validation"),
          forbidden: tr("platform.errors.forbidden"),
          not_found: tr("platform.errors.not_found"),
        },
      }}
    />
  );
}
