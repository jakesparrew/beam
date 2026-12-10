"use client";
/**
 * Owner requirements 4 and 5 on `/admin/sessions/[id]` of an event or webinar, as a short list of
 * parts (`SettingRow`): each shows a one-line summary and opens a pop-up with only its own fields.
 * `EventDetailsForm` is the form of one part (name, when and where, price and access, WebinarGeek,
 * questions, networking) and saves only those fields (`updateSession`); `EventMediaPanel` holds
 * the artwork, presentations and supporting materials. Texts come from the page.
 */
import { useRouter } from "next/navigation";
import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  FormField,
  Input,
  LocalizedInput,
  type LocalizedInputLabels,
  type LocalizedValue,
} from "@beam/ui";
import { updateSession } from "../actions/sessions";
import { addSessionMaterial, removeSessionImage, removeSessionMaterial, setMaterialsReleased, uploadSessionImage } from "../actions/event-media";
import { eurosToCents } from "./session-form";
import { WebinarGeekFields, type BroadcastChoice, type WebinarGeekFieldLabels } from "./webinargeek-fields";

type Locale = "nl-BE" | "fr-BE" | "en";
const LOCALES: readonly Locale[] = ["nl-BE", "fr-BE", "en"];
const str = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v.trim() : "");

type Result = { ok: true } | { ok: false; error: { code: string; message: string; fields?: Record<string, string> } };

function errorText(res: Result, errors: Record<string, string>): string | null {
  if (res.ok) return null;
  const reason = res.error.code === "conflict" ? res.error.message : res.error.code;
  const fields = res.error.fields ? ` (${Object.keys(res.error.fields).join(", ")})` : "";
  return (errors[reason] ?? errors.validation ?? reason) + fields;
}

/** Closes the pop-up of the part being edited, after a save. */
const CloseSetting = createContext<(() => void) | null>(null);

