"use client";
/**
 * The form of a one-off session or event (`/admin/sessions/new`, booking spec 5.1, R5, R50): one
 * section per screen (`StepForm`) with a review before saving (owner review, November 2026), as a
 * draft or published at once (`createSession`). Warnings (room overlap) never block the save.
 * Texts come from the page. The weekly planning has its own form (`series-form.tsx`).
 */
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription, Button, Checkbox, FormField, Input, Label, LocalizedInput, StepForm, type LocalizedInputLabels, type LocalizedValue, type StepFormLabels } from "@beam/ui";
import { createSession } from "../actions/sessions";

const str = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v : "");

type Locale = "nl-BE" | "fr-BE" | "en";
const LOCALES: readonly Locale[] = ["nl-BE", "fr-BE", "en"];
type SessionKind = "day" | "night" | "event";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const EVENT_CATEGORIES = ["lecture", "concert", "member_event", "experience", "webinar", "special_activity", "partner_event"] as const;
type EventCategory = (typeof EVENT_CATEGORIES)[number];

export type SessionFormLabels = {
  kind: string;
  kinds: Record<SessionKind, string>;
  duration: string;
  seats: string;
  beds: string;
  creditKind: string;
  creditCost: string;
  product: string;
  none: string;
  memberOnly: string;
  location: string;
  save: string;
  saving: string;
  warningOverlap: string;
  errors: Record<string, string>;
  /** Section titles; each section is one step. */
  stepKind: string;
  stepContent: string;
  stepAccess: string;
  /** StepForm's own labels. */
  steps?: StepFormLabels;
  title: LocalizedInputLabels<Locale>;
  description: LocalizedInputLabels<Locale>;
  startsAt: string;
  eventCategory: string;
  eventCategories: Record<EventCategory, string>;
  company: string;
  createDraft: string;
  createPublish: string;
  /** "Translate the title into {locales} before publishing." with `{locales}` left in. */
  missingLocales: string;
  localeNames: Record<Locale, string>;
  /** Owner requirements 4 and 5: the event fields (end instead of duration, price, WebinarGeek). */
  endsAt: string;
  price: string;
  priceHint: string;
  webinarGeekUrl: string;
  webinarGeekUrlHint: string;
  webinarGeekId: string;
  webinarGeekIdHint: string;
  /** The date-and-places step. */
  stepPlanning: string;
};

/** A price typed in euro ("12,50", "12.5", "") as cents; empty is free. NaN for anything else. */
export function eurosToCents(text: string): number {
  const t = text.trim().replace(",", ".");
  if (t === "") return 0;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
}

