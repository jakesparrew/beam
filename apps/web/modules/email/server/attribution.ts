/**
 * Campaign attribution (email spec section 2 `v_email_attribution`, decision 45), email-P9.
 *
 * Last click within 7 days before payment, campaigns and automations alike; fully refunded
 * orders are excluded, partially refunded ones count with their paid total.
 *
 * - `getCampaignAttribution(db, { from, to })`: ops' marketing dashboards. One row per campaign
 *   (`campaignId`, `automationId` null) and one per automation (`campaignId` null) with an
 *   attributed order paid in `[from, to)`; sorted by revenue, then name.
 * - `campaignAttributionTotals(db, campaignId)`: the campaign report's `attribution` block.
 * - `mailBookings` and `mailSources`: the same last click for bookings, per newsletter or automation
 *   and per booking or order (the client's activity); `linkNames`: the buttons by their own text.
 */
import type { DbOrTx } from "@beam/db";
import { emailTemplateVersions } from "@beam/db/schema";
import { URL_SEGMENT, type Locale } from "@beam/core/i18n";
import { inArray, sql, type SQL } from "@/lib/ctx";
import { rowsOf } from "@/lib/sensitive";
import { appOrigin } from "./merge-fields";

export const ATTRIBUTION_WINDOW_DAYS = 7;

export type AttributionTotals = { orders: number; revenueCents: number; firstPurchases: number };

export type CampaignAttributionRow = {
  campaignId: string | null;
  automationId: string | null;
  name: string;
  orders: number;
  revenueCents: number;
  firstPurchases: number;
};

type Raw = {
  campaign_id: string | null;
  automation_id: string | null;
  name: string | null;
  orders: number | string;
  revenue_cents: number | string | null;
  first_purchases: number | string;
};

const n = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number(v));

export async function getCampaignAttribution(db: DbOrTx, input: { from: Date; to: Date }): Promise<CampaignAttributionRow[]> {
  if (!(input.from instanceof Date) || !(input.to instanceof Date) || Number.isNaN(input.from.getTime()) || Number.isNaN(input.to.getTime())) return [];
  if (input.to.getTime() <= input.from.getTime()) return [];
  const rows = rowsOf<Raw>(
    await db.execute(sql`
      with a as (
        select va.campaign_id, case when va.campaign_id is null then va.automation_id end as automation_id,
          va.order_id, va.total_cents, va.is_first_purchase
        from v_email_attribution va
        where va.paid_at >= ${input.from.toISOString()}::timestamptz and va.paid_at < ${input.to.toISOString()}::timestamptz
          and (va.campaign_id is not null or va.automation_id is not null)
      )
      select a.campaign_id, a.automation_id, coalesce(c.name, au.name) as name,
        count(*)::int as orders,
        coalesce(sum(a.total_cents), 0)::bigint as revenue_cents,
        count(*) filter (where a.is_first_purchase)::int as first_purchases
      from a
      left join campaigns c on c.id = a.campaign_id
      left join automations au on au.id = a.automation_id
      group by a.campaign_id, a.automation_id, c.name, au.name
      order by revenue_cents desc, name asc nulls last`),
  );
  return rows.map((r) => ({
    campaignId: r.campaign_id,
    automationId: r.automation_id,
    name: r.name ?? "",
    orders: n(r.orders),
    revenueCents: n(r.revenue_cents),
    firstPurchases: n(r.first_purchases),
  }));
}

/** All orders attributed to one campaign, whenever they were paid. */
export async function campaignAttributionTotals(db: DbOrTx, campaignId: string): Promise<AttributionTotals> {
  const [row] = rowsOf<{ orders: number | string; revenue_cents: number | string | null; first_purchases: number | string }>(
    await db.execute(sql`
      select count(*)::int as orders,
        coalesce(sum(total_cents), 0)::bigint as revenue_cents,
        count(*) filter (where is_first_purchase)::int as first_purchases
      from v_email_attribution where campaign_id = ${campaignId}::uuid`),
  );
  return { orders: n(row?.orders), revenueCents: n(row?.revenue_cents), firstPurchases: n(row?.first_purchases) };
}

