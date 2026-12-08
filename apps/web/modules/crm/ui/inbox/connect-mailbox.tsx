"use client";
/**
 * "Connect your mailbox" (owner, December 2026): forward the mailbox BEAM already has to the BEAM
 * address, in three steps, with the date of the last received mail as proof that it works.
 */
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input, cn, toast } from "@beam/ui";
import { saveInboxAddress } from "../../inbox/actions";

const PROVIDERS = ["gmail", "outlook", "other"] as const;

export type ConnectMailboxLabels = Record<
  "button" | "title" | "intro" | "close" | "step_address" | "address_hint" | "address_missing" | "save" | "saved" | "error" | "copy" | "copied" | "change" | "step_forward" | "step_test" | "test" | "not_ready" | "not_ready_steps" | "answers",
  string
> & { providers: Record<(typeof PROVIDERS)[number], { name: string; steps: string[] }> };

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 gap-y-2">
      <span aria-hidden="true" className="grid size-6 place-items-center rounded-full bg-primary text-[0.6875rem] font-semibold text-primary-foreground">
        {n}
      </span>
      <div className="grid gap-2">
        <h3 className="text-[0.8125rem] leading-6 font-semibold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

export function ConnectMailbox({
  address,
  canEdit,
  ready,
  lastReceived,
  labels,
  primary = false,
}: {
  address: string;
  canEdit: boolean;
  /** Receiving is switched on for this site (the mail provider can deliver here). */
  ready: boolean;
  lastReceived: string;
  labels: ConnectMailboxLabels;
  primary?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<(typeof PROVIDERS)[number]>("gmail");
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(address);
  const [busy, setBusy] = useState(false);
  const form = canEdit && (editing || !address);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await saveInboxAddress({ address: value }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return void toast.error(labels.error);
    toast.success(labels.saved);
    setEditing(false);
    router.refresh();
  }

  return (
    <>
      <Button type="button" size="sm" variant={primary ? "default" : "outline"} className="h-9" onClick={() => setOpen(true)}>
        {labels.button}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="admin-theme gap-4 sm:max-w-xl" closeLabel={labels.close}>
          <DialogTitle>{labels.title}</DialogTitle>
          <DialogDescription>{labels.intro}</DialogDescription>
          {!ready ? (
            <div role="note" className="grid gap-1 rounded-lg bg-[var(--status-warn-soft)] px-3 py-2.5 text-[0.75rem] text-[var(--status-warn)]">
              <p className="font-semibold">{labels.not_ready}</p>
              {canEdit ? <p className="[overflow-wrap:anywhere]">{labels.not_ready_steps}</p> : null}
            </div>
          ) : null}
          <ol className="grid gap-4">
            <Step n={1} title={labels.step_address}>
              {form ? (
                <form onSubmit={save} className="grid gap-1.5">
                  <div className="flex gap-2">
                    <Input type="email" required value={value} onChange={(e) => setValue(e.target.value)} aria-label={labels.step_address} maxLength={200} />
                    <Button type="submit" disabled={busy}>
                      {labels.save}
                    </Button>
                  </div>
                  <p className="text-[0.75rem] text-muted-foreground">{labels.address_hint}</p>
                </form>
              ) : address ? (
                <div className="flex items-center gap-2 rounded-lg border border-border bg-muted py-1 pr-1 pl-3">
                  <code className="min-w-0 flex-1 truncate text-[0.8125rem]">{address}</code>
                  {canEdit ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
                      {labels.change}
                    </Button>
                  ) : null}
                  <Button type="button" size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(address).then(() => toast.success(labels.copied))}>
                    {labels.copy}
                  </Button>
                </div>
              ) : (
                <p className="text-[0.8125rem] text-muted-foreground">{labels.address_missing}</p>
              )}
            </Step>
            <Step n={2} title={labels.step_forward}>
              <div className="flex w-fit rounded-lg bg-muted p-0.5">
                {PROVIDERS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={provider === p}
                    onClick={() => setProvider(p)}
                    className={cn("h-7 rounded-md px-2.5 text-[0.75rem] font-semibold", provider === p ? "bg-card shadow-[var(--bo-shadow)]" : "text-muted-foreground hover:text-foreground")}
                  >
                    {labels.providers[p].name}
                  </button>
                ))}
              </div>
              <ol key={provider} className="pop-in grid list-decimal gap-1 pl-4 text-[0.8125rem] marker:text-muted-foreground">
                {labels.providers[provider].steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </Step>
            <Step n={3} title={labels.step_test}>
              <p className="text-[0.8125rem]">{labels.test}</p>
              <p className="text-[0.75rem] font-medium text-muted-foreground">{lastReceived}</p>
            </Step>
          </ol>
          <p className="border-t border-border pt-3 text-[0.75rem] text-muted-foreground">{labels.answers}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
