/**
 * Timeline queries for the 360 and company pages (crm spec 4.3, 4.7, rules 3.36 and 3.37),
 * crm-P7. `getTimeline` is `listTimeline` for crm's own screens. `toTimelineRows` turns a page
 * into display rows on the server: each crm kind through its `crm.timeline.<kind>` summary,
 * another module's kind through `<module>.timeline.<kind>` when that catalogue declares one,
 * automation items through `crm.timeline.automation_item`, and any other kind as its raw kind
 * string. A sensitive note never carries a body here: its row shows the placeholder only.
 * A purchase, booking, invoice, email or message also says what it is about and links to it
 * (`loadFacts`; owner, December 2026); a booking or purchase made after a click in a newsletter or
 * automation mail names that mail, a click names the button.
 */
import type { DbOrTx } from "@beam/db";
import { companies, companyContacts, persons, segments, tasks } from "@beam/db/schema";
import { formatCustomerNumber, type TimelineCategory, type TimelineItem, type TimelinePage } from "@beam/core/crm";
import { formatDateTime, formatMoney, t, type Locale, type LocalizedText } from "@beam/core/i18n";
import { eq, inArray, sql } from "@/lib/ctx";
import { rowsOf } from "@/lib/sensitive";
import { linkName, mailSources, versionLinkNames } from "@/modules/email/api";
import type { TimelineRowView } from "../ui/timeline/event-row";
import { AUTOMATION_ITEM_PREFIX, listTimeline } from "./api";

export function getTimeline(
  tx: DbOrTx,
  input: { personId?: string; companyId?: string; before?: { occurredAt: Date; id: string }; categories?: TimelineCategory[]; limit?: number },
): Promise<TimelinePage> {
  return listTimeline(tx, input);
}

type Lookups = {
  persons: Map<string, string>;
  segments: Map<string, string>;
  tasks: Map<string, string>;
  contacts: Map<string, string>;
};

const textOf = (v: LocalizedText, locale: Locale): string => v[locale] ?? Object.values(v).find(Boolean) ?? "";
const str = (v: unknown): string | null => (typeof v === "string" && v.length ? v : null);

async function loadLookups(tx: DbOrTx, items: readonly TimelineItem[]): Promise<Lookups> {
  const ids = (kinds: string[], key: string) => [...new Set(items.filter((i) => kinds.some((k) => i.kind.startsWith(k))).map((i) => str(i.data[key])).filter((v): v is string => !!v))];
  const personIds = ids(["person.merged"], "other_person_id");
  const segmentIds = ids(["segment."], "segment_id");
  const taskIds = ids(["task."], "task_id");
  const contactIds = ids(["company.contact_"], "contact_id");
  const [p, s, tk, c] = await Promise.all([
    personIds.length ? tx.select({ id: persons.id, n: persons.customerNumber }).from(persons).where(inArray(persons.id, personIds)) : [],
    segmentIds.length ? tx.select({ id: segments.id, name: segments.name }).from(segments).where(inArray(segments.id, segmentIds)) : [],
    taskIds.length ? tx.select({ id: tasks.id, title: tasks.title }).from(tasks).where(inArray(tasks.id, taskIds)) : [],
    contactIds.length
      ? tx.select({ id: companyContacts.id, name: companies.name }).from(companyContacts).innerJoin(companies, eq(companies.id, companyContacts.companyId)).where(inArray(companyContacts.id, contactIds))
      : [],
  ]);
  return {
    persons: new Map(p.map((r) => [r.id, formatCustomerNumber(r.n)])),
    segments: new Map(s.map((r) => [r.id, r.name])),
    tasks: new Map(tk.map((r) => [r.id, r.title])),
    contacts: new Map(c.map((r) => [r.id, r.name])),
  };
}

function enumLabel(locale: Locale, group: string, value: unknown): string {
  const v = str(value);
  if (!v) return "—";
  const key = `crm.enums.${group}.${v.replace("-", "_")}`;
  return t.has(locale, key) ? t(locale, key) : v;
}

