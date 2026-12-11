"use client";
/**
 * The form of a one-off session or event (`/admin/sessions/new`, booking spec 5.1, R5, R50): one
 * section per screen (`StepForm`) with a review before saving (owner review, November 2026), as a
 * draft or published at once (`createSession`). Warnings (room overlap) never block the save.
 * Texts come from the page. The weekly planning has its own form (`series-form.tsx`).
 *
 * Owner review, December 2026: choices are chips, each step says what it is for, the date opens a
 * calendar, a ticket is "Free" or "Paid" (the price only when paid), rooms used before are one
 * click, a picture can be added here, and a preview shows the event card as the website will.
 * Publishing needs the title in one language: the others get that text until someone translates.
 */
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  DateTimeField,
  FormField,
  Input,
  Label,
  LocalizedInput,
  NavIcon,
  StepForm,
  cn,
  type LocalizedInputLabels,
  type LocalizedValue,
  type StepFormLabels,
} from "@beam/ui";
import { addEventCategory } from "../actions/event-categories";
import { createSession } from "../actions/sessions";
import { uploadSessionImage } from "../actions/event-media";
import { WebinarGeekFields, type BroadcastChoice } from "./webinargeek-fields";

const str = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v : "");

type Locale = "nl-BE" | "fr-BE" | "en";
const LOCALES: readonly Locale[] = ["nl-BE", "fr-BE", "en"];
type SessionKind = "day" | "night" | "event";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const EVENT_CATEGORIES = ["lecture", "concert", "member_event", "experience", "webinar", "special_activity", "partner_event"] as const;
type EventCategory = (typeof EVENT_CATEGORIES)[number];
const KIND_ICON: Record<SessionKind, string> = { day: "sun", night: "moon", event: "sparkles" };
const CATEGORY_ICON: Record<EventCategory, string> = {
  lecture: "book-open",
  concert: "megaphone",
  member_event: "badge-check",
  experience: "sparkles",
  webinar: "video",
  special_activity: "zap",
  partner_event: "briefcase",
};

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
  /** "{locales} show the text above until you translate it." with `{locales}` left in. */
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
  webinarGeekPick: string;
  webinarGeekPickHint: string;
  /** The date-and-places step. */
  stepPlanning: string;
  /** One line under each step title: what the step is for. */
  hints: { kind: string; content: string; planning: string; access: string };
  optional: string;
  ticket: string;
  free: string;
  paid: string;
  image: string;
  imageHint: string;
  imagePick: string;
  imageChange: string;
  preview: string;
  previewTitle: string;
  previewText: string;
  /** "{n} places" with `{n}` left in. */
  seatsCount: string;
  online: string;
  register: string;
  pickDate: string;
  calendar: { previousMonth: string; nextMonth: string; today: string; time: string };
  /** Categories staff add by typing (owner review, December 2026). */
  addCategory: string;
  addCategoryPlaceholder: string;
  add: string;
  cancel: string;
  manageCategories: string;
};

/** A price typed in euro ("12,50", "12.5", "") as cents; empty is free. NaN for anything else. */
export function eurosToCents(text: string): number {
  const t = text.trim().replace(",", ".");
  if (t === "") return 0;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : Number.NaN;
}

/** Every language filled: an empty one takes the Dutch text (or the first one written). */
export function completeLocales(v: LocalizedValue<Locale>): Record<Locale, string> {
  const base = v["nl-BE"]?.trim() || LOCALES.map((l) => v[l]?.trim()).find(Boolean) || "";
  return Object.fromEntries(LOCALES.map((l) => [l, v[l]?.trim() || base])) as Record<Locale, string>;
}

