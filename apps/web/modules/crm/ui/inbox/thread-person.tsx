"use client";
/**
 * The client of a conversation, in one line under its header: status, credits and next visit, with
 * the profile and a new booking one click away. A sender BEAM does not know is linked to a client
 * or becomes one here. Inbound messages never create a person on their own (rule 3.49).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Dialog, DialogContent, DialogTitle, Input, toast } from "@beam/ui";
import { linkThreadPerson } from "../../inbox/actions";
import { findMailRecipients } from "../../persons/actions";
import { PersonAvatar } from "../kit";

export type ThreadPersonView = { id: string; facts: { label: string; value: string }[] };
export type ThreadPersonLabels = Record<"open" | "book" | "unlinked" | "link" | "linkTitle" | "searchPlaceholder" | "noResults" | "or" | "create" | "linked" | "error" | "close", string> & { locales: { value: "nl-BE" | "fr-BE" | "en"; label: string }[] };

const strip = "flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-border px-4 py-2 text-[0.75rem] sm:px-5";
const small = "font-semibold text-[var(--status-gold)] hover:underline";

export function ThreadPerson({ threadId, person, canWrite, canBook, labels }: { threadId: string; person: ThreadPersonView | null; canWrite: boolean; canBook: boolean; labels: ThreadPersonLabels }) {
  const [open, setOpen] = useState(false);
  if (person)
    return (
      <div className={strip}>
        {person.facts.map((f) => (
          <span key={f.label}>
            <span className="text-muted-foreground">{f.label}</span> <span className="font-medium">{f.value}</span>
          </span>
        ))}
        <span className="ml-auto flex gap-4">
          {canBook ? (
            <Link href={`/admin/bookings/new?personId=${person.id}`} className={small}>
              {labels.book}
            </Link>
          ) : null}
          {/* The small client card, on top of the conversation. */}
          <Link href={`/admin/persons/${person.id}?card`} className={small}>
            {labels.open}
          </Link>
        </span>
      </div>
    );
  return (
    <div className={strip}>
      <span className="text-muted-foreground">{labels.unlinked}</span>
      {canWrite ? (
        <button type="button" onClick={() => setOpen(true)} className={`ml-auto ${small}`}>
          {labels.link}
        </button>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="admin-theme gap-4 sm:max-w-md" closeLabel={labels.close} aria-describedby={undefined}>
          <DialogTitle>{labels.linkTitle}</DialogTitle>
          <LinkForm threadId={threadId} labels={labels} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LinkForm({ threadId, labels, onDone }: { threadId: string; labels: ThreadPersonLabels; onDone: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; name: string; email: string | null }[] | null>(null);
  const [locale, setLocale] = useState(labels.locales[0]?.value ?? "nl-BE");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const text = q.trim();
    if (!text) return;
    let stale = false;
    const timer = setTimeout(() => {
      void findMailRecipients({ q: text }).then((r) => {
        if (!stale) setFound(r.ok ? r.data : []);
      });
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  async function link(input: { personId: string } | { createFromSender: { locale: "nl-BE" | "fr-BE" | "en" } }) {
    setBusy(true);
    const r = await linkThreadPerson({ threadId, ...input }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return void toast.error(labels.error);
    toast.success(labels.linked);
    onDone();
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Input type="search" autoFocus autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder={labels.searchPlaceholder} aria-label={labels.searchPlaceholder} maxLength={100} />
        {q.trim() && found ? (
          found.length ? (
            <ul className="grid gap-px rounded-lg border border-border p-1">
              {found.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <button type="button" disabled={busy} onClick={() => void link({ personId: p.id })} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted focus-visible:bg-muted">
                    <PersonAvatar id={p.id} name={p.name} className="size-7" />
                    <span className="grid min-w-0 leading-tight">
                      <span className="truncate text-[0.8125rem] font-medium">{p.name}</span>
                      <span className="truncate text-[0.75rem] text-muted-foreground">{p.email}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="text-[0.8125rem] text-muted-foreground">
              {labels.noResults}
            </p>
          )
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <span className="text-[0.8125rem] text-muted-foreground">{labels.or}</span>
        <select value={locale} onChange={(e) => setLocale(e.target.value as typeof locale)} aria-label={labels.create} className="ml-auto h-8 rounded-lg border border-input bg-card px-2 text-[0.75rem]">
          {labels.locales.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void link({ createFromSender: { locale } })}>
          {labels.create}
        </Button>
      </div>
    </div>
  );
}
