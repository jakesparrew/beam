"use client";
/** "Repeat on other dates": up to 12 start times, each a draft copy in the same series (`repeatEvent`). */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, Input } from "@beam/ui";
import { repeatEvent } from "../actions/sessions";

export type RepeatEventLabels = { trigger: string; title: string; description: string; start: string; add: string; save: string; close: string; done: string; failed: string };

export function RepeatEventDialog({ sessionId, labels }: { sessionId: string; labels: RepeatEventLabels }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [starts, setStarts] = useState<string[]>([""]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  async function save() {
    const picked = starts.filter(Boolean);
    if (!picked.length) return;
    setPending(true);
    setMessage(null);
    try {
      const res = await repeatEvent({ id: sessionId, startsAt: picked });
      if (!res.ok) return setMessage({ error: true, text: labels.failed });
      setMessage({ error: false, text: labels.done.replace("{count}", String(res.data.sessionIds.length)) });
      setStarts([""]);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setMessage(null);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          {labels.trigger}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.title}</DialogTitle>
          <DialogDescription>{labels.description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {starts.map((v, i) => (
            <Input key={i} type="datetime-local" aria-label={`${labels.start} ${i + 1}`} value={v} onChange={(e) => setStarts((s) => s.map((x, j) => (j === i ? e.target.value : x)))} />
          ))}
          {starts.length < 12 ? (
            <div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setStarts((s) => [...s, ""])}>
                + {labels.add}
              </Button>
            </div>
          ) : null}
        </div>
        {message ? (
          <Alert variant={message.error ? "destructive" : "default"} role={message.error ? "alert" : "status"}>
            <AlertDescription>{message.text}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            {labels.close}
          </Button>
          <Button type="button" disabled={pending || !starts.some(Boolean)} onClick={() => void save()}>
            {labels.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