/** One line of the event settings: its title, a summary, and "Edit" opening a pop-up with `children`; `action` sits beside it instead (or as well). */
export function SettingRow({ title, summary, editLabel, children, action, wide, testId }: { title: string; summary: ReactNode; editLabel: string; children?: ReactNode; action?: ReactNode; wide?: boolean; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-4 border-b border-border px-5 py-3.5 last:border-b-0" data-testid={testId}>
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] font-semibold">{title}</p>
        <div className="mt-0.5 text-[0.8125rem] text-muted-foreground">{summary}</div>
      </div>
      {action}
      {children ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" size="sm">
              {editLabel}
            </Button>
          </DialogTrigger>
          <DialogContent className={cn(wide && "sm:max-w-2xl")}>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>
            <CloseSetting.Provider value={() => setOpen(false)}>{children}</CloseSetting.Provider>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

export type EventPart = "name" | "when" | "price" | "webinargeek" | "questions" | "networking";

export type EventDetailsValues = {
  id: string;
  updatedAt: string;
  isWebinar: boolean;
  title: LocalizedValue<Locale>;
  description: LocalizedValue<Locale>;
  startsLocal: string;
  endsLocal: string;
  capacity: number;
  location: string;
  /** The current public price in euro ("" when free). */
  price: string;
  /** The members' price in euro ("" when members pay the public price). */
  memberPrice: string;
  isMemberOnly: boolean;
  webinarGeekUrl: string;
  webinarGeekBroadcastId: string;
  questions: Array<{ key: string; label: string; options: string[]; required: boolean }>;
  networkingEnabled: boolean;
  networkingTopics: string[];
};

type QuestionDraft = { key: string; label: string; options: string; required: boolean };
const MAX_QUESTIONS = 6;
const keyOf = (label: string, taken: Set<string>) => {
  const base = label.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase().slice(0, 36) || "q";
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  taken.add(key);
  return key;
};
const csv = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export type EventDetailsLabels = WebinarGeekFieldLabels & {
  title: LocalizedInputLabels<Locale>;
  description: LocalizedInputLabels<Locale>;
  startsAt: string;
  endsAt: string;
  seats: string;
  location: string;
  price: string;
  pricing: { free: string; paid: string; member: string; memberHint: string; membersOnly: string };
  save: string;
  saving: string;
  saved: string;
  errors: Record<string, string>;
  questions: { hint: string; label: string; options: string; optionsHint: string; required: string; add: string; remove: string };
  networking: { enabled: string; topics: string; topicsHint: string };
};

/** The form of one part of the event settings; saves only that part's fields, then closes its pop-up. */
export function EventDetailsForm({ part, initial, broadcasts = [], labels }: { part: EventPart; initial: EventDetailsValues; broadcasts?: BroadcastChoice[]; labels: EventDetailsLabels }) {
  const router = useRouter();
  const close = useContext(CloseSetting);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [paid, setPaid] = useState(initial.price !== "");
  const [questions, setQuestions] = useState<QuestionDraft[]>(initial.questions.map((q) => ({ ...q, options: q.options.join(", ") })));
  const setQuestion = (i: number, patch: Partial<QuestionDraft>) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** The questions as stored: an existing one keeps its key, so answers already given stay with it. */
  function questionsOut() {
    const taken = new Set(questions.filter((q) => q.key).map((q) => q.key));
    return questions
      .filter((q) => q.label.trim())
      .map((q) => {
        const options = csv(q.options).slice(0, 12);
        return { key: q.key || keyOf(q.label, taken), label: { "nl-BE": q.label.trim() }, kind: options.length >= 2 ? ("choice" as const) : ("text" as const), options: options.length >= 2 ? options : [], required: q.required };
      });
  }

  /** The fields of this part, or the label of a field that does not read. */
  function fieldsOf(f: FormData): Record<string, unknown> | { invalid: string } {
    switch (part) {
      case "name":
        return { title, description: LOCALES.some((l) => (description[l] ?? "").trim()) ? description : null };
      case "when":
        return { startsAt: str(f.get("startsAt")), endsAt: str(f.get("endsAt")), capacitySeats: Number(str(f.get("capacity"))), ...(initial.isWebinar ? {} : { location: str(f.get("location")) || null }) };
      case "price": {
        const price = paid ? str(f.get("price")) : "";
        const member = paid ? str(f.get("memberPrice")) : "";
        const priceCents = eurosToCents(price);
        const memberCents = member ? eurosToCents(member) : null;
        if (Number.isNaN(priceCents)) return { invalid: labels.price };
        if (memberCents !== null && Number.isNaN(memberCents)) return { invalid: labels.pricing.member };
        // Only a changed price touches the product (an event may still use a product picked earlier).
        const changed = price !== initial.price || member !== initial.memberPrice;
        return { isMemberOnly: f.get("membersOnly") === "on", ...(changed ? { priceCents, memberPriceCents: memberCents } : {}) };
      }
      case "webinargeek":
        return { webinarGeekUrl: str(f.get("webinarGeekUrl")) || null, webinarGeekBroadcastId: str(f.get("webinarGeekBroadcastId")) || null };
      case "questions":
        return { registrationQuestions: questionsOut() };
      case "networking":
        return { networkingEnabled: f.get("networkingEnabled") === "on", networkingTopics: csv(str(f.get("networkingTopics"))).slice(0, 12) };
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = fieldsOf(new FormData(event.currentTarget));
    if ("invalid" in fields) return setError(`${labels.errors.validation ?? "validation"} (${String(fields.invalid)})`);
    setPending(true);
    setError(null);
    try {
      const failed = errorText(await updateSession({ id: initial.id, expectedUpdatedAt: initial.updatedAt, ...fields }), labels.errors);
      if (failed) return setError(failed);
      close?.();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const choice = (on: boolean) => cn("h-10 flex-1 rounded-lg border text-sm font-semibold transition-colors", on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:bg-muted");
  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4" noValidate data-testid={`event-part-${part}`}>
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {part === "name" ? (
        <>
          <LocalizedInput name="title" value={title} onChange={setTitle} locales={LOCALES} labels={labels.title} />
          <LocalizedInput name="description" value={description} onChange={setDescription} locales={LOCALES} labels={labels.description} multiline />
        </>
      ) : null}
      {part === "when" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={labels.startsAt} required>
            <Input name="startsAt" type="datetime-local" defaultValue={initial.startsLocal} required />
          </FormField>
          <FormField label={labels.endsAt} required>
            <Input name="endsAt" type="datetime-local" defaultValue={initial.endsLocal} required />
          </FormField>
          <FormField label={labels.seats} required>
            <Input name="capacity" type="number" min={0} defaultValue={initial.capacity} required />
          </FormField>
          {initial.isWebinar ? null : (
            <FormField label={labels.location}>
              <Input name="location" maxLength={200} defaultValue={initial.location} />
            </FormField>
          )}
        </div>
      ) : null}
      {part === "price" ? (
        <>
          <div className="flex gap-2" role="group" aria-label={labels.price}>
            <button type="button" className={choice(!paid)} aria-pressed={!paid} onClick={() => setPaid(false)}>
              {labels.pricing.free}
            </button>
            <button type="button" className={choice(paid)} aria-pressed={paid} onClick={() => setPaid(true)}>
              {labels.pricing.paid}
            </button>
          </div>
          {paid ? (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField label={labels.price} required>
                <Input name="price" inputMode="decimal" placeholder="0,00" defaultValue={initial.price} autoFocus />
              </FormField>
              <FormField label={labels.pricing.member} hint={labels.pricing.memberHint}>
                <Input name="memberPrice" inputMode="decimal" placeholder="—" defaultValue={initial.memberPrice} />
              </FormField>
            </div>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="membersOnly" defaultChecked={initial.isMemberOnly} />
            {labels.pricing.membersOnly}
          </label>
        </>
      ) : null}
      {part === "webinargeek" ? <WebinarGeekFields choices={broadcasts} url={initial.webinarGeekUrl} broadcastId={initial.webinarGeekBroadcastId} labels={labels} /> : null}
      {part === "questions" ? (
        <div className="grid gap-3">
          <p className="text-[0.8125rem] text-muted-foreground">{labels.questions.hint}</p>
          {questions.map((q, i) => (
            <div key={i} className="grid gap-2 rounded-lg border border-border p-3">
              <FormField label={labels.questions.label}>
                <Input value={q.label} maxLength={200} onChange={(e) => setQuestion(i, { label: e.target.value })} />
              </FormField>
              <FormField label={labels.questions.options}>
                <Input value={q.options} maxLength={500} placeholder={labels.questions.optionsHint} onChange={(e) => setQuestion(i, { options: e.target.value })} />
              </FormField>
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={q.required} onChange={(e) => setQuestion(i, { required: e.target.checked })} />
                  {labels.questions.required}
                </label>
                <Button type="button" variant="ghost" size="sm" onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))}>
                  {labels.questions.remove}
                </Button>
              </div>
            </div>
          ))}
          {questions.length < MAX_QUESTIONS ? (
            <div>
              <Button type="button" variant="outline" size="sm" onClick={() => setQuestions((qs) => [...qs, { key: "", label: "", options: "", required: false }])}>
                + {labels.questions.add}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {part === "networking" ? (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="networkingEnabled" defaultChecked={initial.networkingEnabled} />
            {labels.networking.enabled}
          </label>
          <FormField label={labels.networking.topics} hint={labels.networking.topicsHint}>
            <Input name="networkingTopics" maxLength={600} defaultValue={initial.networkingTopics.join(", ")} />
          </FormField>
        </>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? labels.saving : labels.save}
        </Button>
      </div>
    </form>
  );
}

export type EventMediaLabels = {
  artwork: string;
  artworkHint: string;
  artworkAlt: string;
  materials: string;
  materialsHint: string;
  noMaterials: string;
  upload: string;
  uploading: string;
  remove: string;
  released: string;
  notReleased: string;
  release: string;
  unrelease: string;
  errors: Record<string, string>;
};

export function EventMediaPanel({
  sessionId,
  imageUrl,
  materials,
  releasedAt,
  labels,
}: {
  sessionId: string;
  imageUrl: string | null;
  materials: Array<{ id: string; name: string; url: string }>;
  /** Formatted release time, null while hidden. */
  releasedAt: string | null;
  labels: EventMediaLabels;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<Result>) {
    setPending(true);
    setError(null);
    try {
      const res = await work();
      const failed = errorText(res, labels.errors);
      if (failed) setError(failed);
      else router.refresh();
    } finally {
      setPending(false);
    }
  }

  function uploadWith(send: (fd: FormData) => Promise<Result>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fd = new FormData(form);
      fd.set("sessionId", sessionId);
      void run(() => send(fd)).then(() => form.reset());
    };
  }

  return (
    <div className="grid gap-6" data-testid="event-media">
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-3">
        <h3 className="font-semibold">{labels.artwork}</h3>
        {imageUrl ? (
          <div className="flex flex-wrap items-end gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- stored image from /api/public/files */}
            <img src={imageUrl} alt={labels.artworkAlt} className="h-40 w-auto max-w-full rounded-md border object-cover" />
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void run(() => removeSessionImage({ id: sessionId }))}>
              {labels.remove}
            </Button>
          </div>
        ) : null}
        <form onSubmit={uploadWith(uploadSessionImage)} className="flex flex-wrap items-end gap-2">
          <FormField label={labels.artwork} hint={labels.artworkHint} className="min-w-64">
            <Input name="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" required />
          </FormField>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? labels.uploading : labels.upload}
          </Button>
        </form>
      </div>

      <div className="grid gap-3">
        <h3 className="font-semibold">{labels.materials}</h3>
        <p className="text-sm text-muted-foreground">{labels.materialsHint}</p>
        {materials.length === 0 ? <p className="text-sm text-muted-foreground">{labels.noMaterials}</p> : null}
        <ul className="grid gap-2">
          {materials.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
              <a href={m.url} className="underline underline-offset-4">
                {m.name}
              </a>
              <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void run(() => removeSessionMaterial({ id: sessionId, fileId: m.id }))}>
                {labels.remove}
              </Button>
            </li>
          ))}
        </ul>
        <form onSubmit={uploadWith(addSessionMaterial)} className="flex flex-wrap items-end gap-2">
          <FormField label={labels.materials} className="min-w-64">
            <Input name="file" type="file" required />
          </FormField>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? labels.uploading : labels.upload}
          </Button>
        </form>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span role="status">{releasedAt ? labels.released.replace("{date}", releasedAt) : labels.notReleased}</span>
          <Button type="button" variant={releasedAt ? "outline" : "default"} size="sm" disabled={pending} onClick={() => void run(() => setMaterialsReleased({ id: sessionId, released: !releasedAt }))}>
            {releasedAt ? labels.unrelease : labels.release}
          </Button>
        </div>
      </div>
    </div>
  );
}
