/**
 * The booking form of `/[locale]/account/book/[sessionId]` (booking spec 5.2, R16-R18, R28,
 * R54-R56, R62, R62b): payment choice (package credits with "4 sessions remaining", a single
 * session at its quoted price with a promotion code, or free), guests, the cancellation policy
 * and no-withdrawal notice, the terms checkbox when the person has not accepted the current
 * terms, the health declaration notice and the night emergency contact. A plain `<form>` posting
 * the page's server action, so it works without client JavaScript; `clientKey` makes a double
 * submit land on the same order (edge case 2). The error from a `conflict` is announced with
 * `role="alert"` and linked to its field. Every text comes from the page. booking-P7 (R22): on a
 * Lead Magnet in the lead window a lead sees `leadSeatNotice` ("You book one of the places
 * reserved for leads"); a customer without a general seat never gets this form: the page shows
 * "Opens for you on ..." and the customer queue button instead. booking-P8 (R51, R55): the ticket
 * type picker of an event with ticket types (`ticketTypeId`; a type not on sale, sold out or for
 * members only is shown disabled with its reason) and the "{n} guest uses left this month" line
 * above the guest rows.
 */
import Link from "next/link";
import type { Route } from "next";
import { Input, Label } from "@beam/ui";
import { GuestFields, type GuestFieldsLabels } from "./guest-fields";
import { PolicyNote } from "./policy-note";

export type PayOption = { value: "credit" | "order" | "free"; label: string; hint: string | null };

/** R51: one ticket type of the event (label with price, a hint such as "3 left", disabled when not bookable). */
export type TicketTypeOption = { id: string; label: string; hint: string | null; disabled: boolean };

export type BookFormLabels = {
  payment: string;
  promoCode: string;
  acceptTerms: string;
  readTerms: string;
  healthLink: string;
  emergencyTitle: string;
  emergencyName: string;
  emergencyPhone: string;
  emergencyRelation: string;
  submit: string;
  noPayOption: string;
  guests: GuestFieldsLabels;
  /** R51: legend of the ticket type picker. */
  ticketType?: string;
};

export type BookFormProps = {
  action: (formData: FormData) => Promise<void>;
  clientKey: string;
  payOptions: PayOption[];
  showPromo: boolean;
  /** `usesLeft`: the translated "{n} guest uses left this month" (R55), when known. */
  guests: { max: number; isNight: boolean; payOptions: ReadonlyArray<"guest" | "order">; usesLeft?: string | null } | null;
  /** R51: the event's ticket types; every booking of such an event carries one. */
  ticketTypes?: TicketTypeOption[] | null;
  terms: { required: boolean; href: string | null };
  health: { message: string; href: string | null } | null;
  emergency: boolean;
  policy: { text: string; notice: string };
  /** The translated error and, when known, the field it belongs to. */
  error: { message: string; field: "terms" | "emergency" | "payment" | "ticket" | null } | null;
  /** R22: shown when the booking will use a lead-reserved seat. */
  leadSeatNotice?: string | null;
  labels: BookFormLabels;
};

const LEGEND = "font-display mb-1 text-xl";
/** A choice as a card: the checked one gets the navy ring. */
const OPTION =
  "flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border-2 border-border bg-card p-4 transition hover:border-[#212842]/40 has-[input:checked]:border-[#212842] has-[input:checked]:bg-[#fffaef]";

