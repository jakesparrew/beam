"use client";
/**
 * The recipients of `/admin/campaigns/[id]/recipients` (email spec rule 28, section 5): name,
 * masked email (unmasked with `persons.read`), locale and what happened to the mail (delivered,
 * opened, bounced) or why there is none; remove a
 * `planned` recipient and restore a removed one while the campaign is `scheduled` or `paused`
 * (`campaigns.send`).
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, AlertDescription, Button, StatusPill, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@beam/ui";
import { removeRecipient, restoreRecipient } from "../../actions";
import { clab, type CampaignLabels } from "./CampaignStepper";

export type RecipientRow = { id: string; personId: string; name: string; email: string | null; locale: string; status: string; chunkNo: number; messageStatus: string | null };

/** A mail that went out and did not arrive, or was not wanted. */
const BAD = new Set(["bounced", "complained", "failed"]);

export function RecipientsTable(props: { campaignId: string; rows: readonly RecipientRow[]; canEdit: boolean; localeNames: Readonly<Record<string, string>>; labels: CampaignLabels; messageLabels: CampaignLabels; canOpen: boolean }) {
  const { labels } = props;
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function edit(personId: string, mode: "remove" | "restore") {
    setBusy(personId);
    setError(null);
    const call = mode === "remove" ? removeRecipient : restoreRecipient;
    const result = await call({ campaignId: props.campaignId, personId });
    setBusy(null);
    if (result.ok) router.refresh();
    else setError(labels[`errors.${result.error.code === "forbidden" ? "forbidden" : result.error.message}`] ?? clab(labels, "errors.generic"));
  }

  return (
    <div className="grid gap-3">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Table data-testid="recipients-table">
        <TableHeader>
          <TableRow>
            <TableHead>{clab(labels, "col_name")}</TableHead>
            <TableHead>{clab(labels, "col_email")}</TableHead>
            <TableHead>{clab(labels, "col_locale")}</TableHead>
            <TableHead>{clab(labels, "col_status")}</TableHead>
            {props.canEdit ? <TableHead>{clab(labels, "col_actions")}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.rows.map((r) => (
            <TableRow key={r.id} data-person-id={r.personId} data-status={r.status}>
              <TableCell className="font-semibold">
                {props.canOpen && r.name ? (
                  <Link href={`/admin/persons/${r.personId}`} className="hover:underline">
                    {r.name}
                  </Link>
                ) : (
                  r.name || "–"
                )}
              </TableCell>
              <TableCell>{r.email ?? "–"}</TableCell>
              <TableCell>{props.localeNames[r.locale] ?? r.locale}</TableCell>
              <TableCell>
                <StatusPill tone={r.messageStatus && BAD.has(r.messageStatus) ? "bad" : r.status === "sent" ? "ok" : r.status === "planned" ? "info" : "muted"}>{r.messageStatus ? (props.messageLabels[`status_${r.messageStatus}`] ?? clab(labels, `recipient_${r.status}`)) : clab(labels, `recipient_${r.status}`)}</StatusPill>
              </TableCell>
              {props.canEdit ? (
                <TableCell>
                  {r.status === "planned" ? (
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void edit(r.personId, "remove")} data-testid="recipient-remove">
                      {clab(labels, "remove")}
                    </Button>
                  ) : r.status === "removed" ? (
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void edit(r.personId, "restore")} data-testid="recipient-restore">
                      {clab(labels, "restore")}
                    </Button>
                  ) : null}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
