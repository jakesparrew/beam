import type { Route } from "next";
import Link from "next/link";
import { cn, EmptyState } from "@beam/ui";
import type { CompanyStatus } from "@beam/core/crm";
import { formatMoney } from "@beam/core/i18n";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { listCompanies } from "@/modules/crm/queries";
import { COMPANY_STATUSES } from "@/modules/crm/companies/queries";
import { getCompanyOpenCents } from "@/modules/finance/queries";
import { PageHeader, PrimaryAction, StatusPill, Surface, td, th, type Tone } from "@/modules/platform/ui/admin-kit";
import { aboveRow, Initials, ListToolbar, listToolbarLabels, rowClass, rowLink } from "@/modules/platform/ui/admin-list-kit";

const COMPANY_TONE: Record<CompanyStatus, Tone> = { target: "muted", prospect: "info", customer: "ok", partner: "gold", inactive: "muted" };

/**
 * `/admin/companies` (`persons.read`; create with `crm.b2b`), crm spec 5.1: the companies BEAM
 * invoices and the partners that refer clients. One search (company, contact or VAT number) and a
 * chip per status; a row opens the company and shows who to call (the name opens that client), the
 * status, the number of contacts and, with `invoices.read`, what is still to be paid. Without any
 * company the page is one sentence and one button.
 */
export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const actor = await requireStaff({ permission: "persons.read" });
  const sp = await searchParams;
  const locale = await adminLocale();
  const tr = translator(locale);
  const db = await getAppDb();
  const canEdit = hasPermission(actor, "crm.b2b");
  const canInvoices = hasPermission(actor, "invoices.read");
  const status = (COMPANY_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as CompanyStatus) : undefined;
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const rows = await listCompanies(db, { ...(q ? { q } : {}), ...(status ? { status } : {}) });
  const open = canInvoices ? await getCompanyOpenCents(db, rows.map((r) => r.id)) : null;
  const c = (k: string) => tr(`crm.companies.${k}`);
  const statusLabel = (s: CompanyStatus) => tr(`crm.enums.company_status.${s}`);
  const href = (s?: CompanyStatus): Route => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(s ? { status: s } : {}) }).toString();
    return (p ? `/admin/companies?${p}` : "/admin/companies") as Route;
  };
  const create = canEdit ? <PrimaryAction href="/admin/companies/new">+ {c("create")}</PrimaryAction> : null;

  if (!rows.length && !q && !status)
    return (
      <div className="grid gap-4">
        <PageHeader title={c("title")} />
        <EmptyState title={c("empty")} description={c("empty_hint")} action={create} />
      </div>
    );

  return (
    <div className="grid gap-4">
      <PageHeader title={c("title")} description={c("subtitle")} actions={create} />

      <ListToolbar
        labels={listToolbarLabels(tr)}
        search={{ placeholder: c("search_placeholder"), defaultValue: q, label: tr("crm.common.search") }}
        hidden={{ status }}
        chips={{
          label: c("col_status"),
          items: [
            { key: "all", label: tr("crm.common.all"), href: href(), active: !status },
            ...COMPANY_STATUSES.map((s) => ({ key: s, label: statusLabel(s), href: href(s), active: status === s })),
          ],
        }}
      />

      {rows.length === 0 ? (
        <EmptyState
          title={c("no_match")}
          action={
            <Link href="/admin/companies" className="text-[0.8125rem] font-semibold hover:underline">
              {c("show_all")}
            </Link>
          }
        />
      ) : (
        <Surface flush data-testid="companies-list">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-[0.8125rem]">
              <caption className="sr-only">{c("title")}</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={th}>{c("col_name")}</th>
                  <th scope="col" className={cn(th, "w-[32%]")}>{c("main_contact")}</th>
                  <th scope="col" className={cn(th, "w-40")}>{c("col_status")}</th>
                  <th scope="col" className={cn(th, "w-28 text-right")}>{c("col_contacts")}</th>
                  {open ? <th scope="col" className={cn(th, "w-32 text-right")}>{c("col_open")}</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={rowClass} data-testid="companies-row">
                    <td className={td}>
                      <span className="flex items-center gap-2.5">
                        <Initials name={r.name} />
                        <span className="grid leading-tight">
                          <Link href={`/admin/companies/${r.id}`} className={cn(rowLink, "font-medium hover:underline")}>
                            {r.name}
                          </Link>
                          {r.vatNumber ? <span className="text-[0.75rem] text-muted-foreground tabular-nums">{r.vatNumber}</span> : null}
                        </span>
                      </span>
                    </td>
                    <td className={td}>
                      {r.mainContact ? (
                        <span className="grid leading-tight">
                          <Link href={`/admin/persons/${r.mainContact.personId}`} className={cn(aboveRow, "w-fit font-medium hover:underline")}>
                            {r.mainContact.name}
                          </Link>
                          <span className="text-[0.75rem] text-muted-foreground">{r.mainContact.email ?? r.mainContact.phone}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{c("no_contact")}</span>
                      )}
                    </td>
                    <td className={td}>
                      <span className="flex flex-wrap gap-1">
                        <StatusPill tone={COMPANY_TONE[r.status]}>{statusLabel(r.status)}</StatusPill>
                        {r.isPartner && r.status !== "partner" ? <StatusPill tone="gold">{statusLabel("partner")}</StatusPill> : null}
                      </span>
                    </td>
                    <td className={cn(td, "text-right tabular-nums")}>{r.contacts}</td>
                    {open ? <td className={cn(td, "text-right tabular-nums", open.has(r.id) ? "font-semibold" : "text-muted-foreground")}>{open.has(r.id) ? formatMoney(open.get(r.id)!, locale) : "–"}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}