export function SessionForm({
  products,
  companies,
  labels,
  initialCategory = "lecture",
}: {
  products: Array<{ id: string; label: string }>;
  companies: Array<{ id: string; label: string }>;
  labels: SessionFormLabels;
  initialCategory?: EventCategory;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<SessionKind>("event");
  const [category, setCategory] = useState<EventCategory>(initialCategory);
  const isEvent = kind === "event";
  const isWebinar = isEvent && category === "webinar";
  const [title, setTitle] = useState<LocalizedValue<Locale>>({});
  const [description, setDescription] = useState<LocalizedValue<Locale>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = LOCALES.filter((l) => !(title[l] ?? "").trim());

  async function submit(form: HTMLFormElement, publish: boolean) {
    const f = new FormData(form);
    const text = (k: string) => str(f.get(k)).trim();
    const capacity = text("capacity") === "" ? undefined : Number(text("capacity"));
    const desc = LOCALES.some((l) => (description[l] ?? "").trim()) ? description : undefined;
    const priceCents = eurosToCents(text("price"));
    if (isEvent && Number.isNaN(priceCents)) {
      setError(`${labels.errors.validation ?? "validation"} (${labels.price})`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await createSession({
        kind,
        ...(isEvent ? { eventCategory: category } : {}),
        ...(isEvent && category === "partner_event" && text("partnerCompanyId") ? { partnerCompanyId: text("partnerCompanyId") } : {}),
        title,
        ...(desc ? { description: desc } : {}),
        startsAt: text("startsAt"),
        ...(isEvent ? { endsAt: text("endsAt") } : { durationMinutes: Number(text("durationMinutes")) }),
        ...(kind === "night" ? { capacityBeds: capacity } : { capacitySeats: capacity }),
        ...(isEvent
          ? {
              creditKind: null,
              creditCost: 0,
              priceCents,
              ...(isWebinar && text("webinarGeekUrl") ? { webinarGeekUrl: text("webinarGeekUrl") } : {}),
              ...(isWebinar && text("webinarGeekBroadcastId") ? { webinarGeekBroadcastId: text("webinarGeekBroadcastId") } : {}),
            }
          : {
              creditKind: text("creditKind") === "" ? null : (text("creditKind") as "day" | "night"),
              creditCost: Number(text("creditCost") || 0),
              ...(text("productId") ? { productId: text("productId") } : {}),
            }),
        ...(kind === "event" && category === "member_event" ? {} : { isMemberOnly: f.get("isMemberOnly") === "on" }),
        ...(text("location") ? { location: text("location") } : {}),
        publish,
      });
      if (!res.ok) {
        const reason = res.error.code === "conflict" ? res.error.message : res.error.code;
        const fields = res.error.fields ? ` (${Object.keys(res.error.fields).join(", ")})` : "";
        setError((labels.errors[reason] ?? labels.errors.validation ?? reason) + fields);
        return;
      }
      // Events open on their page, where staff add the artwork and the materials.
      router.push((isEvent ? `/admin/sessions/${res.data.sessionId}` : `/admin/sessions/day/${text("startsAt").slice(0, 10)}`) as Route);
    } finally {
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    void submit(event.currentTarget, submitter?.value === "publish");
  }

  const pair = "grid gap-4 sm:grid-cols-2";
  return (
    <StepForm
      onSubmit={onSubmit}
      className="max-w-2xl"
      noValidate
      labels={labels.steps}
      footer={
        <>
          {missing.length ? <p className="w-full text-xs text-muted-foreground">{labels.missingLocales.replace("{locales}", missing.map((l) => labels.localeNames[l]).join(", "))}</p> : null}
          <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending}>
            {pending ? labels.saving : labels.createDraft}
          </Button>
          <Button type="submit" name="intent" value="publish" disabled={pending || missing.length > 0}>
            {labels.createPublish}
          </Button>
        </>
      }
    >
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <fieldset data-step className={pair}>
        <legend>{labels.stepKind}</legend>
        <FormField label={labels.kind}>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as SessionKind)} className={selectClass}>
            {(["day", "night", "event"] as const).map((k) => (
              <option key={k} value={k}>
                {labels.kinds[k]}
              </option>
            ))}
          </select>
        </FormField>
        {kind === "event" ? (
          <FormField label={labels.eventCategory} required>
            <select name="eventCategory" value={category} onChange={(e) => setCategory(e.target.value as EventCategory)} className={selectClass}>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {labels.eventCategories[c]}
                </option>
              ))}
            </select>
          </FormField>
        ) : null}
        {kind === "event" && category === "partner_event" ? (
          <FormField label={labels.company} required>
            <select name="partnerCompanyId" className={selectClass} required>
              <option value="">{labels.none}</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </FormField>
        ) : null}
      </fieldset>
      <fieldset data-step className="grid gap-4">
        <legend>{labels.stepContent}</legend>
        <LocalizedInput name="title" value={title} onChange={setTitle} locales={LOCALES} labels={labels.title} />
        <LocalizedInput name="description" value={description} onChange={setDescription} locales={LOCALES} labels={labels.description} multiline />
      </fieldset>
      <fieldset data-step className={pair}>
        <legend>{labels.stepPlanning}</legend>
        <FormField label={labels.startsAt} required>
          <Input name="startsAt" type="datetime-local" required />
        </FormField>
        {isEvent ? (
          <FormField label={labels.endsAt} required>
            <Input name="endsAt" type="datetime-local" required />
          </FormField>
        ) : (
          <FormField label={labels.duration} required>
            <Input name="durationMinutes" type="number" min={15} max={2880} defaultValue={120} required />
          </FormField>
        )}
        <FormField label={kind === "night" ? labels.beds : labels.seats} required>
          <Input key={`cap-${kind}-${isWebinar}`} name="capacity" type="number" min={0} defaultValue={kind === "night" ? 6 : isWebinar ? 100 : 12} required />
        </FormField>
        <FormField label={labels.location}>
          <Input name="location" maxLength={200} />
        </FormField>
      </fieldset>
      <fieldset data-step className={pair}>
        <legend>{labels.stepAccess}</legend>
        {isEvent ? (
          <FormField label={labels.price} hint={labels.priceHint}>
            <Input name="price" inputMode="decimal" placeholder="0" />
          </FormField>
        ) : (
          <>
            <FormField label={labels.creditKind}>
              <select key={`ck-${kind}`} name="creditKind" defaultValue={kind} className={selectClass}>
                <option value="">{labels.none}</option>
                <option value="day">{labels.kinds.day}</option>
                <option value="night">{labels.kinds.night}</option>
              </select>
            </FormField>
            <FormField label={labels.creditCost}>
              <Input key={`cost-${kind}`} name="creditCost" type="number" min={0} max={10} defaultValue={1} />
            </FormField>
            <FormField label={labels.product}>
              <select name="productId" defaultValue="" className={selectClass}>
                <option value="">{labels.none}</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </FormField>
          </>
        )}
        <Label className="flex h-9 items-center gap-2 self-end">
          <Checkbox key={`member-${category}`} name="isMemberOnly" defaultChecked={kind === "event" && category === "member_event"} disabled={kind === "event" && category === "member_event"} />
          {labels.memberOnly}
        </Label>
        {isWebinar ? (
          <>
            <FormField label={labels.webinarGeekUrl} hint={labels.webinarGeekUrlHint}>
              <Input name="webinarGeekUrl" type="url" inputMode="url" placeholder="https://" maxLength={2000} />
            </FormField>
            <FormField label={labels.webinarGeekId} hint={labels.webinarGeekIdHint}>
              <Input name="webinarGeekBroadcastId" inputMode="numeric" maxLength={20} />
            </FormField>
          </>
        ) : null}
      </fieldset>
    </StepForm>
  );
}
