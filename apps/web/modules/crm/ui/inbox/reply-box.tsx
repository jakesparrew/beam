"use client";
/**
 * The reply field of a conversation (crm spec 5.1, rule 3.50): a reply or an internal note, with
 * the standard answers and an AI draft that lands in the field to be edited. When replying is not
 * possible (a closed Meta window, Meta switched off, no address) the reason is shown and only a
 * note can be added.
 */
import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";
import { Button, Textarea, cn, toast } from "@beam/ui";
import { addThreadNote, replyToThread } from "../../inbox/actions";
import { useAiDraft } from "./use-ai-draft";

export type ReplyTemplateOption = { key: string; name: string; body: string };
export type ReplyBoxLabels = Record<"reply" | "note" | "placeholderReply" | "placeholderNote" | "send" | "addNote" | "sending" | "template" | "error" | "sent" | "noteSaved", string>;

export function ReplyBox({ threadId, templates, blockedReason, hint, labels }: { threadId: string; templates: ReplyTemplateOption[]; blockedReason: string | null; hint: string | null; labels: ReplyBoxLabels }) {
  const router = useRouter();
  const [mode, setMode] = useState<"reply" | "note">(blockedReason ? "note" : "reply");
  const [body, setBody] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const [draftOf, setDraftOf] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const reply = mode === "reply";

  const onDraft = useCallback((text: string, messageId: string) => {
    setBody((current) => (current.trim() ? current : text));
    setDraftOf(messageId);
    setMode("reply");
  }, []);
  const ai = useAiDraft(threadId, onDraft);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(false);
    const r = await (reply ? replyToThread({ threadId, body: text, ...(templateKey ? { templateKey } : {}), ...(draftOf ? { usedAiDraftMessageId: draftOf } : {}) }) : addThreadNote({ threadId, body: text })).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setError(true);
    setBody("");
    setTemplateKey("");
    setDraftOf(null);
    toast.success(reply ? labels.sent : labels.noteSaved);
    router.refresh();
  }

  const tab = (m: "reply" | "note", label: string, disabled = false) => (
    <button
      type="button"
      aria-pressed={mode === m}
      disabled={disabled}
      onClick={() => setMode(m)}
      className={cn("h-7 rounded-md px-2.5 text-[0.75rem] font-semibold transition-colors disabled:opacity-40", mode === m ? "bg-card text-foreground shadow-[var(--bo-shadow)]" : "text-muted-foreground hover:text-foreground")}
    >
      {label}
    </button>
  );

  return (
    <form onSubmit={onSubmit} aria-busy={busy} className="grid gap-2.5 border-t border-border px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-muted p-0.5">
          {tab("reply", labels.reply, !!blockedReason)}
          {tab("note", labels.note)}
        </div>
        {reply && templates.length ? (
          <select
            aria-label={labels.template}
            value={templateKey}
            onChange={(e) => {
              const t = templates.find((x) => x.key === e.target.value);
              setTemplateKey(e.target.value);
              if (t) setBody((current) => (current.trim() ? `${current.trimEnd()}\n\n${t.body}` : t.body));
            }}
            className="h-8 max-w-44 rounded-lg border border-input bg-card px-2 text-[0.75rem] font-medium text-muted-foreground"
          >
            <option value="">{labels.template}</option>
            {templates.map((t) => (
              <option key={t.key} value={t.key}>
                {t.name}
              </option>
            ))}
          </select>
        ) : null}
        {reply && (ai.request || ai.pending) ? (
          <button
            type="button"
            disabled={ai.pending}
            onClick={() => void ai.request?.()}
            className={cn("ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--bo-gold)]/40 bg-[var(--status-gold-soft)] px-2.5 text-[0.75rem] font-semibold text-[var(--status-gold)] hover:border-[var(--bo-gold)]", ai.pending && "shimmer")}
          >
            <span aria-hidden="true">✦</span>
            <span role="status">{ai.label}</span>
          </button>
        ) : null}
      </div>
      {blockedReason ? <p className="text-[0.75rem] text-muted-foreground">{blockedReason}</p> : null}
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={20_000}
        placeholder={reply ? labels.placeholderReply : labels.placeholderNote}
        aria-label={reply ? labels.reply : labels.note}
        className={cn("max-h-64 min-h-24 [scrollbar-width:none]", !reply && "border-dashed border-[var(--bo-gold)]/60 bg-[var(--status-gold-soft)]")}
      />
      <div className="flex items-center justify-between gap-3">
        <p className={cn("min-w-0 flex-1 text-[0.75rem]", error ? "font-medium text-[var(--status-bad)]" : "text-muted-foreground")} role={error ? "alert" : undefined}>
          {error ? (
            labels.error
          ) : reply && draftOf ? (
            <>
              {ai.readyHint}{" "}
              <button
                type="button"
                className="font-semibold underline underline-offset-2 hover:text-foreground"
                onClick={() => {
                  setBody("");
                  setDraftOf(null);
                  void ai.discard();
                }}
              >
                {ai.discardLabel}
              </button>
            </>
          ) : reply ? (
            (ai.notice ?? hint)
          ) : null}
        </p>
        <Button type="submit" size="sm" disabled={busy || !body.trim() || (reply && !!blockedReason)}>
          {busy ? labels.sending : reply ? labels.send : labels.addNote}
        </Button>
      </div>
    </form>
  );
}
