import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { listStaffForAssignment } from "@/modules/platform/api";
import { companyFormLabels, companyFormValues, companyOptions } from "@/modules/crm/companies/queries";
import { CompanyForm } from "@/modules/crm/ui/company-form";
import { PageHeader } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

/** `/admin/companies/new` (`crm.b2b`), crm spec 5.1: one short form; saving opens the company. */
export default async function NewCompanyPage() {
  const actor = await requireStaff({ permission: "crm.b2b" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const staff = await listStaffForAssignment(await getAppDb(), { permission: "crm.b2b" });
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-4">
      <BackLink href="/admin/companies">{tr("crm.companies.title")}</BackLink>
      <PageHeader title={tr("crm.companies.create")} />
      <CompanyForm
        initial={companyFormValues(null, actor.userId)}
        {...companyOptions(tr, locale)}
        owners={staff.map((s) => ({ value: s.userId, label: s.name }))}
        locale={locale}
        canCreatePerson={hasPermission(actor, "persons.write")}
        labels={companyFormLabels(tr)}
      />
    </div>
  );
}