/** The catalogue params of a crm kind (`crm.timeline.<kind_with_underscore>`). */
function crmParams(item: TimelineItem, locale: Locale, l: Lookups): Record<string, string> {
  const d = item.data;
  const fields = Array.isArray(d.fields) ? (d.fields as unknown[]).map(String).join(", ") : "";
  switch (item.kind) {
    case "person.created":
    case "person.acquisition_filled":
      return { source: enumLabel(locale, "acquisition_source", d.acquisition_source) };
    case "person.updated":
    case "company.updated":
    case "opportunity.updated":
      return { fields };
    case "opportunity.created":
      return { stage: enumLabel(locale, "opportunity_stage", d.to_stage) };
    case "opportunity.stage_changed":
    case "opportunity.won":
    case "opportunity.lost":
    case "opportunity.reopened":
      return { fromStage: enumLabel(locale, "opportunity_stage", d.from_stage), toStage: enumLabel(locale, "opportunity_stage", d.to_stage) };
    case "person.locale_changed":
      return { locale: enumLabel(locale, "locale", d.to) };
    case "person.status_overridden":
      return { status: enumLabel(locale, "person_status", d.to) };
    case "person.status_override_confirmed":
      return { status: enumLabel(locale, "person_status", d.status) };
    case "person.merged":
      return { customerNumber: l.persons.get(str(d.other_person_id) ?? "") ?? "—" };
    case "interaction.logged":
      return { channel: enumLabel(locale, "interaction_channel", d.channel), summary: str(d.summary) ?? "" };
    case "consent.granted":
    case "consent.withdrawn":
      return { purpose: enumLabel(locale, "consent_purpose", d.purpose) };
    case "suppression.added":
      return { scope: enumLabel(locale, "suppression_scope", d.scope), reason: enumLabel(locale, "suppression_reason", d.reason) };
    case "tag.added":
    case "tag.removed":
      return { tag: str(d.tag_key) ?? "—" };
    case "segment.entered":
    case "segment.left":
      return { segment: l.segments.get(str(d.segment_id) ?? "") ?? "—" };
    case "task.created":
    case "task.completed":
    case "task.cancelled":
    case "task.reopened":
      return { title: l.tasks.get(str(d.task_id) ?? "") ?? "—" };
    case "sensitive.updated":
      return { key: enumLabel(locale, "sensitive_key", d.key) };
    case "declaration.accepted":
      return { version: typeof d.document_version === "number" ? String(d.document_version) : "" };
    case "company.contact_linked":
    case "company.contact_unlinked":
      return { company: l.contacts.get(str(d.contact_id) ?? "") ?? "—" };
    default:
      return {};
  }
}

function summaryOf(item: TimelineItem, locale: Locale, l: Lookups): { summary: string; detail: string | null; isUnknown: boolean } {
  if (item.id.startsWith(AUTOMATION_ITEM_PREFIX)) {
    const d = item.data;
    const outcomeKey = `crm.timeline.automation_outcomes.${str(d.outcome) ?? ""}`;
    const outcome = t.has(locale, outcomeKey) ? t(locale, outcomeKey) : (str(d.outcome) ?? "");
    const summary = t(locale, "crm.timeline.automation_item", { automation: str(d.automation_name) ?? str(d.automation_slug) ?? "—", outcome });
    return { summary, detail: null, isUnknown: false };
  }
  const [module, ...rest] = item.kind.split(".");
  const crmKey = `crm.timeline.${item.kind.replace(".", "_")}`;
  if (t.has(locale, crmKey)) {
    try {
      const summary = t(locale, crmKey, crmParams(item, locale, l));
      const detail = item.kind === "note.added" ? str(item.data.body) : null;
      return { summary, detail, isUnknown: false };
    } catch {
      return { summary: item.kind, detail: null, isUnknown: true };
    }
  }
  const ownKey = `${module}.timeline.${rest.join("_")}`;
  if (module && module !== "crm" && t.has(locale, ownKey)) {
    try {
      const params = Object.fromEntries(Object.entries(item.data).filter(([, v]) => typeof v === "string" || typeof v === "number")) as Record<string, string | number>;
      return { summary: t(locale, ownKey, params), detail: null, isUnknown: false };
    } catch {
      /* falls through to the raw kind */
    }
  }
  return { summary: item.kind, detail: null, isUnknown: true };
}

type Fact = { detail: string | null; href: string | null };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PURCHASE = /^(order|payment|refund|checkout)\./;

