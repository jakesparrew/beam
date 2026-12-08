"use client";

/** Carries out one step of the deep analysis: start a journey, add a tag or create a task. */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { applyAdvice } from "../../actions";

export function ApplyStep({ actionId, index, label }: { actionId: string; index: number; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await applyAdvice({ actionId, index });
            if (!r.ok) setError(r.error.message);
            router.refresh();
          })
        }
        className="site-gold rounded-full px-4 py-1.5 text-xs font-semibold text-[#212842] disabled:opacity-50"
      >
        {label}
      </button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
