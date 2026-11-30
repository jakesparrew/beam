"use client";
/**
 * The buttons of the Claude connector: Allow and Deny on the consent screen, Disconnect in the
 * connection lists. Strings arrive as props from the `platform.connector` catalogue.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, AlertDescription, Button } from "@beam/ui";
import { approveConnection, denyConnection, revokeConnection } from "../actions";

export type ConsentLabels = { allow: string; deny: string; working: string; failed: string };

/**
 * Both answers are Server Actions (same-origin POSTs, so another site cannot answer for the
 * staff member). The browser then leaves for the client's redirect URI by navigation: the page's
 * CSP `form-action` would block a form post that ends on another origin.
 */
export function ConsentForm({ params, labels }: { params: Record<string, string>; labels: ConsentLabels }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function answer(act: typeof approveConnection) {
    setPending(true);
    setFailed(false);
    const result = await act(params);
    if (result.ok) {
      window.location.assign(result.data.redirectTo);
      return;
    }
    setPending(false);
    setFailed(true);
  }

  return (
    <div className="grid gap-3">
      {failed ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{labels.failed}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="button" disabled={pending} onClick={() => void answer(approveConnection)}>
        {pending ? labels.working : labels.allow}
      </Button>
      <Button type="button" variant="outline" disabled={pending} onClick={() => void answer(denyConnection)}>
        {labels.deny}
      </Button>
    </div>
  );
}

export function RevokeConnectionButton({ grantId, label }: { grantId: string; label: string }) {
  const router = useRouter();
  return (
    <Button type="button" size="sm" variant="outline" onClick={() => void (async () => (await revokeConnection({ grantId })).ok && router.refresh())()}>
      {label}
    </Button>
  );
}
