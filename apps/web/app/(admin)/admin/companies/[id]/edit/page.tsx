import type { Route } from "next";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { listStaffForAssignment } from "@/modules/platform/api";
import { companyFormLabels, companyFormValues, companyOptions, getCompany } from "@/modules/crm/companies/queries";
import { CompanyForm } from "@/modules/crm/ui/company-form";
import { PageHeader } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `/admin/companies/[id]/edit` (`crm.b2b`), crm spec 5.1: the form of a new company, filled in; contacts are changed on the company page. */
export default async function EditCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff({ permission: "crm.b2b" });
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const locale = await adminLocale();
  const tr = translator(locale);
  const db = await getAppDb();
  const company = await getCompany(db, id);
  if (!company) notFound();
  const owners = (await listStaffForAssignment(db, { permission: "crm.b2b" })).map((s) => ({ value: s.userId, label: s.name }));
  // Whoever follows the company up stays selectable, also without `crm.b2b` today.
  if (company.ownerUserId && !owners.some((o) => o.value === company.ownerUserId)) owners.push({ value: company.ownerUserId, label: company.ownerName ?? "–" });
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-4">
      <BackLink href={`/admin/companies/${id}` as Route}>{company.name}</BackLink>
      <PageHeader title={tr("crm.companies.edit")} />
      <CompanyForm initial={companyFormValues(company)} {...companyOptions(tr, locale, company.address?.country)} owners={owners} locale={locale} labels={companyFormLabels(tr)} />
    </div>
  );
}