/** What a row is about (the items and the amount, the session, the subject) and where it opens. */
async function loadFacts(tx: DbOrTx, items: readonly TimelineItem[], locale: Locale): Promise<(item: TimelineItem) => Fact> {
  const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
  const list = (ids: readonly string[], cast: "uuid" | "bigint") => sql.join(ids.map((id) => (cast === "uuid" ? sql`${id}::uuid` : sql`${id}::bigint`)), sql`, `);
  const orderIds = [...new Set(items.filter((i) => PURCHASE.test(i.kind)).map((i) => uuid(i.data.order_id)).filter((v): v is string => !!v))];
  const mailEvents = items.filter((i) => i.kind.startsWith("email.")).map((i) => i.id);
  const bookingIds = [...new Set(items.filter((i) => i.kind === "booking.confirmed").map((i) => uuid(i.data.booking_id)).filter((v): v is string => !!v))];
  const [lines, mails, sources] = await Promise.all([
    orderIds.length
      ? tx.execute(sql`select l.order_id::text as order_id, l.description, l.quantity, o.total_cents from order_lines l join orders o on o.id = l.order_id where l.order_id in (${list(orderIds, "uuid")}) order by l.order_id, l.line_no`)
      : null,
    mailEvents.length
      ? tx.execute(sql`select a.id::text as event_id, m.id::text as message_id, m.subject, m.template_version_id::text as version_id from activity_events a join email_messages m on m.id::text = a.ref_id where a.id in (${list(mailEvents, "bigint")})`)
      : null,
    mailSources(tx, { bookingIds, orderIds: items.some((i) => i.kind === "order.paid") ? orderIds : [] }),
  ]);
  const orders = new Map<string, { names: string[]; totalCents: number }>();
  for (const r of lines ? rowsOf<{ order_id: string; description: LocalizedText; quantity: number; total_cents: number | string }>(lines) : []) {
    const order = orders.get(r.order_id) ?? { names: [], totalCents: Number(r.total_cents) };
    order.names.push(`${Number(r.quantity) > 1 ? `${r.quantity} × ` : ""}${textOf(r.description, locale)}`);
    orders.set(r.order_id, order);
  }
  const subjects = new Map((mails ? rowsOf<{ event_id: string; message_id: string; subject: string | null; version_id: string | null }>(mails) : []).map((r) => [r.event_id, r]));
  const clicked = new Set(items.filter((i) => i.kind === "email.clicked").map((i) => i.id));
  const buttons = await versionLinkNames(tx, [...[...subjects.values()].filter((m) => clicked.has(m.event_id)).map((m) => m.version_id), ...[...sources.values()].map((s) => s.templateVersionId)]);
  /** "via e-mail “December nieuwsbrief”, knop “Schrijf je in”". */
  const via = (id: string | null): string | null => {
    const source = id ? sources.get(id) : undefined;
    if (!source) return null;
    const button = linkName(source.url, buttons.get(source.templateVersionId ?? ""));
    return button ? t(locale, "crm.timeline.via_mail_button", { mail: source.name, button }) : t(locale, "crm.timeline.via_mail", { mail: source.name });
  };

  return ({ id, kind, data: d }) => {
    const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ") || null;
    const cents = typeof d.total_cents === "number" ? formatMoney(d.total_cents, locale) : null;
    const label = (key: string) => (t.has(locale, key) ? t(locale, key) : null);
    if (PURCHASE.test(kind)) {
      const orderId = uuid(d.order_id);
      const order = orderId ? orders.get(orderId) : undefined;
      return order ? { detail: join(order.names.join(", "), formatMoney(order.totalCents, locale), kind === "order.paid" ? via(orderId) : null), href: `/admin/orders/${orderId}` } : { detail: cents, href: null };
    }
    if (kind.startsWith("invoice.") || kind.startsWith("credit_note.")) {
      const invoiceId = uuid(d.invoice_id) ?? uuid(d.credit_note_id);
      return { detail: join(str(d.number), cents), href: invoiceId ? `/admin/finance/invoices/${invoiceId}` : null };
    }
    if (kind.startsWith("booking.")) {
      const bookingId = uuid(d.booking_id);
      const startsAt = str(d.starts_at);
      return { detail: join(label(`booking.kind.${str(d.session_kind) ?? ""}`), startsAt ? formatDateTime(new Date(startsAt), locale, "short") : null, kind === "booking.confirmed" ? via(bookingId) : null), href: bookingId ? `/admin/bookings/${bookingId}` : null };
    }
    if (kind.startsWith("email.")) {
      const mail = subjects.get(id);
      const button = mail && kind === "email.clicked" ? linkName(str(d.url), buttons.get(mail.version_id ?? "")) : null;
      return mail ? { detail: join(button ? `“${button}”` : null, mail.subject), href: `/admin/email/messages/${mail.message_id}` } : { detail: null, href: null };
    }
    if (kind.startsWith("inbox.")) {
      const threadId = uuid(d.thread_id);
      return { detail: null, href: threadId ? `/admin/inbox/${threadId}` : null };
    }
    if (kind.startsWith("credits.") && typeof d.units === "number") {
      const unit = label(`credits.enum.kind.${str(d.credit_kind) ?? ""}`);
      return { detail: d.credit_kind === "euro" ? formatMoney(d.units, locale) : unit ? `${d.units} × ${unit.toLowerCase()}` : null, href: null };
    }
    if (kind.startsWith("webinar.") && d.title && typeof d.title === "object") return { detail: textOf(d.title as LocalizedText, locale), href: null };
    return { detail: null, href: null };
  };
}

/** Display rows for a timeline page (rule 3.37). */
export async function toTimelineRows(tx: DbOrTx, items: readonly TimelineItem[], locale: Locale): Promise<TimelineRowView[]> {
  const [lookups, factOf] = await Promise.all([loadLookups(tx, items), loadFacts(tx, items, locale)]);
  return items.map((item) => {
    const mode = (item.data as { mode?: unknown }).mode;
    const s = item.isSensitive ? { summary: t(locale, "crm.timeline.sensitive_note"), detail: null, isUnknown: false } : summaryOf(item, locale, lookups);
    const fact = item.isSensitive ? null : factOf(item);
    const catKey = `crm.timeline.categories.${item.category}`;
    return {
      id: item.id,
      occurredAt: item.occurredAt.toISOString(),
      timeLabel: formatDateTime(item.occurredAt, locale),
      kind: item.kind,
      category: item.category,
      categoryLabel: t.has(locale, catKey) ? t(locale, catKey) : item.category,
      summary: s.summary,
      detail: s.detail ?? fact?.detail ?? null,
      href: fact?.href ?? null,
      modeLabel: typeof mode === "string" ? enumLabel(locale, "activity_mode", mode) : null,
      isSensitive: item.isSensitive,
      isUnknown: s.isUnknown,
    };
  });
}
