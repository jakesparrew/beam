"use client";
/**
 * "Email clients to fill it" for a session with free places (owner requirements 6), on the
 * dashboard and on the session page: first shows who a campaign could reach
 * (`previewFillSession`) in a dialog, then on confirmation makes the segment and the campaign
 * draft (`createFillSessionDraft`) and opens the draft. Nothing is sent from here.
 */
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@beam/ui";
import { createFillSessionDraft, previewFillSession } from "../dashboard/actions";
import type { FillAudience, FillReason } from "../dashboard/fill-session";

export type FillSessionLabels = {
  mail: string;
  counting: string;
  total: string;
  /** In display order. */
  reasons: Record<FillReason, string>;
  consentNote: string;
  none: string;
  create: string;
  cancel: string;
  error: string;
  errors: Partial<Record<string, string>>;
};

type State = { kind: "idle" } | { kind: "busy" } | { kind: "preview"; audience: FillAudience } | { kind: "error"; message: string };

export function FillSessionButton({ sessionId, labels, size = "sm", triggerClassName }: { sessionId: string; labels: FillSessionLabels; size?: "sm" | "default"; triggerClassName?: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "idle" });
  const fail = (code: string) => setState({ kind: "error", message: labels.errors[code] ?? labels.error });

  async function preview() {
    setState({ kind: "busy" });
    const result = await previewFillSession({ sessionId });
    if (result.ok) setState({ kind: "preview", audience: result.data });
    else fail(result.error.code);
  }

  async function create() {
    setState({ kind: "busy" });
    const result = await createFillSessionDraft({ sessionId });
    if (result.ok) router.push(`/admin/campaigns/${result.data.campaignId}` as Route);
    else fail(result.error.code);
  }

  const dialogOpen = state.kind !== "idle";
  return (
    <>
      {triggerClassName ? (
        <button type="button" className={triggerClassName} disabled={state.kind === "busy"} onClick={() => void preview()} data-testid="fill-session">
          {labels.mail}
        </button>
      ) : (
        <Button size={size} variant="outline" className="shrink-0" disabled={state.kind === "busy"} onClick={() => void preview()} data-testid="fill-session">
          {labels.mail}
        </Button>
      )}
      <Dialog open={dialogOpen} onOpenChange={(o) => (o ? null : setState({ kind: "idle" }))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{labels.mail}</DialogTitle>
            <DialogDescription>{state.kind === "preview" && !state.audience.total ? labels.none : labels.consentNote}</DialogDescription>
          </DialogHeader>
          {state.kind === "busy" ? <p className="text-sm text-muted-foreground">{labels.counting}</p> : null}
          {state.kind === "error" ? (
            <p className="text-sm text-destructive" role="status">
              {state.message}
            </p>
          ) : null}
          {state.kind === "preview" ? (
            <div className="grid gap-3 text-sm" aria-live="polite" data-testid="fill-preview">
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                <dt className="font-medium">{labels.total}</dt>
                <dd className="font-semibold tabular-nums" data-testid="fill-total">
                  {state.audience.total}
                </dd>
                {(Object.keys(labels.reasons) as FillReason[]).map((r) => (
                  <div key={r} className="contents text-muted-foreground">
                    <dt>{labels.reasons[r]}</dt>
                    <dd className="tabular-nums">{state.audience.byReason[r]}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setState({ kind: "idle" })}>
                  {labels.cancel}
                </Button>
                {state.audience.total ? (
                  <Button size="sm" onClick={() => void create()} data-testid="fill-create">
                    {labels.create}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
