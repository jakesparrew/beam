"use client";
/** "Fetch now" on the Results tab: reads WebinarGeek again; the people's details follow a moment later. */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@beam/ui";
import { syncWebinarResults } from "../actions";

export function SyncResultsButton({ sessionId, labels }: { sessionId: string; labels: { sync: string; syncing: string; failed: string } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const run = () =>
    start(async () => {
      const res = await syncWebinarResults({ sessionId }).catch(() => ({ ok: false as const }));
      setFailed(!res.ok);
      // The details are fetched right after the answer (one call per person).
      if (res.ok) await new Promise((done) => setTimeout(done, 2500));
      router.refresh();
    });
  return (
    <span className="flex items-center gap-2">
      {failed ? (
        <span role="alert" className="text-[0.75rem] text-[var(--status-bad)]">
          {labels.failed}
        </span>
      ) : null}
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={run} data-testid="sync-results">
        {pending ? labels.syncing : labels.sync}
      </Button>
    </span>
  );
}
