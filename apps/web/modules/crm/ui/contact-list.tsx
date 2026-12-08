"use client";
/**
 * The contacts card of a company (crm spec 5.1): who to call or email there, the main contact
 * first, each name opening that client. With `crm.b2b`: "Add contact" (`./contact-person`) and
 * "Edit" per row (job title, role in decisions, main contact, "No longer works here"). People who
 * left stay listed, folded under "Former contacts".
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import type { Locale } from "@beam/core/i18n";
import { Alert, AlertDescription, Button, Checkbox, FormField, Input } from "@beam/ui";
import { endContact, linkContact, updateContact } from "../companies/actions";
import { useContactPerson, type ContactPersonLabels } from "./contact-person";
import { PersonAvatar, quietButton, StatusPill, Surface } from "./kit";

export type ContactView = {
  id: string;
  personId: string;
  name: string;
  email: string | null;
  phone: string | null;
  position: string | null;
  decisionRole: string | null;
  isPrimary: boolean;
  /** Formatted end date, or null for a current contact. */
  endedLabel: string | null;
};

export type ContactListLabels = {
  title: string;
  empty: string;
  former: string;
  position: string;
  decisionRole: string;
  mainContact: string;
  add: string;
  edit: string;
  left: string;
  save: string;
  saving: string;
  cancel: string;
  error: string;
  decisionRoles: Record<string, string>;
  person: ContactPersonLabels;
};

const textOf = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  ) : null;
}

function MainContactTick({ defaultChecked, label }: { defaultChecked: boolean; label: string }) {
  return (
    <label className="flex w-fit items-center gap-2 text-[0.8125rem]">
      <Checkbox name="isPrimary" defaultChecked={defaultChecked} />
      {label}
    </label>
  );
}

function AddContact({ companyId, first, locale, canCreatePerson, labels, onDone }: { companyId: string; first: boolean; locale: Locale; canCreatePerson: boolean; labels: ContactListLabels; onDone: () => void }) {
  const router = useRouter();
  const person = useContactPerson({ locale, canCreate: canCreatePerson, labels: labels.person });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const who = person.read(form);
    setError(null);
    if (!who) return void person.fail({ message: "need_identity" }, form);
    setPending(true);
    const result = await linkContact({ companyId, ...who, position: textOf(form, "position") ?? undefined, isPrimary: form.has("isPrimary") }).catch(() => null);
    if (result?.ok) {
      onDone();
      return router.refresh();
    }
    if (!result || !(await person.fail(result.error, form))) setError(labels.error);
    setPending(false);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4 border-b border-border bg-muted/40 px-5 py-4" data-testid="add-contact">
      {person.fields}
      <FormField label={labels.position} className="sm:max-w-[calc(50%-0.5rem)]">
        <Input name="position" maxLength={200} autoComplete="off" />
      </FormField>
      <MainContactTick defaultChecked={first} label={labels.mainContact} />
      <ErrorLine text={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? labels.saving : labels.add}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          {labels.cancel}
        </Button>
      </div>
    </form>
  );
}

