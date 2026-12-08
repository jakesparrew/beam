import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import type { CompanyStatus } from "@beam/core/crm";
import { formatDate, formatMoney } from "@beam/core/i18n";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { listOrders, type OrderListRow } from "@/modules/commerce/queries";
import { getCompanyOpenCents, listInvoices } from "@/modules/finance/queries";
import { listStaffForAssignment } from "@/modules/platform/api";
import { contactListLabels, getCompany, getCompanyHistory } from "@/modules/crm/companies/queries";
import { brusselsLocal, listTasks, taskListLabels, toTaskView } from "@/modules/crm/tasks/queries";
import { ContactList } from "@/modules/crm/ui/contact-list";
import { Panel, PanelTable } from "@/modules/crm/ui/person-360/panels";
import { ActivityList } from "@/modules/crm/ui/person-360/profile";
import { NotAvailable, safePanel } from "@/modules/crm/ui/person-360/safe-panel";
import { TaskList } from "@/modules/crm/ui/task-list";
import { PageHeader, SecondaryAction, StatusPill, type Tone } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPANY_TONE: Record<CompanyStatus, Tone> = { target: "muted", prospect: "info", customer: "ok", partner: "gold", inactive: "muted" };
const ORDER_TONE: Record<string, Tone> = { paid: "ok", pending_payment: "warn", draft: "muted", cancelled: "muted", expired: "muted", refunded: "info", partially_refunded: "info" };
const INVOICE_TONE: Record<string, Tone> = { paid: "ok", open: "warn", issued: "info", cancelled: "muted" };

/**
 * `/admin/companies/[id]` (`persons.read`; change with `crm.b2b`), crm spec 5.1, one page without
 * tabs: the header (name, status, "Edit"), the contacts with "Add contact", and beside them the
 * details an invoice needs. Below: the orders (for who may open one; "New order" with
 * `commerce.sell`), the invoices with what is still to be paid (`invoices.read`), the clients a
 * partner referred, the history and, folded at the bottom, the tasks. Orders and invoices show the
 * latest five until `?all=1`.
 */