export function BookForm(p: BookFormProps) {
  const errId = "book-form-error";
  const errFor = (f: NonNullable<BookFormProps["error"]>["field"]) => (p.error && p.error.field === f ? errId : undefined);
  if (p.payOptions.length === 0) {
    return (
      <p className="rounded-md border p-3" data-testid="no-pay-option">
        {p.labels.noPayOption}
      </p>
    );
  }
  return (
    <form action={p.action} className="grid gap-8" data-testid="book-form" noValidate={false}>
      <input type="hidden" name="clientKey" value={p.clientKey} />
      {p.error ? (
        <p id={errId} role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm" data-testid="book-error">
          {p.error.message}
        </p>
      ) : null}

      {p.leadSeatNotice ? (
        <p className="rounded-2xl bg-[#f4ead3] p-4 text-sm" data-testid="lead-seat-notice">
          {p.leadSeatNotice}
        </p>
      ) : null}

      {p.ticketTypes && p.ticketTypes.length > 0 ? (
        <fieldset className="grid gap-3" aria-describedby={errFor("ticket")} data-testid="ticket-types">
          <legend className={LEGEND}>{p.labels.ticketType}</legend>
          {p.ticketTypes.map((t, i, all) => (
            <label key={t.id} className={`${OPTION}${t.disabled ? " opacity-60" : ""}`}>
              <input
                type="radio"
                name="ticketTypeId"
                value={t.id}
                required
                disabled={t.disabled}
                defaultChecked={!t.disabled && all.findIndex((x) => !x.disabled) === i}
                className="mt-1 size-5"
                data-testid={`ticket-${t.id}`}
              />
              <span className="flex flex-col">
                <span>{t.label}</span>
                {t.hint ? <span className="text-sm text-muted-foreground">{t.hint}</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}

      <fieldset className="grid gap-3" aria-describedby={errFor("payment")}>
        <legend className={LEGEND}>{p.labels.payment}</legend>
        {p.payOptions.map((o, i) => (
          <label key={o.value} className={OPTION}>
            <input type="radio" name="payWith" value={o.value} defaultChecked={i === 0} className="mt-1 size-5 accent-[#212842]" data-testid={`pay-${o.value}`} />
            <span className="flex flex-col">
              <span className="font-medium">{o.label}</span>
              {o.hint ? <span className="text-sm text-muted-foreground">{o.hint}</span> : null}
            </span>
          </label>
        ))}
        {p.showPromo ? (
          <div className="grid gap-1.5 pt-2">
            <Label htmlFor="promoCode" className="text-muted-foreground">{p.labels.promoCode}</Label>
            <Input id="promoCode" name="promoCode" autoComplete="off" maxLength={64} className="max-w-xs" />
          </div>
        ) : null}
      </fieldset>

      {p.guests ? <GuestFields labels={p.labels.guests} max={p.guests.max} isNight={p.guests.isNight} payOptions={p.guests.payOptions} usesLeft={p.guests.usesLeft ?? null} /> : null}

      {p.emergency ? (
        <fieldset className="grid gap-3 sm:grid-cols-2" aria-describedby={errFor("emergency")} data-testid="emergency-fields">
          <legend className={`${LEGEND} sm:col-span-2`}>{p.labels.emergencyTitle}</legend>
          <div className="grid gap-1">
            <Label htmlFor="ec-name">{p.labels.emergencyName}</Label>
            <Input id="ec-name" name="emergency.name" required autoComplete="off" maxLength={200} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="ec-phone">{p.labels.emergencyPhone}</Label>
            <Input id="ec-phone" name="emergency.phone" type="tel" required autoComplete="off" maxLength={40} />
          </div>
          <div className="grid gap-1 sm:col-span-2">
            <Label htmlFor="ec-relation">{p.labels.emergencyRelation}</Label>
            <Input id="ec-relation" name="emergency.relation" autoComplete="off" maxLength={100} />
          </div>
        </fieldset>
      ) : null}

      {p.health ? (
        <p className="flex gap-3 rounded-2xl bg-[#fdf3dc] p-4 text-sm" data-testid="health-notice">
          <span aria-hidden="true">♡</span>
          <span>
          {p.health.message}{" "}
          {p.health.href ? (
            <Link href={p.health.href as Route} className="underline">
              {p.labels.healthLink}
            </Link>
          ) : null}
          </span>
        </p>
      ) : null}

      <PolicyNote policy={p.policy.text} notice={p.policy.notice} />

      {p.terms.required ? (
        <div className="space-y-1">
          <label className="flex min-h-11 items-center gap-3 font-medium">
            <input type="checkbox" name="acceptTerms" required className="size-5 accent-[#212842]" aria-describedby={errFor("terms")} data-testid="accept-terms" />
            <span>{p.labels.acceptTerms}</span>
          </label>
          {p.terms.href ? (
            <a href={p.terms.href} target="_blank" rel="noreferrer" className="ml-8 text-sm text-muted-foreground underline underline-offset-4">
              {p.labels.readTerms}
            </a>
          ) : null}
        </div>
      ) : null}

      <button
        type="submit"
        data-testid="book-submit"
        className="site-gold inline-flex h-14 w-full items-center justify-center gap-3 rounded-full px-8 text-base font-semibold text-[#212842] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {p.labels.submit}
        <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-[#212842] text-[#fffaef]">
          →
        </span>
      </button>
    </form>
  );
}