function EditContact({ contact, today, labels, onDone }: { contact: ContactView; today: string; labels: ContactListLabels; onDone: () => void }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(change: () => Promise<{ ok: boolean }>) {
    setPending(true);
    setError(null);
    const result = await change().catch(() => null);
    if (result?.ok) {
      onDone();
      return router.refresh();
    }
    setError(labels.error);
    setPending(false);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const decisionRole = textOf(form, "decisionRole") as "decision_maker" | "influencer" | "user" | "gatekeeper" | null;
    void run(() => updateContact({ contactId: contact.id, position: textOf(form, "position"), decisionRole, isPrimary: form.has("isPrimary") }));
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 grid gap-4" data-testid="edit-contact">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={labels.position}>
          <Input name="position" defaultValue={contact.position ?? ""} maxLength={200} autoComplete="off" />
        </FormField>
        <FormField label={labels.decisionRole}>
          <select name="decisionRole" defaultValue={contact.decisionRole ?? ""} className="w-full">
            <option value="">–</option>
            {Object.entries(labels.decisionRoles).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </FormField>
      </div>
      <MainContactTick defaultChecked={contact.isPrimary} label={labels.mainContact} />
      <ErrorLine text={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? labels.saving : labels.save}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          {labels.cancel}
        </Button>
        <button type="button" disabled={pending} onClick={() => void run(() => endContact({ contactId: contact.id, endedOn: today }))} className="ml-auto text-[0.75rem] font-semibold text-[var(--status-bad)] hover:underline disabled:opacity-50">
          {labels.left}
        </button>
      </div>
    </form>
  );
}

function ContactRow({ contact: c, labels, action, children }: { contact: ContactView; labels: ContactListLabels; action?: ReactNode; children?: ReactNode }) {
  const role = [c.position, c.decisionRole ? (labels.decisionRoles[c.decisionRole] ?? c.decisionRole) : null].filter(Boolean).join(" · ");
  return (
    <li className="px-5 py-3" data-testid="contact-row">
      <div className="flex items-center gap-3">
        <PersonAvatar id={c.personId} name={c.name} />
        <div className="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 text-[0.8125rem] leading-snug sm:grid-cols-2 sm:items-center">
          <div className="min-w-0">
            <span className="flex flex-wrap items-center gap-1.5">
              <Link href={`/admin/persons/${c.personId}` as never} className="font-medium hover:underline">
                {c.name}
              </Link>
              {c.isPrimary && !c.endedLabel ? <StatusPill tone="ok">{labels.mainContact}</StatusPill> : null}
            </span>
            {role || c.endedLabel ? <span className="block text-[0.75rem] text-muted-foreground">{[role, c.endedLabel].filter(Boolean).join(" · ")}</span> : null}
          </div>
          {c.endedLabel ? null : (
            <div className="grid min-w-0 text-[0.75rem]">
              {c.email ? (
                <a href={`mailto:${c.email}`} className="truncate hover:underline">
                  {c.email}
                </a>
              ) : null}
              {c.phone ? (
                <a href={`tel:${c.phone}`} className="w-fit tabular-nums hover:underline">
                  {c.phone}
                </a>
              ) : null}
            </div>
          )}
        </div>
        {action}
      </div>
      {children}
    </li>
  );
}

export function ContactList({
  companyId,
  contacts,
  canEdit,
  canCreatePerson,
  locale,
  today,
  labels,
}: {
  companyId: string;
  contacts: ContactView[];
  canEdit: boolean;
  /** `persons.write`: "Add contact" may create a new person. */
  canCreatePerson: boolean;
  locale: Locale;
  /** `YYYY-MM-DD` in Brussels: the end date of "No longer works here". */
  today: string;
  labels: ContactListLabels;
}) {
  /** `add`, or the id of the contact being edited: one form at a time. */
  const [open, setOpen] = useState<string | null>(null);
  const current = contacts.filter((c) => !c.endedLabel);
  const former = contacts.filter((c) => c.endedLabel);
  const close = () => setOpen(null);

  return (
    <Surface flush aria-label={labels.title} data-testid="contact-list">
      <header className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-5 py-2">
        <h2 className="text-[0.875rem] font-semibold">{labels.title}</h2>
        {canEdit && open !== "add" ? (
          <Button type="button" size="sm" onClick={() => setOpen("add")}>
            + {labels.add}
          </Button>
        ) : null}
      </header>
      {open === "add" ? <AddContact companyId={companyId} first={current.length === 0} locale={locale} canCreatePerson={canCreatePerson} labels={labels} onDone={close} /> : null}
      {current.length ? (
        <ul className="divide-y divide-border">
          {current.map((c) => (
            <ContactRow
              key={c.id}
              contact={c}
              labels={labels}
              action={
                canEdit && open !== c.id ? (
                  <button type="button" className={quietButton} aria-label={`${labels.edit}: ${c.name}`} onClick={() => setOpen(c.id)}>
                    {labels.edit}
                  </button>
                ) : null
              }
            >
              {open === c.id ? <EditContact contact={c} today={today} labels={labels} onDone={close} /> : null}
            </ContactRow>
          ))}
        </ul>
      ) : open !== "add" ? (
        <p className="px-5 py-4 text-[0.8125rem] text-muted-foreground">{labels.empty}</p>
      ) : null}
      {former.length ? (
        <details className="border-t border-border">
          <summary className="cursor-pointer px-5 py-2.5 text-[0.75rem] font-medium text-muted-foreground">
            {labels.former} ({former.length})
          </summary>
          <ul className="divide-y divide-border border-t border-border">
            {former.map((c) => (
              <ContactRow key={c.id} contact={c} labels={labels} />
            ))}
          </ul>
        </details>
      ) : null}
    </Surface>
  );
}
