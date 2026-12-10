"use client";
/**
 * "Meet the other guests" on the portal page of an event seat (plan 4.6): tick the box and write a
 * short card; then the other guests who did the same, with "I'd like to connect", the answer to a
 * request, and email or phone once both said yes. Texts come from the page.
 */
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, cn } from "@beam/ui";
import { answerToConnect, askToConnect, saveMyNetworkingCard } from "../../actions/networking";
import type { GuestToMeet } from "../../server/networking";

export type NetworkingLabels = {
  title: string;
  intro: string;
  optIn: string;
  headline: string;
  headlineHint: string;
  lookingFor: string;
  topics: string;
  sharesEmail: string;
  sharesPhone: string;
  save: string;
  saved: string;
  others: string;
  nobody: string;
  connect: string;
  asked: string;
  accept: string;
  decline: string;
  connected: string;
  failed: string;
};

type Props = {
  sessionId: string;
  data: { optedIn: boolean; topics: string[]; card: { headline: string; lookingFor: string; topics: string[]; sharesEmail: boolean; sharesPhone: boolean } | null; guests: GuestToMeet[] };
  labels: NetworkingLabels;
};

const text = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v : "");
const FIELD = "min-h-11 w-full rounded-md border border-border bg-background px-3 text-sm";

export function NetworkingPanel({ sessionId, data, labels }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function run(fn: () => Promise<{ ok: boolean }>, done?: string) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fn();
      setNote(res.ok ? (done ?? null) : labels.failed);
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    void run(
      () =>
        saveMyNetworkingCard({
          sessionId,
          optIn: f.get("optIn") === "on",
          headline: text(f.get("headline")),
          lookingFor: text(f.get("lookingFor")),
          topics: f.getAll("topics").map(String),
          sharesEmail: f.get("sharesEmail") === "on",
          sharesPhone: f.get("sharesPhone") === "on",
        }),
      labels.saved,
    );
  }

  const card = data.card;
  return (
    <section className="grid gap-4 rounded-2xl border border-border p-4" data-testid="networking">
      <div className="grid gap-1">
        <h2 className="font-display text-xl">{labels.title}</h2>
        <p className="text-sm text-muted-foreground">{labels.intro}</p>
      </div>
      <form onSubmit={save} className="grid gap-3">
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input type="checkbox" name="optIn" defaultChecked={data.optedIn} className="size-5" />
          {labels.optIn}
        </label>
        <label className="grid gap-1 text-sm font-medium">
          {labels.headline}
          <input name="headline" maxLength={140} defaultValue={card?.headline ?? ""} placeholder={labels.headlineHint} className={FIELD} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          {labels.lookingFor}
          <input name="lookingFor" maxLength={200} defaultValue={card?.lookingFor ?? ""} className={FIELD} />
        </label>
        {data.topics.length ? (
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">{labels.topics}</legend>
            <div className="flex flex-wrap gap-2">
              {data.topics.map((t) => (
                <label key={t} className="flex min-h-9 items-center gap-2 rounded-full border border-border px-3 text-sm has-[:checked]:border-[#212842] has-[:checked]:bg-[#212842]/5">
                  <input type="checkbox" name="topics" value={t} defaultChecked={card?.topics.includes(t)} />
                  {t}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <div className="flex flex-wrap gap-x-6">
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" name="sharesEmail" defaultChecked={card?.sharesEmail ?? true} className="size-5" />
            {labels.sharesEmail}
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" name="sharesPhone" defaultChecked={card?.sharesPhone ?? false} className="size-5" />
            {labels.sharesPhone}
          </label>
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy} className="min-h-11">
            {labels.save}
          </Button>
          {note ? (
            <span role="status" className="text-sm">
              {note}
            </span>
          ) : null}
        </div>
      </form>

      {data.optedIn ? (
        <div className="grid gap-3 border-t border-border pt-4">
          <h3 className="font-semibold">{labels.others}</h3>
          {data.guests.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.guests.map((g) => (
                <li key={g.personId} className="grid content-start gap-1.5 rounded-xl bg-[#f6efdf] p-3 text-sm">
                  <span className="font-semibold">{g.name}</span>
                  {g.headline ? <span>{g.headline}</span> : null}
                  {g.lookingFor ? <span className="text-muted-foreground">{g.lookingFor}</span> : null}
                  {g.topics.length ? (
                    <span className="flex flex-wrap gap-1">
                      {g.topics.map((t) => (
                        <span key={t} className="rounded-full bg-white px-2 py-0.5 text-[0.75rem]">
                          {t}
                        </span>
                      ))}
                    </span>
                  ) : null}
                  {g.contact ? (
                    <span className="grid" data-testid="contact">
                      <span className="font-medium">{labels.connected}</span>
                      {g.contact.email ? <a href={`mailto:${g.contact.email}`} className="underline">{g.contact.email}</a> : null}
                      {g.contact.phone ? <a href={`tel:${g.contact.phone}`} className="underline">{g.contact.phone}</a> : null}
                    </span>
                  ) : g.connection?.status === "requested" && !g.connection.askedByMe ? (
                    <span className="flex gap-2">
                      <Button type="button" size="sm" disabled={busy} onClick={() => void run(() => answerToConnect({ connectionId: g.connection!.id, accept: true }))}>
                        {labels.accept}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => answerToConnect({ connectionId: g.connection!.id, accept: false }))}>
                        {labels.decline}
                      </Button>
                    </span>
                  ) : g.connection ? (
                    <span className={cn("text-muted-foreground")}>{g.connection.askedByMe ? labels.asked : ""}</span>
                  ) : (
                    <Button type="button" size="sm" variant="outline" className="justify-self-start" disabled={busy} onClick={() => void run(() => askToConnect({ sessionId, otherPersonId: g.personId }))}>
                      {labels.connect}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{labels.nobody}</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
