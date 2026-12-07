/**
 * Company queries (crm spec 4.3, 5.1), crm-P6. `contacts` counts current contacts (no
 * `ended_on`); a list row names the person to call (the main contact, else the first current one
 * by name). The detail lists every contact, current ones first, and for a partner company the
 * persons it referred (`persons.partner_company_id`, merged and erased persons left out).
 * `getCompanyHistory` words the company timeline for the company's own page.
 */
import type { DbOrTx } from "@beam/db";
import { companies, companyContacts, persons, users } from "@beam/db/schema";
import { normaliseVat, type CompanySize, type CompanyStatus, type DecisionRole, type PostalAddress } from "@beam/core/crm";
import type { Locale } from "@beam/core/i18n";
import { and, asc, eq, isNull, or, sql, type SQL } from "@/lib/ctx";
import { getTimeline, toTimelineRows } from "../timeline/queries";
import type { CompanyFormValues } from "../ui/company-form";
import type { TimelineRowView } from "../ui/timeline/event-row";

export type CompanyRow = {
  id: string;
  name: string;
  vatNumber: string | null;
  status: CompanyStatus;
  contacts: number;
  isPartner: boolean;
  /** Who to call or email; null without a current contact. */
  mainContact: { personId: string; name: string; email: string | null; phone: string | null } | null;
};

export type CompanyDetail = Omit<CompanyRow, "mainContact"> & {
  size: CompanySize | null;
  ownerUserId: string | null;
  ownerName: string | null;
  address: PostalAddress | null;
  website: string | null;
  industry: string | null;
  notes: string | null;
  partnerCommissionPct: number | null;
  contactList: Array<{
    id: string;
    personId: string;
    name: string;
    email: string | null;
    phone: string | null;
    position: string | null;
    decisionRole: DecisionRole | null;
    isPrimary: boolean;
    endedOn: string | null;
  }>;
  referredPersons: Array<{ id: string; name: string }>;
  referredCount: number;
};

const REFERRED_LIMIT = 200;

// Table names are written out: drizzle leaves them off a column in a query without joins, which breaks a subquery.
const personName = sql<string>`coalesce(nullif(trim(concat_ws(' ', persons.first_name, persons.last_name)), ''), 'C-' || lpad(persons.customer_number::text, 6, '0'))`;
const ownerName = sql<string | null>`coalesce(${users.name}, ${users.email})`;
const currentContacts = sql`from company_contacts cc join persons on persons.id = cc.person_id where cc.company_id = companies.id and cc.ended_on is null`;
const contactCount = sql<number>`(select count(*)::int ${currentContacts})`;
const mainContact = sql<CompanyRow["mainContact"]>`(select json_build_object('personId', persons.id, 'name', ${personName}, 'email', persons.email, 'phone', persons.phone)
  ${currentContacts} order by cc.is_primary desc, ${personName}, cc.id limit 1)`;

/**
 * By name. `q` searches the company's name and VAT number and its current contacts; the status
 * `partner` is every company that refers clients, so also a customer with `is_partner`.
 */
export async function listCompanies(tx: DbOrTx, input: { q?: string; status?: CompanyStatus; limit?: number }): Promise<CompanyRow[]> {
  const where: SQL[] = [];
  const q = input.q?.trim();
  if (q) {
    const vat = normaliseVat(q);
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(
      or(
        sql`${companies.name} ilike ${like}`,
        sql`${companies.vatNumber} ilike ${like}`,
        vat ? eq(companies.vatNumber, vat) : undefined,
        sql`exists (select 1 ${currentContacts} and (${personName} ilike ${like} or persons.email ilike ${like}))`,
      )!,
    );
  }
  if (input.status === "partner") where.push(or(eq(companies.status, "partner"), eq(companies.isPartner, true))!);
  else if (input.status) where.push(eq(companies.status, input.status));
  const rows = await tx
    .select({
      id: companies.id,
      name: companies.name,
      vatNumber: companies.vatNumber,
      status: companies.status,
      contacts: contactCount,
      isPartner: companies.isPartner,
      mainContact,
    })
    .from(companies)
    .where(where.length ? and(...where) : undefined)
    .orderBy(sql`lower(${companies.name})`, asc(companies.id))
    .limit(Math.min(Math.max(input.limit ?? 200, 1), 500));
  return rows.map((r) => ({ ...r, contacts: Number(r.contacts) }));
}