// ---------------------------------------------------------------------------
// Bookings (owner, December 2026): a booking paid with sessions left or free has no order
// ---------------------------------------------------------------------------

export type MailSource = {
  messageId: string;
  /** The newsletter or automation the mail belongs to. */
  name: string;
  subject: string | null;
  url: string | null;
  templateVersionId: string | null;
};
export type MailBooking = MailSource & {
  bookingId: string;
  personId: string;
  personName: string;
  sessionKind: string;
  startsAt: Date;
  bookedAt: Date;
};

/**
 * Each booking the client made themself (website, portal or waiting list; no guest seat, no
 * moved booking) with the last click in a newsletter or automation mail in the 7 days before it.
 * Matched on the client, so booking with another email address is not recognised.
 */
const bookingSources = (bookings: SQL): SQL => sql`
  select distinct on (b.id) b.id as booking_id, b.person_id, b.status::text as status, b.created_at as booked_at, s.kind::text as session_kind, s.starts_at,
    m.id as message_id, m.campaign_id, en.automation_id, coalesce(c.name, au.name, m.subject, '') as name, m.subject, e.url, m.template_version_id
  from bookings b
  join sessions s on s.id = b.session_id
  join email_messages m on m.person_id = b.person_id and m.kind in ('campaign', 'automation')
  join email_events e on e.email_message_id = m.id and e.type = 'clicked'
    and e.occurred_at <= b.created_at and b.created_at <= e.occurred_at + make_interval(days => ${ATTRIBUTION_WINDOW_DAYS})
  left join campaigns c on c.id = m.campaign_id
  left join automation_enrolments en on en.id = m.enrolment_id
  left join automations au on au.id = en.automation_id
  where b.source in ('site', 'portal', 'waitlist') and b.guest_of_booking_id is null and b.rescheduled_from_booking_id is null and (${bookings})
  order by b.id, e.occurred_at desc, e.id`;

/** The bookings that came from one newsletter or automation (cancelled and unpaid ones left out), newest first. */
export async function mailBookings(db: DbOrTx, of: { campaignId: string } | { automationId: string }): Promise<MailBooking[]> {
  const [clicked, mine] =
    "campaignId" in of
      ? [sql`cm.campaign_id = ${of.campaignId}::uuid`, sql`x.campaign_id = ${of.campaignId}::uuid`]
      : [sql`cm.enrolment_id in (select id from automation_enrolments where automation_id = ${of.automationId}::uuid)`, sql`x.automation_id = ${of.automationId}::uuid`];
  const rows = rowsOf<Record<string, string | null>>(
    await db.execute(sql`
      select x.*, concat_ws(' ', p.first_name, p.last_name) as person_name
      from (${bookingSources(sql`b.person_id in (select cm.person_id from email_messages cm where cm.clicked_at is not null and ${clicked})`)}) x
      join persons p on p.id = x.person_id
      where x.status in ('confirmed', 'attended', 'no_show') and ${mine}
      order by x.booked_at desc, x.booking_id`),
  );
  return rows.map((r) => ({
    bookingId: r.booking_id!,
    personId: r.person_id!,
    personName: r.person_name ?? "",
    sessionKind: r.session_kind!,
    startsAt: new Date(r.starts_at!),
    bookedAt: new Date(r.booked_at!),
    messageId: r.message_id!,
    name: r.name ?? "",
    subject: r.subject ?? null,
    url: r.url ?? null,
    templateVersionId: r.template_version_id ?? null,
  }));
}

