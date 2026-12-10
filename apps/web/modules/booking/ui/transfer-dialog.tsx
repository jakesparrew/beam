"use client";
/** Staff "Pass the ticket on": the new holder's name and email (`transferBooking`); the page shows the seat's new holder after. */
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, FormField, Input } from "@beam/ui";
import { transferBooking } from "../actions/transfer";

export type TransferLabels = { trigger: string; title: string; description: string; firstName: string; lastName: string; email: string; confirm: string; close: string; errors: Record<string, string> };

export function TransferDialog({ bookingId, labels }: { bookingId: string; labels: TransferLabels }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const v = (k: string) => {
      const x = f.get(k);
      return typeof x === "string" ? x : "";
    };
    setPending(true);
    setError(null);
    try {
      const res = await transferBooking({ bookingId, firstName: v("firstName"), lastName: v("lastName"), email: v("email") });
      if (!res.ok) return setError(labels.errors[res.error.message] ?? labels.errors.generic ?? res.error.message);
      setOpen(false);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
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
        <form onSubmit={(e) => void submit(e)} className="grid gap-4 sm:grid-cols-2">
          <FormField label={labels.firstName}>
            <Input name="firstName" required maxLength={100} />
          </FormField>
          <FormField label={labels.lastName}>
            <Input name="lastName" required maxLength={100} />
          </FormField>
          <div className="sm:col-span-2">
            <FormField label={labels.email}>
              <Input name="email" type="email" required maxLength={254} />
            </FormField>
          </div>
          {error ? (
            <Alert variant="destructive" className="sm:col-span-2">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {labels.close}
            </Button>
            <Button type="submit" disabled={pending}>
              {labels.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
