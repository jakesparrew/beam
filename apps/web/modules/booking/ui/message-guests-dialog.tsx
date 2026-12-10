"use client";
/** "Message the guests": a subject and a text, sent to everyone holding a seat (`messageEventGuests`). */
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, FormField, Input, Textarea } from "@beam/ui";
import { messageEventGuests } from "../actions/event-guests";

const text = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v : "");

export type MessageGuestsLabels = { trigger: string; title: string; description: string; subject: string; body: string; send: string; close: string; sent: string; failed: string };

export function MessageGuestsDialog({ sessionId, labels, triggerClassName }: { sessionId: string; labels: MessageGuestsLabels; triggerClassName?: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setPending(true);
    setError(false);
    try {
      const res = await messageEventGuests({ sessionId, subject: text(f.get("subject")), body: text(f.get("body")) });
      if (res.ok) setDone(labels.sent.replace("{count}", String(res.data.sent)));
      else setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setDone(null);
      }}
    >
      <DialogTrigger asChild>
        {triggerClassName ? (
          <button type="button" className={triggerClassName}>
            {labels.trigger}
          </button>
        ) : (
          <Button type="button" variant="outline">
            {labels.trigger}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.title}</DialogTitle>
          <DialogDescription>{labels.description}</DialogDescription>
        </DialogHeader>
        {done ? (
          <>
            <p role="status" className="text-sm">
              {done}
            </p>
            <DialogFooter>
              <Button type="button" onClick={() => setOpen(false)}>
                {labels.close}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="grid gap-4">
            <FormField label={labels.subject}>
              <Input name="subject" required maxLength={150} />
            </FormField>
            <FormField label={labels.body}>
              <Textarea name="body" required maxLength={5000} rows={7} />
            </FormField>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{labels.failed}</AlertDescription>
              </Alert>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {labels.close}
              </Button>
              <Button type="submit" disabled={pending}>
                {labels.send}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