export async function getCompany(tx: DbOrTx, id: string): Promise<CompanyDetail | null> {
  const [row] = await tx
    .select({ c: companies, ownerName, contacts: contactCount })
    .from(companies)
    .leftJoin(users, eq(users.id, companies.ownerUserId))
    .where(eq(companies.id, id));
  if (!row) return null;
  const c = row.c;
  const contactList = await tx
    .select({
      id: companyContacts.id,
      personId: companyContacts.personId,
      name: personName,
      email: persons.email,
      phone: persons.phone,
      position: companyContacts.position,
      decisionRole: companyContacts.decisionRole,
      isPrimary: companyContacts.isPrimary,
      endedOn: companyContacts.endedOn,
    })
    .from(companyContacts)
    .innerJoin(persons, eq(persons.id, companyContacts.personId))
    .where(eq(companyContacts.companyId, id))
    .orderBy(sql`${companyContacts.endedOn} is not null`, sql`${companyContacts.isPrimary} desc`, asc(personName), asc(companyContacts.id));

  const referredWhere = and(eq(persons.partnerCompanyId, id), isNull(persons.mergedIntoPersonId), isNull(persons.erasedAt));
  const [referredPersons, [count]] = c.isPartner
    ? await Promise.all([
        tx.select({ id: persons.id, name: personName }).from(persons).where(referredWhere).orderBy(asc(personName), asc(persons.id)).limit(REFERRED_LIMIT),
        tx.select({ n: sql<number>`count(*)::int` }).from(persons).where(referredWhere),
      ])
    : [[], [{ n: 0 }]];

  return {
    id: c.id,
    name: c.name,
    vatNumber: c.vatNumber,
    status: c.status,
    size: c.size,
    ownerUserId: c.ownerUserId,
    ownerName: row.ownerName,
    contacts: Number(row.contacts),
    isPartner: c.isPartner,
    address: c.address,
    website: c.website,
    industry: c.industry,
    notes: c.notes,
    partnerCommissionPct: c.partnerCommissionPct === null ? null : Number(c.partnerCommissionPct),
    contactList,
    referredPersons,
    referredCount: Number(count?.n ?? 0),
  };
}

type Tr = (key: string, params?: Record<string, string | number>) => string;

/** The form label (`crm.companies.form.*`) of each column a `company.updated` event names (`companyAudit` in `./api`). */
const FIELD_LABELS: Record<string, string> = {
  name: "name",
  vatNumber: "vat",
  address: "address",
  website: "website",
  industry: "industry",
  size: "size",
  status: "status",
  ownerUserId: "owner",
  notes: "notes",
  isPartner: "partner",
  partnerCommissionPct: "commission",
};

/** The company's latest events for its own page: who joined or left as a contact, and what changed in the form's words. */
export async function getCompanyHistory(tx: DbOrTx, company: Pick<CompanyDetail, "id" | "contactList">, locale: Locale, tr: Tr, limit = 10): Promise<TimelineRowView[]> {
  const { items } = await getTimeline(tx, { companyId: company.id, limit });
  const rows = await toTimelineRows(tx, items, locale);
  const names = new Map(company.contactList.map((c) => [c.id, c.name]));
  return rows.map((row, i) => {
    const { kind, data } = items[i]!;
    if (kind === "company.contact_linked" || kind === "company.contact_unlinked") {
      const name = names.get(String(data.contact_id));
      return name ? { ...row, summary: tr(`crm.companies.history.${kind === "company.contact_linked" ? "contact_added" : "contact_left"}`, { name }) } : row;
    }
    if (kind === "company.updated" && Array.isArray(data.fields)) {
      const fields = data.fields.map((f) => FIELD_LABELS[String(f)]).filter((f): f is string => !!f);
      return fields.length ? { ...row, summary: tr("crm.companies.history.changed", { fields: fields.map((f) => tr(`crm.companies.form.${f}`)).join(", ") }) } : row;
    }
    return row;
  });
}

// ---------------------------------------------------------------------------
// Screen helpers (server side): values, options and labels of `ui/company-form.tsx` and `ui/contact-list.tsx`
// ---------------------------------------------------------------------------

const COMPANY_SIZES = ["1_9", "10_49", "50_249", "250_plus"] as const;
/** In the order of the list's chips and the form's select. */
export const COMPANY_STATUSES = ["customer", "prospect", "target", "partner", "inactive"] as const satisfies readonly CompanyStatus[];
const DECISION_ROLES = ["decision_maker", "influencer", "user", "gatekeeper"] as const;
/** Belgium and its neighbours first, then the rest of the EU, Switzerland and the United Kingdom. */
const COUNTRIES = ["BE", "NL", "FR", "LU", "DE", "AT", "BG", "CH", "CY", "CZ", "DK", "EE", "ES", "FI", "GB", "GR", "HR", "HU", "IE", "IT", "LT", "LV", "MT", "PL", "PT", "RO", "SE", "SI", "SK"];

