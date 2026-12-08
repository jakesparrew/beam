"use client";
/**
 * The "Send an email" pop-up of the whole back-office, mounted once in the admin layout: a plain
 * click on any link with `?mail=<person id>` (or `?mail=new`, where staff pick the client first)
 * opens it on top of the page. The links point at the inbox, where such a click ends up when this
 * has not loaded yet.
 */
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Button, Dialog, DialogContent, DialogTitle, Input, Textarea, toast } from "@beam/ui";
import { sendClientMail } from "../inbox/actions";
import { findMailRecipients } from "../persons/actions";
import { PersonAvatar } from "./kit";

export type MailDialogLabels = Record<"title" | "to" | "search" | "no_results" | "change" | "no_email" | "subject" | "body" | "hint" | "send" | "sending" | "sent" | "error" | "close", string>;
type Recipient = { id: string; name: string; email: string | null };

/** The link target of the pop-up, for a client or with a client still to pick. */
export const mailHref = (personId = "new") => `/admin/inbox?mail=${personId}`;

/** The person id (or "new") of a click that should open the pop-up, else null. */
export function mailClick(e: MouseEvent): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || (link.target && link.target !== "_self")) return null;
  const url = new URL(link.href, window.location.href);
  return url.origin === window.location.origin && url.pathname.startsWith("/admin/") ? url.searchParams.get("mail") : null;
}

export function MailDialogHost({ labels }: { labels: MailDialogLabels }) {
  const [start, setStart] = useState("new");
  const [run, setRun] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // In the capture phase: `next/link` leaves a click alone that is already prevented.
    const onClick = (e: MouseEvent) => {
      const hit = mailClick(e);
      if (!hit) return;
      e.preventDefault();
      setStart(hit);
      setRun((n) => n + 1);
      setOpen(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* A click beside the pop-up does not throw away a half-written mail; Escape and the cross do close it. */}
      <DialogContent className="admin-theme gap-4 sm:max-w-xl" closeLabel={labels.close} aria-describedby={undefined} onInteractOutside={(e) => e.preventDefault()}>
        <DialogTitle>{labels.title}</DialogTitle>
        <MailForm key={run} personId={start === "new" ? null : start} labels={labels} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function MailForm({ personId, labels, onDone }: { personId: string | null; labels: MailDialogLabels; onDone: () => void }) {
  const id = useId();
  const router = useRouter();
  const [to, setTo] = useState<Recipient | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Recipient[] | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const preset = !!personId && !to && !found;

  useEffect(() => {
    if (!personId) return;
    let stale = false;
    void findMailRecipients({ personId }).then((r) => {
      if (stale) return;
      if (r.ok && r.data[0]) setTo(r.data[0]);
      else setFound([]);
    });
    return () => {
      stale = true;
    };
  }, [personId]);

  useEffect(() => {
    const text = q.trim();
    if (!text) return;
    let stale = false;
    const timer = setTimeout(() => {
      void findMailRecipients({ q: text }).then((r) => {
        if (!stale) setFound(r.ok ? r.data.filter((p) => p.email) : []);
      });
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!to?.email || busy) return;
    setBusy(true);
    setError(false);
    const r = await sendClientMail({ personId: to.id, subject, body }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setError(true);
    toast.success(labels.sent.replace("{name}", to.name));
    onDone();
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-to`} className="text-[0.8125rem] font-medium">
          {labels.to}
        </label>
        {preset ? (
          <div aria-hidden="true" className="shimmer h-12 rounded-lg bg-muted" />
        ) : to ? (
          <div className="flex items-center gap-2.5 rounded-lg border border-border px-2.5 py-2">
            <PersonAvatar id={to.id} name={to.name} />
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate text-[0.8125rem] font-semibold">{to.name}</span>
              <span className={to.email ? "truncate text-[0.75rem] text-muted-foreground" : "text-[0.75rem] text-[var(--status-bad)]"}>{to.email ?? labels.no_email}</span>
            </span>
            <button
              type="button"
              className="text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground"
              onClick={() => {
                setTo(null);
                setFound([]);
                setQ("");
              }}
            >
              {labels.change}
            </button>
          </div>
        ) : (
          <>
            <Input id={`${id}-to`} type="search" autoFocus autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder={labels.search} maxLength={100} />
            {q.trim() && found ? (
              found.length ? (
                <ul className="grid gap-px rounded-lg border border-border p-1">
                  {found.slice(0, 5).map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setTo(p)} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-muted focus-visible:bg-muted">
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
                  {labels.no_results}
                </p>
              )
            ) : null}
          </>
        )}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-subject`} className="text-[0.8125rem] font-medium">
          {labels.subject}
        </label>
        <Input id={`${id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} required />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-body`} className="text-[0.8125rem] font-medium">
          {labels.body}
        </label>
        <Textarea id={`${id}-body`} value={body} onChange={(e) => setBody(e.target.value)} className="min-h-44" maxLength={20_000} required />
      </div>
      {error ? (
        <p role="alert" className="text-[0.8125rem] font-medium text-[var(--status-bad)]">
          {labels.error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xs flex-1 text-[0.75rem] text-muted-foreground">{labels.hint}</p>
        <Button type="submit" disabled={busy || !to?.email || !subject.trim() || !body.trim()}>
          {busy ? labels.sending : labels.send}
        </Button>
      </div>
    </form>
  );
}
