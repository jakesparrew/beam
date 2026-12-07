"use client";
/**
 * Who a company's contact is, shared by the new-company form and "Add contact" on the company
 * page: a new person (name, email, phone) or a client BEAM already knows, found with a search.
 * The hook keeps the choice, reads it as the `personId` / `newPerson` of `linkContact` and
 * `saveCompany`, and shows their contact errors on the field; an email that belongs to a client
 * offers that client ("Use Ann Peeters"). Without `persons.write` only the search is offered.
 */
import { useState, type ReactNode } from "react";
import type { Locale } from "@beam/core/i18n";
import { Combobox, FormField, Input, type ComboboxOption } from "@beam/ui";
import { findContactCandidates } from "../companies/actions";

export type ContactPersonLabels = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  client: string;
  pick: string;
  search: string;
  noMatch: string;
  toExisting: string;
  toNew: string;
  emailTaken: string;
  /** With `{name}` left in. */
  useClient: string;
  exists: string;
  needIdentity: string;
  invalidEmail: string;
};

type ContactInput = { personId: string } | { newPerson: { firstName?: string; lastName?: string; email?: string; phone?: string; locale: Locale; acquisition: { source: "manual" } } };
type ContactError = { field: "client" | "email"; text: string; offer?: ComboboxOption };

async function searchClients(q: string): Promise<ComboboxOption[]> {
  const r = await findContactCandidates({ q });
  return r.ok ? r.data.map((c) => ({ value: c.id, label: c.name, hint: c.customerNumber })) : [];
}

export function useContactPerson({ locale, canCreate, labels }: { locale: Locale; canCreate: boolean; labels: ContactPersonLabels }): {
  fields: ReactNode;
  read: (form: FormData) => ContactInput | null;
  fail: (error: { message: string; fields?: Record<string, string> }, form: FormData) => Promise<boolean>;
} {
  const [existing, setExisting] = useState(!canCreate);
  const [client, setClient] = useState<ComboboxOption | null>(null);
  const [error, setError] = useState<ContactError | null>(null);

  const text = (form: FormData, key: string) => {
    const v = form.get(key);
    return typeof v === "string" && v.trim() ? v.trim() : undefined;
  };

  /** The chosen or typed person; null while nothing is filled in. */
  function read(form: FormData): ContactInput | null {
    setError(null);
    if (existing) return client ? { personId: client.value } : null;
    const p = { firstName: text(form, "firstName"), lastName: text(form, "lastName"), email: text(form, "email"), phone: text(form, "phone") };
    return Object.values(p).some(Boolean) ? { newPerson: { ...p, locale, acquisition: { source: "manual" } } } : null;
  }

  /** Shows an action's error when it is about the contact; false when it is about something else. */
  async function fail(e: { message: string; fields?: Record<string, string> }, form: FormData): Promise<boolean> {
    if (e.message === "email_taken") {
      const offer = (await searchClients(text(form, "email") ?? "")).find((c) => c.value === e.fields?.personId);
      setError({ field: "email", text: labels.emailTaken, ...(offer ? { offer } : {}) });
    } else if (e.message === "invalid_email") setError({ field: "email", text: labels.invalidEmail });
    else if (e.message === "need_identity") setError(existing ? { field: "client", text: labels.pick } : { field: "email", text: labels.needIdentity });
    else if (e.message === "contact_exists") setError({ field: existing ? "client" : "email", text: labels.exists });
    else return false;
    return true;
  }

  function show(next: boolean, pick: ComboboxOption | null = null) {
    setExisting(next);
    setClient(pick);
    setError(null);
  }

  const errorOf = (field: ContactError["field"]) => (error?.field === field ? error.text : undefined);
  const link = "w-fit text-left text-[0.75rem] font-semibold text-[var(--status-gold)] hover:underline";
  const fields = (
    <div className="grid gap-3" data-testid="contact-person">
      {existing ? (
        <FormField label={labels.client} error={errorOf("client")}>
          <Combobox
            options={client ? [client] : []}
            value={client?.value ?? ""}
            onChange={(_value, option) => {
              setClient(option);
              setError(null);
            }}
            onSearch={searchClients}
            labels={{ placeholder: labels.pick, search: labels.search, noMatch: labels.noMatch }}
          />
        </FormField>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={labels.firstName}>
            <Input name="firstName" maxLength={100} autoComplete="off" />
          </FormField>
          <FormField label={labels.lastName}>
            <Input name="lastName" maxLength={100} autoComplete="off" />
          </FormField>
          <FormField label={labels.email} error={errorOf("email")}>
            <Input name="email" type="email" maxLength={254} autoComplete="off" />
          </FormField>
          <FormField label={labels.phone}>
            <Input name="phone" type="tel" maxLength={40} autoComplete="off" />
          </FormField>
        </div>
      )}
      {error?.offer ? (
        <button type="button" className={link} onClick={() => show(true, error.offer)}>
          {labels.useClient.replace("{name}", error.offer.label)}
        </button>
      ) : canCreate ? (
        <button type="button" className={link} onClick={() => show(!existing)}>
          {existing ? labels.toNew : labels.toExisting}
        </button>
      ) : null}
    </div>
  );
  return { fields, read, fail };
}