/** The form's values: those of a company, or the blanks of a new customer that `ownerUserId` follows up. */
export function companyFormValues(company: CompanyDetail | null, ownerUserId = ""): CompanyFormValues {
  const a = company?.address;
  return {
    ...(company ? { id: company.id } : {}),
    name: company?.name ?? "",
    vatNumber: company?.vatNumber ?? "",
    street: a?.street ?? "",
    number: a?.number ?? "",
    box: a?.box ?? "",
    postalCode: a?.postal_code ?? "",
    city: a?.city ?? "",
    country: a?.country ?? "BE",
    website: company?.website ?? "",
    industry: company?.industry ?? "",
    size: company?.size ?? "",
    status: company?.status ?? "customer",
    ownerUserId: company ? (company.ownerUserId ?? "") : ownerUserId,
    notes: company?.notes ?? "",
    // An imported company can have the status without the flag; saving it sets both.
    isPartner: company ? company.isPartner || company.status === "partner" : false,
    partnerCommissionPct: company?.partnerCommissionPct == null ? "" : String(company.partnerCommissionPct),
  };
}

export function companyFormLabels(tr: Tr) {
  const f = (k: string) => tr(`crm.companies.form.${k}`);
  const p = (k: string) => tr(`crm.persons.new.${k}`);
  return {
    company: f("section_company"),
    name: f("name"),
    vat: f("vat"),
    address: f("address"),
    street: p("street"),
    number: p("number"),
    box: p("box"),
    postalCode: p("postal_code"),
    city: p("city"),
    country: p("country"),
    mainContact: tr("crm.companies.main_contact"),
    isPartner: f("is_partner"),
    commission: f("commission"),
    more: f("more"),
    status: f("status"),
    owner: f("owner"),
    website: f("website"),
    industry: f("industry"),
    size: f("size"),
    notes: f("notes"),
    vatTaken: f("vat_taken"),
    vatInvalid: f("vat_invalid"),
    create: f("create"),
    save: tr("crm.common.save"),
    saving: tr("crm.common.saving"),
    cancel: tr("crm.common.cancel"),
    error: tr("crm.common.error"),
    contact: contactPersonLabels(tr),
  };
}

/** The form's selects; `country` (the company's own) joins the list when it is not on it. */
export function companyOptions(tr: Tr, locale: Locale, country = "BE") {
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const codes = /^[A-Z]{2}$/.test(country) ? [...new Set([...COUNTRIES, country])] : COUNTRIES;
  return {
    sizes: COMPANY_SIZES.map((s) => ({ value: s, label: tr(`crm.enums.company_size.${s}`) })),
    statuses: COMPANY_STATUSES.map((s) => ({ value: s, label: tr(`crm.enums.company_status.${s}`) })),
    countries: codes.map((c) => ({ value: c, label: names.of(c) ?? c })),
  };
}

/** `ui/contact-person.tsx`: a new person, or a client BEAM already knows. `useClient` keeps its `{name}`. */
function contactPersonLabels(tr: Tr) {
  const c = (k: string, params?: Record<string, string>) => tr(`crm.companies.contact.${k}`, params);
  const p = (k: string) => tr(`crm.persons.new.${k}`);
  return {
    firstName: p("first_name"),
    lastName: p("last_name"),
    email: p("email"),
    phone: p("phone"),
    client: c("client"),
    pick: c("pick"),
    search: tr("crm.persons.list.search_placeholder"),
    noMatch: c("no_match"),
    toExisting: c("to_existing"),
    toNew: c("to_new"),
    emailTaken: c("email_taken"),
    useClient: c("use_client", { name: "{name}" }),
    exists: c("exists"),
    needIdentity: p("need_identity"),
    invalidEmail: c("invalid_email"),
  };
}

export function contactListLabels(tr: Tr) {
  const c = (k: string) => tr(`crm.companies.contact.${k}`);
  return {
    title: tr("crm.companies.detail.contacts"),
    empty: tr("crm.companies.detail.contacts_empty"),
    former: tr("crm.companies.detail.former"),
    position: c("position"),
    decisionRole: c("decision_role"),
    mainContact: tr("crm.companies.main_contact"),
    add: c("add"),
    edit: tr("crm.common.edit"),
    left: c("left"),
    save: tr("crm.common.save"),
    saving: tr("crm.common.saving"),
    cancel: tr("crm.common.cancel"),
    error: tr("crm.common.error"),
    decisionRoles: Object.fromEntries(DECISION_ROLES.map((r) => [r, tr(`crm.enums.decision_role.${r}`)])) as Record<string, string>,
    person: contactPersonLabels(tr),
  };
}