/** The mail each booking and order came from, by booking or order id (the client's activity). */
export async function mailSources(db: DbOrTx, ids: { bookingIds: readonly string[]; orderIds: readonly string[] }): Promise<Map<string, MailSource>> {
  const list = (xs: readonly string[]) => sql.join(xs.map((id) => sql`${id}::uuid`), sql`, `);
  const [b, o] = await Promise.all([
    ids.bookingIds.length ? db.execute(sql`select x.booking_id as id, x.* from (${bookingSources(sql`b.id in (${list(ids.bookingIds)})`)}) x`) : null,
    ids.orderIds.length
      ? db.execute(sql`
          select va.order_id as id, va.email_message_id as message_id, coalesce(c.name, au.name, m.subject, '') as name, m.subject, null as url, m.template_version_id
          from v_email_attribution va join email_messages m on m.id = va.email_message_id
          left join campaigns c on c.id = va.campaign_id left join automations au on au.id = va.automation_id
          where va.order_id in (${list(ids.orderIds)})`)
      : null,
  ]);
  return new Map(
    [b, o].flatMap((r) => (r ? rowsOf<{ id: string; message_id: string; name: string; subject: string | null; url: string | null; template_version_id: string | null }>(r) : [])).map((r) => [
      r.id,
      { messageId: r.message_id, name: r.name, subject: r.subject, url: r.url, templateVersionId: r.template_version_id },
    ]),
  );
}

/** `tracked`: the sent mails whose opens and clicks are measured (service mails have no tracking, rule 50). */
export type MailStats = { sent: number; tracked: number; opened: number; clicked: number };

/** Sent, opened and clicked per mail (template slug) of one automation. */
export async function automationMailStats(db: DbOrTx, automationId: string): Promise<Map<string, MailStats>> {
  const rows = rowsOf<{ slug: string } & MailStats>(
    await db.execute(sql`
      select t.slug, count(m.sent_at)::int as sent, (count(m.sent_at) filter (where m.purpose is not null))::int as tracked,
        count(m.opened_at)::int as opened, count(m.clicked_at)::int as clicked
      from automation_enrolments en
      join email_messages m on m.enrolment_id = en.id
      join email_template_versions v on v.id = m.template_version_id
      join email_templates t on t.id = v.template_id
      where en.automation_id = ${automationId}::uuid group by t.slug`),
  );
  return new Map(rows.map((r) => [r.slug, { sent: n(r.sent), tracked: n(r.tracked), opened: n(r.opened), clicked: n(r.clicked) }]));
}

// ---------------------------------------------------------------------------
// What was clicked, in words
// ---------------------------------------------------------------------------

/**
 * Link address -> the text on the button (or the picture's description), over every language of a mail.
 * A click stores the address the client got, so `{{portal_url}}` is filled in as in `merge-fields.ts`.
 */
export function linkNames(document: unknown): Map<string, string> {
  const names = new Map<string, string>();
  const add = (href: string, text: string, locale: Locale) => {
    const url = href.replace(/\{\{\s*portal_url\s*\}\}/, `${appOrigin()}/${URL_SEGMENT[locale]}/account`);
    if (!names.has(url)) names.set(url, text.trim());
  };
  const walk = (v: unknown, locale: Locale): void => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, locale));
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    const text = [o.label, o.alt].find((x): x is string => typeof x === "string" && !!x.trim());
    if (typeof o.href === "string" && text) add(o.href, text, locale);
    if (o.type === "text" && typeof o.markdown === "string") for (const [, label, href] of o.markdown.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) add(href!, label!, locale);
    Object.values(o).forEach((x) => walk(x, locale));
  };
  const blocks = (document as { locales?: Partial<Record<Locale, unknown>> } | null)?.locales ?? {};
  for (const locale of Object.keys(URL_SEGMENT) as Locale[]) walk(blocks[locale], locale);
  return names;
}

/** "Schrijf je in" when the mail names it, else the page ("/events/open-huis"). */
export function linkName(url: string | null, names: ReadonlyMap<string, string> | undefined): string | null {
  if (!url) return null;
  return names?.get(url) ?? (url.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "") || url);
}

/** `linkNames` of the given template versions. */
export async function versionLinkNames(db: DbOrTx, versionIds: readonly (string | null)[]): Promise<Map<string, Map<string, string>>> {
  const ids = [...new Set(versionIds.filter((x): x is string => !!x))];
  if (!ids.length) return new Map();
  const rows = await db.select({ id: emailTemplateVersions.id, document: emailTemplateVersions.document }).from(emailTemplateVersions).where(inArray(emailTemplateVersions.id, ids));
  return new Map(rows.map((r) => [r.id, linkNames(r.document)]));
}