export default async function CompanyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ all?: string }> }) {
  const actor = await requireStaff({ permission: "persons.read" });
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const locale = await adminLocale();
  const tr = translator(locale);
  const db = await getAppDb();
  const company = await getCompany(db, id);
  if (!company) notFound();

  const canEdit = hasPermission(actor, "crm.b2b");
  const canSell = hasPermission(actor, "commerce.sell");
  const canInvoices = hasPermission(actor, "invoices.read");
  const canOrders = canSell || canInvoices || hasPermission(actor, "commerce.refund");
  const canAllTasks = hasPermission(actor, "tasks.all");
  const limit = (await searchParams).all === "1" ? 200 : 5;
  const [orders, invoices, openCents, history, tasks, staff] = await Promise.all([
    canOrders ? safePanel(() => listOrders(db, { companyId: id, limit })) : null,
    canInvoices ? safePanel(() => listInvoices(db, { company, limit })) : null,
    canInvoices ? safePanel(async () => (await getCompanyOpenCents(db, [id])).get(id) ?? 0) : null,
    safePanel(() => getCompanyHistory(db, company, locale, tr)),
    listTasks(db, { userId: actor.userId, scope: canAllTasks ? "all" : "mine", companyId: id }),
    listStaffForAssignment(db, { permission: "persons.read" }),
  ]);

  const d = (k: string, p?: Record<string, string | number>) => tr(`crm.companies.detail.${k}`, p);
  const f = (k: string) => tr(`crm.companies.form.${k}`);
  const col = (k: string) => tr(`crm.person360.cols.${k}`);
  const statusLabel = (s: CompanyStatus) => tr(`crm.enums.company_status.${s}`);
  const na = tr("crm.person360.panels.not_available");
  const money = (cents: number) => <span className="font-semibold">{formatMoney(cents, locale)}</span>;
  const bought = (o: OrderListRow) => {
    const first = o.firstLine ? o.firstLine[locale] || Object.values(o.firstLine).find(Boolean) || "" : "";
    return o.lineCount > 1 ? tr("commerce.admin_orders.items_more", { first, count: o.lineCount - 1 }) : first;
  };
  const showAll = (more: boolean) =>
    more ? (
      <Link href={`/admin/companies/${id}?all=1` as Route} scroll={false} className="block border-t border-border px-5 py-2.5 text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
        {tr("crm.companies.show_all")}
      </Link>
    ) : null;
  const self = staff.find((s) => s.userId === actor.userId);
  const taskOwners = canAllTasks ? staff.map((s) => ({ value: s.userId, label: s.name })) : [{ value: actor.userId, label: self?.name ?? tr("crm.tasks.tab_mine") }];
  const openTasks = tasks.filter((t) => t.status === "open").length;

  const a = company.address;
  const addressLines = a
    ? [
        [a.street, a.number, a.box ? `${tr("crm.persons.new.box").toLowerCase()} ${a.box}` : null].filter(Boolean).join(" "),
        [a.postal_code, a.city].filter(Boolean).join(" "),
        a.country && a.country !== "BE" ? (new Intl.DisplayNames([locale], { type: "region" }).of(a.country) ?? a.country) : "",
      ].filter(Boolean)
    : [];
  const missing = <span className="text-muted-foreground">{d("missing")}</span>;
  // What an invoice needs always shows; the rest only when filled in.
  const details: Array<[string, ReactNode]> = [
    [f("vat"), company.vatNumber ? <span className="tabular-nums">{company.vatNumber}</span> : missing],
    [f("address"), addressLines.length ? addressLines.map((line) => <span key={line} className="block">{line}</span>) : missing],
    [f("commission"), company.isPartner && company.partnerCommissionPct !== null ? new Intl.NumberFormat(locale).format(company.partnerCommissionPct) : null],
    [
      f("website"),
      company.website ? (
        <a href={/^https?:\/\//i.test(company.website) ? company.website : `https://${company.website}`} target="_blank" rel="noreferrer" className="hover:underline">
          {company.website.replace(/^https?:\/\//i, "")}
        </a>
      ) : null,
    ],
    [f("industry"), company.industry],
    [f("size"), company.size ? tr(`crm.enums.company_size.${company.size}`) : null],
    [f("owner"), company.ownerName],
    [f("notes"), company.notes ? <span className="whitespace-pre-line">{company.notes}</span> : null],
  ];

  return (
    <div className="grid gap-4" data-testid="company-page">
      <BackLink href="/admin/companies">{tr("crm.companies.title")}</BackLink>
      <PageHeader
        title={company.name}
        description={
          <span className="flex flex-wrap gap-1.5">
            <StatusPill tone={COMPANY_TONE[company.status]}>{statusLabel(company.status)}</StatusPill>
            {company.isPartner && company.status !== "partner" ? <StatusPill tone="gold">{statusLabel("partner")}</StatusPill> : null}
          </span>
        }
        actions={canEdit ? <SecondaryAction href={`/admin/companies/${id}/edit` as Route}>{tr("crm.common.edit")}</SecondaryAction> : null}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
        <ContactList
          companyId={id}
          contacts={company.contactList.map(({ endedOn, ...c }) => ({ ...c, endedLabel: endedOn ? d("ended", { date: formatDate(endedOn, locale) }) : null }))}
          canEdit={canEdit}
          canCreatePerson={hasPermission(actor, "persons.write")}
          locale={locale}
          today={brusselsLocal(new Date()).slice(0, 10)}
          labels={contactListLabels(tr)}
        />

        <Panel title={d("details")} testId="company-details" className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <dl className="grid gap-3">
            {details.map(([label, value]) =>
              value ? (
                <div key={label} className="grid gap-0.5">
                  <dt className="text-[0.75rem] text-muted-foreground">{label}</dt>
                  <dd className="text-[0.8125rem] break-words">{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </Panel>

        <div className="flex min-w-0 flex-col gap-4">
          {orders ? (
            <Panel title={tr("crm.person360.panels.orders")} testId="company-orders" flush {...(canSell ? { action: { href: `/admin/orders/new?companyId=${id}`, label: d("new_order") } } : {})}>
              <PanelTable
                caption={tr("crm.person360.panels.orders")}
                columns={[
                  { key: "reference", label: col("reference") },
                  { key: "date", label: col("date"), className: "w-32" },
                  { key: "total", label: col("total"), align: "right", className: "w-28" },
                  { key: "pill", label: col("status"), className: "w-36" },
                ]}
                rows={
                  orders.ok
                    ? orders.value.rows.map((o) => ({
                        id: o.id,
                        href: `/admin/orders/${o.id}`,
                        cells: { reference: bought(o) || o.reference, date: formatDate(o.createdAt, locale), total: money(o.totalCents) },
                        pill: { tone: ORDER_TONE[o.status] ?? "muted", label: tr(`commerce.order_status.${o.status}`) },
                      }))
                    : null
                }
                empty={d("orders_empty")}
                notAvailable={na}
              />
              {showAll(orders.ok && orders.value.nextCursor !== null && limit === 5)}
            </Panel>
          ) : null}

          {invoices && !(invoices.ok && invoices.value.rows.length === 0) ? (
            <Panel title={openCents?.ok && openCents.value > 0 ? d("invoices_open", { amount: formatMoney(openCents.value, locale) }) : tr("crm.person360.panels.invoices")} testId="company-invoices" flush>
              <PanelTable
                caption={tr("crm.person360.panels.invoices")}
                columns={[
                  { key: "number", label: col("number") },
                  { key: "date", label: col("date"), className: "w-32" },
                  { key: "total", label: col("total"), align: "right", className: "w-28" },
                  { key: "pill", label: col("status"), className: "w-36" },
                ]}
                rows={
                  invoices.ok
                    ? invoices.value.rows.map((i) => ({
                        id: i.id,
                        href: `/admin/finance/invoices/${i.id}`,
                        cells: { number: i.number, date: formatDate(i.issuedOn, locale), total: money(i.totalCents) },
                        pill: i.kind === "credit_note" ? { tone: "info" as const, label: col("credit_note") } : { tone: INVOICE_TONE[i.status] ?? "muted", label: tr(`finance.admin.status.${i.status}`) },
                      }))
                    : null
                }
                empty=""
                notAvailable={na}
              />
              {showAll(invoices.ok && invoices.value.nextCursor !== null && limit === 5)}
            </Panel>
          ) : null}

          {company.isPartner ? (
            <Panel title={d("referred", { count: company.referredCount })} testId="company-referred">
              {company.referredPersons.length ? (
                <ul className="grid gap-x-4 gap-y-1.5 text-[0.8125rem] sm:grid-cols-2">
                  {company.referredPersons.map((p) => (
                    <li key={p.id}>
                      <Link href={`/admin/persons/${p.id}` as Route} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[0.8125rem] text-muted-foreground">{d("referred_empty")}</p>
              )}
            </Panel>
          ) : null}

          <Panel title={d("history")} testId="company-history" className="flex-1" flush>
            {history.ok ? (
              <ActivityList rows={history.value.map((r) => ({ id: r.id, occurredAt: r.occurredAt, time: r.timeLabel, category: r.categoryLabel, summary: r.summary, detail: r.detail, href: r.href }))} empty={d("history_empty")} />
            ) : (
              <div className="px-5 py-4">
                <NotAvailable label={na} />
              </div>
            )}
          </Panel>

          <details data-testid="company-tasks">
            <summary className="w-fit cursor-pointer text-[0.75rem] font-medium text-muted-foreground">
              {d("tasks")}
              {openTasks ? ` (${openTasks})` : ""}
            </summary>
            <div className="pt-2">
              <TaskList tasks={tasks.map((t) => toTaskView(t, locale, tr))} currentUserId={actor.userId} canAssignOthers={canAllTasks} owners={taskOwners} companyId={id} labels={taskListLabels(tr)} compact />
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