/** `YYYY-MM-DDTHH:mm` plus some minutes, on the wall clock (no time zone involved). */
const plusMinutes = (local: string, minutes: number) => new Date(Date.parse(`${local}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);

const chip =
  "inline-flex min-h-9 items-center gap-2 rounded-full border border-input bg-background px-3.5 py-1.5 text-[0.8125rem] font-medium transition-colors hover:border-foreground/30";
const chipOn = "border-primary bg-primary text-primary-foreground hover:border-primary";

/** One choice out of a few, as chips (radio buttons underneath, so the review and keyboard work). */
function ChipGroup<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  after,
}: {
  legend: string;
  name: string;
  value: T;
  options: Array<{ value: T; label: string; icon?: string }>;
  onChange: (v: T) => void;
  /** Shown after the chips, on the same row (an "add" chip, say). */
  after?: ReactNode;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className="cursor-pointer">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="peer sr-only" />
            <span className={cn(chip, "peer-focus-visible:ring-2 peer-focus-visible:ring-ring", value === o.value && chipOn)}>
              {o.icon ? <NavIcon icon={o.icon} className="size-4" /> : null}
              {o.label}
            </span>
          </label>
        ))}
        {after}
      </div>
    </fieldset>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="-mt-2 text-[0.8125rem] text-muted-foreground [grid-column:1/-1]">{children}</p>;

export function SessionForm({
  products,
  companies,
  rooms = [],
  labels,
  broadcasts = [],
  initialCategory = "lecture",
  locale,
  customCategories = [],
}: {
  products: Array<{ id: string; label: string }>;
  companies: Array<{ id: string; label: string }>;
  /** Rooms used before, most used first. */
  rooms?: string[];
  labels: SessionFormLabels;
  /** The broadcasts planned in WebinarGeek (empty when it is not connected). */
  broadcasts?: BroadcastChoice[];
  initialCategory?: EventCategory;
  /** The admin's language, for dates and prices. */
  locale: string;
  /** Categories staff added before (setting `event_categories`), named in the admin's language. */
  customCategories?: Array<{ key: string; label: string }>;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<SessionKind>("event");
  const [category, setCategory] = useState<EventCategory>(initialCategory);
  const [extra, setExtra] = useState(customCategories);
  const [customKey, setCustomKey] = useState<string | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const isEvent = kind === "event";
  const isWebinar = isEvent && category === "webinar";
  const [title, setTitle] = useState<LocalizedValue<Locale>>({});
  const [description, setDescription] = useState<LocalizedValue<Locale>>({});
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [duration, setDuration] = useState("120");
  const [seats, setSeats] = useState<string | null>(null);
  const [location, setLocation] = useState("");
  const [free, setFree] = useState(true);
  const [price, setPrice] = useState("");
  const [image, setImage] = useState<{ file: File; url: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const written = LOCALES.some((l) => (title[l] ?? "").trim());
  const missing = LOCALES.filter((l) => !(title[l] ?? "").trim());
  const seatCount = seats ?? String(kind === "night" ? 6 : isWebinar ? 100 : 20);

  async function addCategory() {
    const name = (newName ?? "").trim();
    if (!name) return;
    const res = await addEventCategory({ name });
    if (!res.ok) {
      setError(labels.errors[res.error.code] ?? labels.errors.validation ?? res.error.code);
      return;
    }
    const label = res.data.label[locale as keyof typeof res.data.label] || name;
    setExtra((list) => (list.some((c) => c.key === res.data.key) ? list : [...list, { key: res.data.key, label }]));
    setCustomKey(res.data.key);
    setCategory("special_activity");
    setNewName(null);
  }

  function pickStart(v: string) {
    setStartsAt(v);
    // The end follows a new start (two hours later) unless staff already set a later one.
    if (v && (!endsAt || endsAt <= v)) setEndsAt(plusMinutes(v, 120));
  }

  async function submit(form: HTMLFormElement, publish: boolean) {
    const f = new FormData(form);
    const text = (k: string) => str(f.get(k)).trim();
    const desc = LOCALES.some((l) => (description[l] ?? "").trim()) ? description : undefined;
    const priceCents = isEvent && !free ? eurosToCents(price) : 0;
    if (isEvent && !free && !(priceCents > 0)) {
      setError(`${labels.errors.validation ?? "validation"} (${labels.price})`);
      return;
    }
    const capacity = Number(seatCount);
    setPending(true);
    setError(null);
    try {
      const res = await createSession({
        kind,
        ...(isEvent ? { eventCategory: category } : {}),
        ...(isEvent && customKey ? { categoryKey: customKey } : {}),
        ...(isEvent && category === "partner_event" && text("partnerCompanyId") ? { partnerCompanyId: text("partnerCompanyId") } : {}),
        title: publish ? completeLocales(title) : title,
        ...(desc ? { description: publish ? completeLocales(desc) : desc } : {}),
        startsAt,
        ...(isEvent ? { endsAt } : { durationMinutes: Number(duration) }),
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
        ...(location.trim() ? { location: location.trim() } : {}),
        publish,
      });
      if (!res.ok) {
        const reason = res.error.code === "conflict" ? res.error.message : res.error.code;
        const fields = res.error.fields ? ` (${Object.keys(res.error.fields).join(", ")})` : "";
        setError((labels.errors[reason] ?? labels.errors.validation ?? reason) + fields);
        return;
      }
      if (isEvent && image) {
        // The picture goes up once the event exists; a failure leaves the upload on the event page.
        const fd = new FormData();
        fd.set("sessionId", res.data.sessionId);
        fd.set("file", image.file);
        await uploadSessionImage(fd).catch(() => null);
      }
      // Events open on their page, where staff add the materials.
      router.push((isEvent ? `/admin/sessions/${res.data.sessionId}` : `/admin/sessions/day/${startsAt.slice(0, 10)}`) as Route);
    } finally {
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    void submit(event.currentTarget, submitter?.value === "publish");
  }

  const dateLabels = { ...labels.calendar };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date());
  const pair = "grid gap-5 sm:grid-cols-2";
  const form = (
    <StepForm
      onSubmit={onSubmit}
      className="w-full max-w-2xl"
      noValidate
      labels={labels.steps}
      footer={
        <>
          {written && missing.length ? <p className="w-full text-xs text-muted-foreground">{labels.missingLocales.replace("{locales}", missing.map((l) => labels.localeNames[l]).join(", "))}</p> : null}
          <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending}>
            {pending ? labels.saving : labels.createDraft}
          </Button>
          <Button type="submit" name="intent" value="publish" disabled={pending || !written}>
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
      <fieldset data-step className="grid gap-6">
        <legend>{labels.stepKind}</legend>
        <Hint>{labels.hints.kind}</Hint>
        <ChipGroup
          legend={labels.kind}
          name="kind"
          value={kind}
          onChange={(k) => {
            setKind(k);
            setSeats(null);
          }}
          options={(["event", "day", "night"] as const).map((k) => ({ value: k, label: labels.kinds[k], icon: KIND_ICON[k] }))}
        />
        {isEvent ? (
          <div className="grid gap-2">
            <ChipGroup<string>
              legend={labels.eventCategory}
              name="eventCategory"
              value={customKey ? `custom:${customKey}` : category}
              onChange={(v) => {
                if (v.startsWith("custom:")) {
                  setCustomKey(v.slice(7));
                  setCategory("special_activity");
                } else {
                  setCustomKey(null);
                  setCategory(v as EventCategory);
                }
                setSeats(null);
              }}
              options={[
                ...EVENT_CATEGORIES.map((c) => ({ value: c, label: labels.eventCategories[c], icon: CATEGORY_ICON[c] })),
                ...extra.map((c) => ({ value: `custom:${c.key}`, label: c.label, icon: "tag" })),
              ]}
              after={
                newName === null ? (
                  <button type="button" className={cn(chip, "border-dashed text-muted-foreground")} onClick={() => setNewName("")}>
                    <NavIcon icon="plus" className="size-4" />
                    {labels.addCategory}
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <Input
                      autoFocus
                      value={newName}
                      maxLength={60}
                      aria-label={labels.addCategory}
                      placeholder={labels.addCategoryPlaceholder}
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => {
                        // Enter adds the category here instead of moving to the next step.
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void addCategory();
                        } else if (e.key === "Escape") setNewName(null);
                      }}
                      className="h-9 w-56 rounded-full"
                    />
                    <Button type="button" size="sm" className="rounded-full" onClick={() => void addCategory()} disabled={!newName.trim()}>
                      {labels.add}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" className="rounded-full" onClick={() => setNewName(null)}>
                      {labels.cancel}
                    </Button>
                  </span>
                )
              }
            />
            <Link href="/admin/settings/event-categories" className="justify-self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              {labels.manageCategories}
            </Link>
          </div>
        ) : null}
        {isEvent && category === "partner_event" ? (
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
      <fieldset data-step className="grid gap-5">
        <legend>{labels.stepContent}</legend>
        <Hint>{labels.hints.content}</Hint>
        <LocalizedInput name="title" value={title} onChange={setTitle} locales={LOCALES} labels={labels.title} />
        <LocalizedInput name="description" value={description} onChange={setDescription} locales={LOCALES} labels={labels.description} multiline />
        {isEvent ? (
          <div className="grid gap-2">
            <p className="text-sm font-medium">
              {labels.image} <span className="font-normal text-muted-foreground">· {labels.optional}</span>
            </p>
            <label className="group relative flex min-h-28 cursor-pointer items-center gap-4 overflow-hidden rounded-2xl border border-dashed border-input bg-muted/30 p-3 transition-colors hover:border-foreground/30 hover:bg-muted/50 focus-within:ring-2 focus-within:ring-ring">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label={labels.image}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (image) URL.revokeObjectURL(image.url);
                  setImage(file ? { file, url: URL.createObjectURL(file) } : null);
                }}
              />
              {image ? (
                // eslint-disable-next-line @next/next/no-img-element -- a local preview (object URL)
                <img src={image.url} alt="" className="h-24 w-40 shrink-0 rounded-xl object-cover" />
              ) : (
                <span className="grid h-24 w-40 shrink-0 place-items-center rounded-xl bg-background text-muted-foreground">
                  <NavIcon icon="plus" className="size-6" />
                </span>
              )}
              <span className="grid gap-1 text-[0.8125rem]">
                <span className="font-semibold text-foreground">{image ? labels.imageChange : labels.imagePick}</span>
                <span className="text-muted-foreground">{labels.imageHint}</span>
              </span>
            </label>
          </div>
        ) : null}
      </fieldset>
      <fieldset data-step className={pair}>
        <legend>{labels.stepPlanning}</legend>
        <Hint>{labels.hints.planning}</Hint>
        <FormField label={labels.startsAt} required>
          <DateTimeField name="startsAt" value={startsAt} onChange={pickStart} locale={locale} min={today} placeholder={labels.pickDate} labels={dateLabels} required />
        </FormField>
        {isEvent ? (
          <FormField label={labels.endsAt} required>
            <DateTimeField name="endsAt" value={endsAt} onChange={setEndsAt} locale={locale} min={startsAt.slice(0, 10) || undefined} placeholder={labels.pickDate} labels={dateLabels} required />
          </FormField>
        ) : (
          <FormField label={labels.duration} required>
            <div className="grid gap-2">
              <Input name="durationMinutes" type="number" min={15} max={2880} value={duration} onChange={(e) => setDuration(e.target.value)} required aria-label={labels.duration} />
              <div className="flex flex-wrap gap-1.5">
                {[60, 90, 120, 180].map((m) => (
                  <button key={m} type="button" className={cn(chip, "min-h-7 px-2.5 py-0.5 text-xs", duration === String(m) && chipOn)} onClick={() => setDuration(String(m))}>
                    {new Intl.NumberFormat(locale, { style: "unit", unit: "hour", unitDisplay: "short", maximumFractionDigits: 1 }).format(m / 60)}
                  </button>
                ))}
              </div>
            </div>
          </FormField>
        )}
        <FormField label={kind === "night" ? labels.beds : labels.seats} required>
          <div className="grid gap-2">
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="icon" aria-hidden="true" tabIndex={-1} onClick={() => setSeats(String(Math.max(0, Number(seatCount) - 1)))}>
                −
              </Button>
              <Input name="capacity" type="number" min={0} max={10000} value={seatCount} onChange={(e) => setSeats(e.target.value)} required aria-label={kind === "night" ? labels.beds : labels.seats} className="w-24 text-center tabular-nums" />
              <Button type="button" variant="outline" size="icon" aria-hidden="true" tabIndex={-1} onClick={() => setSeats(String(Number(seatCount) + 1))}>
                +
              </Button>
            </div>
            {kind !== "night" ? (
              <div className="flex flex-wrap gap-1.5">
                {[10, 20, 50, 100].map((n) => (
                  <button key={n} type="button" className={cn(chip, "min-h-7 px-2.5 py-0.5 text-xs tabular-nums", seatCount === String(n) && chipOn)} onClick={() => setSeats(String(n))}>
                    {n}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </FormField>
        {isWebinar ? null : (
          <FormField label={`${labels.location} · ${labels.optional}`}>
            <div className="grid gap-2">
              <Input name="location" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} aria-label={labels.location} />
              {rooms.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {rooms.map((r) => (
                    <button key={r} type="button" className={cn(chip, "min-h-7 px-2.5 py-0.5 text-xs", location === r && chipOn)} onClick={() => setLocation(location === r ? "" : r)}>
                      {r}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </FormField>
        )}
      </fieldset>
      <fieldset data-step className={pair}>
        <legend>{labels.stepAccess}</legend>
        {isEvent ? <Hint>{labels.hints.access}</Hint> : null}
        {isEvent ? (
          <>
            <div className="sm:col-span-2">
              <ChipGroup
                legend={labels.ticket}
                name="ticket"
                value={free ? "free" : "paid"}
                onChange={(v) => setFree(v === "free")}
                options={[
                  { value: "free", label: labels.free, icon: "gift" },
                  { value: "paid", label: labels.paid, icon: "euro" },
                ]}
              />
            </div>
            <FormField label={labels.price} hint={free ? undefined : labels.priceHint} className={cn("transition-opacity", free && "opacity-50")}>
              <Input name="price" inputMode="decimal" placeholder="25,00" value={free ? "" : price} onChange={(e) => setPrice(e.target.value)} disabled={free} required={!free} pattern="\d+([.,]\d{1,2})?" />
            </FormField>
          </>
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
        <Label className="flex h-9 items-center gap-2 [grid-column:1/-1]">
          <Checkbox key={`member-${category}`} name="isMemberOnly" defaultChecked={kind === "event" && category === "member_event"} disabled={kind === "event" && category === "member_event"} />
          {labels.memberOnly}
        </Label>
        {isWebinar ? (
          <div className="sm:col-span-2">
            <WebinarGeekFields choices={broadcasts} labels={labels} />
          </div>
        ) : null}
      </fieldset>
    </StepForm>
  );

  if (!isEvent) return form;
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,42rem)_22rem]">
      {form}
      <aside className="hidden lg:sticky lg:top-6 lg:block" aria-label={labels.preview}>
        <EventPreview
          labels={labels}
          locale={locale}
          category={category}
          customLabel={customKey ? (extra.find((c) => c.key === customKey)?.label ?? null) : null}
          title={title}
          description={description}
          startsAt={startsAt}
          endsAt={endsAt}
          place={isWebinar ? labels.online : location.trim()}
          priceCents={free ? 0 : eurosToCents(price)}
          seats={Number(seatCount)}
          imageUrl={image?.url ?? null}
        />
      </aside>
    </div>
  );
}

/** The event card as the website will show it, filled in while staff type. */
function EventPreview({
  labels,
  locale,
  category,
  customLabel,
  title,
  description,
  startsAt,
  endsAt,
  place,
  priceCents,
  seats,
  imageUrl,
}: {
  labels: SessionFormLabels;
  locale: string;
  category: EventCategory;
  customLabel: string | null;
  title: LocalizedValue<Locale>;
  description: LocalizedValue<Locale>;
  startsAt: string;
  endsAt: string;
  place: string;
  priceCents: number;
  seats: number;
  imageUrl: string | null;
}) {
  const own = (v: LocalizedValue<Locale>) => (v[locale as Locale] ?? "").trim() || completeLocales(v)["nl-BE"];
  const name = own(title);
  const text = own(description);
  const at = startsAt ? new Date(`${startsAt}:00Z`) : null;
  const part = (opts: Intl.DateTimeFormatOptions) => (at ? new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...opts }).format(at) : "");
  const time = startsAt ? `${startsAt.slice(11, 16)}${endsAt ? ` – ${endsAt.slice(11, 16)}` : ""}` : "";
  const money = Number.isNaN(priceCents) || priceCents <= 0 ? labels.free : new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(priceCents / 100);
  return (
    <div className="grid gap-2" data-testid="event-preview">
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{labels.preview}</p>
      <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
        <div className="relative h-44">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview (object URL)
            <img src={imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
          ) : (
            <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_30%_25%,#3a4372_0%,#212842_55%,#171c30_100%)]">
              <NavIcon icon={CATEGORY_ICON[category]} className="size-12 text-[#d1a64a]/70" />
            </div>
          )}
          {at ? (
            <span className="absolute top-3 left-3 flex w-14 flex-col overflow-hidden rounded-xl text-center shadow-lg">
              <span className="bg-[#212842] py-0.5 text-[0.6rem] font-semibold tracking-[0.2em] text-[#d1a64a] uppercase">{part({ month: "short" })}</span>
              <span className="bg-[#fffaef] pt-1 text-2xl leading-none font-semibold text-[#212842]">{part({ day: "numeric" })}</span>
              <span className="bg-[#fffaef] pb-1 text-[0.6rem] text-[#6b6b6b] uppercase">{part({ weekday: "short" })}</span>
            </span>
          ) : null}
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[0.6875rem] font-semibold text-[#212842] shadow">
            <NavIcon icon={customLabel ? "tag" : CATEGORY_ICON[category]} className="size-3.5 text-[#a0621e]" />
            {customLabel ?? labels.eventCategories[category]}
          </span>
        </div>
        <div className="grid gap-2 p-4">
          <p className={cn("text-lg leading-snug font-semibold", !name && "text-muted-foreground/60")}>{name || labels.previewTitle}</p>
          {time || place ? (
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {time ? (
                <span className="inline-flex items-center gap-1">
                  <NavIcon icon="clock" className="size-3.5 text-[#a0621e]" />
                  {time}
                </span>
              ) : null}
              {place ? (
                <span className="inline-flex items-center gap-1">
                  <NavIcon icon={category === "webinar" ? "video" : "home"} className="size-3.5 text-[#a0621e]" />
                  {place}
                </span>
              ) : null}
            </p>
          ) : null}
          <p className={cn("line-clamp-3 text-[0.8125rem] leading-relaxed whitespace-pre-line", text ? "text-foreground/80" : "text-muted-foreground/60")}>{text || labels.previewText}</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[0.8125rem] font-semibold">
              {money} <span className="font-normal text-muted-foreground">· {labels.seatsCount.replace("{n}", String(seats || 0))}</span>
            </span>
            <span className="rounded-full bg-[#d1a64a] px-3 py-1.5 text-xs font-semibold text-[#212842]">{labels.register}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
