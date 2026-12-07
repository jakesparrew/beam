"use client";
/**
 * The company form of `/admin/companies/new` and `/admin/companies/[id]/edit` (crm spec 5.1, rule
 * 3.45), one screen: what an invoice needs (name, VAT number, address), for a new company its main
 * contact, the switch "refers clients to us" with the commission, and the rest folded under "More
 * details" (open when editing). Only the name is required. A taken or invalid VAT number and a
 * contact's email that belongs to a client are shown on their field. The status "Partner" goes
 * with the switch: it is offered, and chosen for a new company, only while the switch is on.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Locale } from "@beam/core/i18n";
import { Alert, AlertDescription, Button, FormField, Input, Switch, Textarea } from "@beam/ui";
import { saveCompany } from "../companies/actions";
import { useContactPerson, type ContactPersonLabels } from "./contact-person";
import { Surface } from "./kit";

export type CompanyFormValues = {
  id?: string;
  name: string;
  vatNumber: string;
  street: string;
  number: string;
  box: string;
  postalCode: string;
  city: string;
  country: string;
  website: string;
  industry: string;
  size: string;
  status: string;
  ownerUserId: string;
  notes: string;
  isPartner: boolean;
  partnerCommissionPct: string;
};

export type CompanyFormLabels = {
  company: string;
  name: string;
  vat: string;
  address: string;
  street: string;
  number: string;
  box: string;
  postalCode: string;
  city: string;
  country: string;
  mainContact: string;
  isPartner: string;
  commission: string;
  more: string;
  status: string;
  owner: string;
  website: string;
  industry: string;
  size: string;
  notes: string;
  vatTaken: string;
  vatInvalid: string;
  create: string;
  save: string;
  saving: string;
  cancel: string;
  error: string;
  contact: ContactPersonLabels;
};

type Option = { value: string; label: string };

const options = (list: Option[]) =>
  list.map((o) => (
    <option key={o.value} value={o.value}>
      {o.label}
    </option>
  ));

export function CompanyForm({
  initial,
  sizes,
  statuses,
  countries,
  owners,
  locale,
  canCreatePerson = false,
  labels,
}: {
  initial: CompanyFormValues;
  sizes: Option[];
  statuses: Option[];
  countries: Option[];
  owners: Option[];
  locale: Locale;
  /** `persons.write`: the main contact of a new company may be a new person. */
  canCreatePerson?: boolean;
  labels: CompanyFormLabels;
}) {
  const router = useRouter();
  const isNew = !initial.id;
  const contact = useContactPerson({ locale, canCreate: canCreatePerson, labels: labels.contact });
  const [pending, setPending] = useState(false);
  const [isPartner, setIsPartner] = useState(initial.isPartner);
  const [status, setStatus] = useState(initial.status);
  const [error, setError] = useState<{ text: string; field?: "vatNumber" } | null>(null);

  function togglePartner(on: boolean) {
    setIsPartner(on);
    if (on && isNew) setStatus("partner");
    if (!on && status === "partner") setStatus("customer");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const get = (k: keyof CompanyFormValues) => {
      const v = form.get(k);
      return typeof v === "string" ? v.trim() : "";
    };
    const opt = (k: keyof CompanyFormValues) => get(k) || undefined;
    const address = { street: opt("street"), number: opt("number"), box: opt("box"), postal_code: opt("postalCode"), city: opt("city") };
    const commission = get("partnerCommissionPct");
    const person = isNew ? contact.read(form) : null;
    setPending(true);
    setError(null);
    const result = await saveCompany({
      ...(initial.id ? { id: initial.id } : {}),
      name: get("name"),
      vatNumber: opt("vatNumber"),
      address: Object.values(address).some(Boolean) ? { ...address, country: get("country") || "BE" } : undefined,
      website: opt("website"),
      industry: opt("industry"),
      size: opt("size"),
      status,
      ownerUserId: opt("ownerUserId"),
      notes: opt("notes"),
      isPartner,
      ...(isPartner && commission ? { partnerCommissionPct: Number(commission.replace(",", ".")) } : {}),
      ...(person ? { contact: person } : {}),
    }).catch(() => null);
    // The button stays disabled while the company page opens, so a second click cannot create it twice.
    if (result?.ok) return router.push(`/admin/companies/${result.data.companyId}` as never);
    const message = result?.error.message;
    if (message === "vat_taken") setError({ text: labels.vatTaken, field: "vatNumber" });
    else if (message === "vat_invalid") setError({ text: labels.vatInvalid, field: "vatNumber" });
    else if (!result || !(await contact.fail(result.error, form))) setError({ text: labels.error });
    setPending(false);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4" data-testid="company-form">
      <Surface className="grid gap-6">
        <fieldset data-section="" className="grid gap-4 sm:grid-cols-2">
          <legend>{labels.company}</legend>
          <FormField label={labels.name} required requiredMark=" *">
            <Input name="name" defaultValue={initial.name} maxLength={200} required pattern=".*\S.*" autoFocus={isNew} autoComplete="off" />
          </FormField>
          <FormField label={labels.vat} error={error?.field ? error.text : undefined}>
            <Input name="vatNumber" defaultValue={initial.vatNumber} maxLength={30} placeholder="BE 0123.456.789" autoComplete="off" />
          </FormField>
        </fieldset>
        <fieldset data-section="" className="grid gap-4 sm:grid-cols-6">
          <legend>{labels.address}</legend>
          <FormField label={labels.street} className="sm:col-span-4">
            <Input name="street" defaultValue={initial.street} maxLength={200} autoComplete="off" />
          </FormField>
          <FormField label={labels.number}>
            <Input name="number" defaultValue={initial.number} maxLength={20} autoComplete="off" />
          </FormField>
          <FormField label={labels.box}>
            <Input name="box" defaultValue={initial.box} maxLength={20} autoComplete="off" />
          </FormField>
          <FormField label={labels.postalCode} className="sm:col-span-2">
            <Input name="postalCode" defaultValue={initial.postalCode} maxLength={20} autoComplete="off" />
          </FormField>
          <FormField label={labels.city} className="sm:col-span-2">
            <Input name="city" defaultValue={initial.city} maxLength={100} autoComplete="off" />
          </FormField>
          <FormField label={labels.country} className="sm:col-span-2">
            <select name="country" defaultValue={initial.country} className="w-full">
              {options(countries)}
            </select>
          </FormField>
        </fieldset>
        {isNew ? (
          <fieldset data-section="">
            <legend>{labels.mainContact}</legend>
            {contact.fields}
          </fieldset>
        ) : null}
      </Surface>

      <Surface className="grid gap-4 px-5 py-4">
        <label className="flex items-center gap-2.5 font-medium">
          <Switch checked={isPartner} onCheckedChange={togglePartner} />
          {labels.isPartner}
        </label>
        {isPartner ? (
          <FormField label={labels.commission} className="max-w-40">
            <Input name="partnerCommissionPct" type="number" min={0} max={100} step="0.01" defaultValue={initial.partnerCommissionPct} />
          </FormField>
        ) : null}
      </Surface>

      <Surface flush>
        <details open={!isNew}>
          <summary className="cursor-pointer px-5 py-3.5 text-[0.8125rem] font-medium">{labels.more}</summary>
          <div className="grid gap-4 px-5 pt-1 pb-5 sm:grid-cols-2">
            <FormField label={labels.status}>
              <select name="status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-full">
                {options(statuses.filter((s) => isPartner || s.value !== "partner"))}
              </select>
            </FormField>
            <FormField label={labels.owner}>
              <select name="ownerUserId" defaultValue={initial.ownerUserId} className="w-full">
                <option value="">–</option>
                {options(owners)}
              </select>
            </FormField>
            <FormField label={labels.industry}>
              <Input name="industry" defaultValue={initial.industry} maxLength={100} autoComplete="off" />
            </FormField>
            <FormField label={labels.size}>
              <select name="size" defaultValue={initial.size} className="w-full">
                <option value="">–</option>
                {options(sizes)}
              </select>
            </FormField>
            <FormField label={labels.website} className="sm:col-span-2">
              <Input name="website" defaultValue={initial.website} maxLength={300} autoComplete="off" />
            </FormField>
            <FormField label={labels.notes} className="sm:col-span-2">
              <Textarea name="notes" defaultValue={initial.notes} maxLength={5000} rows={3} />
            </FormField>
          </div>
        </details>
      </Surface>

      {error && !error.field ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error.text}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? labels.saving : isNew ? labels.create : labels.save}
        </Button>
        <Button variant="ghost" asChild>
          <Link href={(initial.id ? `/admin/companies/${initial.id}` : "/admin/companies") as never}>{labels.cancel}</Link>
        </Button>
      </div>
    </form>
  );
}
