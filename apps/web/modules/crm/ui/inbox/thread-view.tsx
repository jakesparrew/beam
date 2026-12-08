"use client";
/**
 * One conversation (crm spec 5.1): who it is with and what staff can do (assign, finish, mark
 * sensitive), then the messages oldest first, opened at the newest. Internal notes are marked as
 * such; a Meta reply that was not delivered shows the reason (rule 3.50).
 */
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Switch, cn, toast } from "@beam/ui";
import { assignThread, markThreadSensitive, setThreadStatus } from "../../inbox/actions";
import { PersonAvatar } from "../kit";

export type MessageView = { id: string; direction: "in" | "out" | "note"; author: string; body: string; occurredAt: string; meta: string[]; problem: string | null };
export type ThreadHeaderView = { id: string; subject: string; sender: string; address: string | null; resolved: boolean; assigneeUserId: string | null; isSensitive: boolean };
export type ThreadViewLabels = Record<"back" | "assignee" | "nobody" | "resolve" | "reopen" | "sensitive" | "sensitiveHint" | "more" | "error" | "conflict" | "messages", string>;

export function ThreadView({
  header,
  backHref,
  person,
  messages,
  assignees,
  labels,
  canWrite,
  children,
}: {
  header: ThreadHeaderView;
  backHref: string;
  /** The client strip under the header. */
  person: ReactNode;
  messages: MessageView[];
  assignees: { value: string; label: string }[];
  labels: ThreadViewLabels;
  canWrite: boolean;
  /** The reply field. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const count = messages.length;

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [count]);

  async function run(work: () => Promise<{ ok: true } | { ok: false; error: { code: string } }>) {
    setBusy(true);
    const r = await work().catch(() => null);
    setBusy(false);
    if (r?.ok) router.refresh();
    else toast.error(r?.error.code === "conflict" ? labels.conflict : labels.error);
  }

  return (
    <section aria-busy={busy} className="flex min-h-0 min-w-0 flex-col">
      <header className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
        <Link href={backHref as Route} aria-label={labels.back} className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-muted lg:hidden">
          <span aria-hidden="true">←</span>
        </Link>
        <PersonAvatar id={header.id} name={header.sender} className="size-9" />
        <div className="grid min-w-0 flex-1 leading-tight">
          <h2 className="truncate text-[0.9375rem] font-semibold">{header.subject}</h2>
          <p className="truncate text-[0.75rem] text-muted-foreground">
            {header.sender}
            {header.address && header.address !== header.sender ? ` · ${header.address}` : ""}
          </p>
        </div>
        {canWrite ? (
          <>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(() => setThreadStatus({ threadId: header.id, status: header.resolved ? "open" : "resolved" }))}>
              {header.resolved ? labels.reopen : labels.resolve}
            </Button>
            <details className="relative" data-popover="">
              <summary aria-label={labels.more} title={labels.more} className="grid size-8 cursor-pointer list-none place-items-center rounded-lg border border-border text-muted-foreground hover:bg-muted [&::-webkit-details-marker]:hidden">
                <span aria-hidden="true">⋯</span>
              </summary>
              <div className="absolute right-0 z-20 mt-1.5 grid w-64 gap-3 rounded-xl border border-border bg-card p-3 text-[0.8125rem] shadow-lg">
                <label className="grid gap-1.5">
                  <span className="text-[0.75rem] font-medium text-muted-foreground">{labels.assignee}</span>
                  <select
                    value={header.assigneeUserId ?? ""}
                    disabled={busy}
                    onChange={(e) => {
                      const assigneeUserId = e.target.value || null;
                      void run(() => assignThread({ threadId: header.id, assigneeUserId }));
                    }}
                    className="h-9 rounded-lg border border-input bg-card px-2.5"
                  >
                    <option value="">{labels.nobody}</option>
                    {assignees.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-start justify-between gap-3">
                  <span className="grid gap-0.5">
                    <span className="font-medium">{labels.sensitive}</span>
                    <span className="text-[0.75rem] text-muted-foreground">{labels.sensitiveHint}</span>
                  </span>
                  <Switch checked={header.isSensitive} disabled={busy} onCheckedChange={(v: boolean) => void run(() => markThreadSensitive({ threadId: header.id, isSensitive: v }))} aria-label={labels.sensitive} />
                </label>
              </div>
            </details>
          </>
        ) : null}
      </header>
      {person}
      <ol ref={list} aria-label={labels.messages} tabIndex={0} className="grid min-h-40 flex-1 content-start gap-3 overflow-y-auto overscroll-contain bg-[var(--bo-track)]/30 px-4 py-4 [scrollbar-width:none] focus-visible:outline-none sm:px-5">
        {messages.map((m) => (
          <li
            key={m.id}
            className={cn(
              "w-fit max-w-[85%] rounded-2xl px-3.5 py-2.5",
              m.direction === "in" && "rounded-bl-md border border-border bg-card",
              m.direction === "out" && "ml-auto rounded-br-md bg-primary text-primary-foreground",
              m.direction === "note" && "mx-auto border border-dashed border-[var(--bo-gold)]/60 bg-[var(--status-gold-soft)]",
            )}
          >
            <p className={cn("mb-1 flex items-baseline justify-between gap-4 text-[0.6875rem]", m.direction === "out" ? "text-primary-foreground/70" : "text-muted-foreground")}>
              <span className="font-semibold">{m.author}</span>
              <time className="tabular-nums">{m.occurredAt}</time>
            </p>
            <p className="text-[0.8125rem] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">{m.body}</p>
            {m.meta.length ? <p className={cn("mt-1 text-[0.6875rem]", m.direction === "out" ? "text-primary-foreground/70" : "text-muted-foreground")}>{m.meta.join(" · ")}</p> : null}
            {m.problem ? <p className="mt-1.5 w-fit rounded-md bg-card px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[var(--status-bad)]">{m.problem}</p> : null}
          </li>
        ))}
      </ol>
      {children}
    </section>
  );
}
