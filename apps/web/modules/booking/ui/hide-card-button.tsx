"use client";
/** Staff: take a guest's networking card off every list, or put it back (`hideNetworkingCard`). */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@beam/ui";
import { hideNetworkingCard } from "../actions/networking";

export function HideCardButton({ personId, hidden, labels }: { personId: string; hidden: boolean; labels: { hide: string; show: string } }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void hideNetworkingCard({ personId, hidden: !hidden })
          .then((res) => res.ok && router.refresh())
          .finally(() => setBusy(false));
      }}
    >
      {hidden ? labels.show : labels.hide}
    </Button>
  );
}
