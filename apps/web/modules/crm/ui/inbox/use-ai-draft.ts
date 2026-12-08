"use client";
/**
 * The AI draft of a conversation (crm rules 3.51 and 3.58): loads its state and polls while a draft
 * is being made. A ready draft goes into the reply field through `onDraft`, once; staff read and
 * edit it there, and nothing is sent without their click.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { discardAiDraft, loadAiDraftPanel, requestAiDraft } from "../../inbox/actions";

type Panel = Extract<Awaited<ReturnType<typeof loadAiDraftPanel>>, { ok: true }>["data"];

const POLL_MS = 3000;
/** Polling stops after this long (the job gives up after three attempts). */
const POLL_MAX_MS = 3 * 60_000;

export function useAiDraft(threadId: string, onDraft: (text: string, messageId: string) => void) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const waitingSince = useRef<number | null>(null);
  const given = useRef(false);

  const load = useCallback(async () => {
    const r = await loadAiDraftPanel({ threadId }).catch(() => null);
    if (!r?.ok) return;
    setPanel(r.data);
    const s = r.data.state;
    if (s?.status === "ready" && s.draft && !given.current) {
      given.current = true;
      onDraft(s.draft, s.messageId);
    }
  }, [threadId, onDraft]);

  const pending = panel?.state?.status === "pending";
  useEffect(() => {
    if (panel && !pending) return;
    if (panel) {
      waitingSince.current ??= Date.now();
      if (Date.now() - waitingSince.current > POLL_MAX_MS) return;
    }
    const id = window.setTimeout(() => void load(), panel ? POLL_MS : 0);
    return () => window.clearTimeout(id);
  }, [panel, pending, load]);

  const state = panel?.state ?? null;
  const L = panel?.labels;

  async function request() {
    if (!state || !L) return;
    setProblem(null);
    given.current = false;
    waitingSince.current = null;
    const r = await requestAiDraft({ messageId: state.messageId }).catch(() => null);
    if (!r?.ok) setProblem(r?.error.code === "conflict" ? L.pending_conflict : r?.error.code === "forbidden" ? L.no_permission : L.error);
    await load();
  }

  async function discard() {
    if (!state) return;
    await discardAiDraft({ messageId: state.messageId }).catch(() => null);
    await load();
  }

  const status = state?.status;
  return {
    pending,
    /** Null when a draft cannot be asked for now (no message to answer, no permission, a sensitive conversation). */
    request: state && L && panel?.canRequest && !state.threadIsSensitive && !pending && status !== "used" ? request : null,
    discard,
    label: L ? (pending ? L.pending : status === "none" ? L.request : L.regenerate) : "",
    discardLabel: L?.discard ?? "",
    notice: problem ?? (!L || !state ? null : state.threadIsSensitive ? L.thread_sensitive : status === "blocked_sensitive" ? L.blocked : status === "failed" ? L.failed : null),
    readyHint: L?.ready ?? "",
  };
}
