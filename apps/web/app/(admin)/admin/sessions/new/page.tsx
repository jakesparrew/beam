import { BOOKING_CONFLICT_REASONS } from "@beam/core/booking";
import type { Locale, LocalizedText } from "@beam/core/i18n";
import { requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { customCategoryLabels, listCompanyOptions, listProductOptions, listRoomOptions } from "@/modules/booking/queries";
import { labelIn } from "@/modules/booking/ui/portal/booking-look";
import { SessionForm, type SessionFormLabels } from "@/modules/booking/ui/session-form";
import { broadcastChoices } from "../broadcast-choices";
import { PageHeader, stepFormLabels } from "@/modules/platform/ui/admin-kit";

const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";
const CATEGORIES = ["lecture", "concert", "member_event", "experience", "webinar", "special_activity", "partner_event"] as const;

/**
 * `/admin/sessions/new` (`bookings.override`, booking spec 5.1, R5, R50): a one-off session or an
 * event, created as a draft or published at once; publishing stays disabled while the title
 * misses a locale. A long form, so one step per screen (`StepForm`) with a review before saving.
 */
export default async function NewSessionPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  await requireStaff({ permission: "bookings.override" });
  const wanted = (await searchParams).category;
  const initialCategory = (CATEGORIES as readonly string[]).includes(wanted ?? "") ? (wanted as (typeof CATEGORIES)[number]) : "lecture";
  const locale = await adminLocale();
  const tr = translator(locale);
  const db = await getAppDb();
  const [products, companies, broadcasts, rooms, custom] = await Promise.all([listProductOptions(db), listCompanyOptions(db), broadcastChoices(locale), listRoomOptions(db), customCategoryLabels(db)]);
  const f = (k: string, p?: Record<string, string>) => tr(`booking.session.form.${k}`, p);
  const localeNames = { "nl-BE": tr("platform.shell.locale_nl"), "fr-BE": tr("platform.shell.locale_fr"), en: tr("platform.shell.locale_en") };
  const localized = (field: string) => ({ field, locales: localeNames, missing: tr("platform.settings.locale_missing"), complete: tr("platform.settings.locale_complete") });

  const labels: SessionFormLabels = {
    kind: tr("booking.templates.kind"),
    kinds: { day: tr("booking.kind.day"), night: tr("booking.kind.night"), event: tr("booking.kind.event") },
    title: localized(tr("booking.templates.name")),
    description: localized(tr("booking.templates.description")),
    startsAt: tr("booking.event.starts_at"),
    duration: tr("booking.templates.duration"),
    seats: tr("booking.templates.capacity_seats"),
    beds: tr("booking.templates.capacity_beds"),
    creditKind: tr("booking.templates.credit_kind"),
    creditCost: tr("booking.templates.credit_cost"),
    product: tr("booking.templates.product"),
    none: "—",
    memberOnly: tr("booking.templates.member_only"),
    location: tr("booking.templates.location"),
    eventCategory: tr("booking.session.event_category"),
    eventCategories: Object.fromEntries(CATEGORIES.map((c) => [c, tr(`booking.eventCategory.${c}`)])) as SessionFormLabels["eventCategories"],
    company: tr("booking.holds.company"),
    save: tr("booking.common.save"),
    saving: tr("platform.settings.saving"),
    createDraft: `${tr("booking.common.save")} · ${tr("booking.session.draft")}`,
    createPublish: tr("booking.session.publish"),
    missingLocales: f("fallback_locales", { locales: "{locales}" }),
    localeNames,
    warningOverlap: tr("booking.session.warning_location_overlap"),
    endsAt: tr("booking.event.ends_at"),
    price: tr("booking.event.price"),
    priceHint: f("price_hint_paid"),
    webinarGeekUrl: tr("booking.event.webinargeek_url"),
    webinarGeekUrlHint: tr("booking.event.webinargeek_url_hint"),
    webinarGeekId: tr("booking.event.webinargeek_id"),
    webinarGeekIdHint: tr("booking.event.webinargeek_id_hint"),
    webinarGeekPick: tr("booking.event.webinargeek_pick"),
    webinarGeekPickHint: tr("booking.event.webinargeek_pick_hint"),
    stepKind: tr("booking.session.step_kind"),
    stepContent: tr("booking.session.step_content"),
    stepPlanning: tr("booking.session.step_planning"),
    stepAccess: tr("booking.session.step_access"),
    steps: stepFormLabels(tr),
    hints: { kind: f("hint_kind"), content: f("hint_content"), planning: f("hint_planning"), access: f("hint_access") },
    optional: f("optional"),
    ticket: f("ticket"),
    free: f("free"),
    paid: f("paid"),
    image: f("image"),
    imageHint: f("image_hint"),
    imagePick: f("image_pick"),
    imageChange: f("image_change"),
    preview: f("preview"),
    previewTitle: f("preview_title"),
    previewText: f("preview_text"),
    seatsCount: f("seats_count", { n: "{n}" }),
    online: tr("site.blocks.events.online"),
    register: tr("site.blocks.events.register"),
    pickDate: tr("platform.calendar.pick_date"),
    addCategory: f("add_category"),
    addCategoryPlaceholder: f("add_category_placeholder"),
    add: f("add"),
    cancel: f("cancel"),
    manageCategories: f("manage_categories"),
    calendar: { previousMonth: tr("platform.calendar.previous_month"), nextMonth: tr("platform.calendar.next_month"), today: tr("platform.calendar.today"), time: tr("platform.calendar.time") },
    errors: {
      ...Object.fromEntries(BOOKING_CONFLICT_REASONS.map((r) => [r, tr(`booking.errors.${r}`)])),
      validation: tr("platform.errors.validation"),
      forbidden: tr("platform.errors.forbidden"),
      not_found: tr("platform.errors.not_found"),
    },
  };

  return (
    <div className="grid gap-6">
      <PageHeader title={tr(wanted === "webinar" ? "booking.event.new_webinar" : wanted === initialCategory ? "booking.event.new_event" : "booking.calendar.new_session")} />
      <SessionForm
        products={products.map((p) => ({ id: p.id, label: `${show(p.name, locale)} (${p.sku})` }))}
        companies={companies.map((c) => ({ id: c.id, label: c.name }))}
        labels={labels}
        broadcasts={broadcasts}
        initialCategory={initialCategory}
        rooms={rooms}
        locale={locale}
        customCategories={[...custom].map(([key, label]) => ({ key, label: labelIn(label, locale) ?? key }))}
      />
    </div>
  );
}
