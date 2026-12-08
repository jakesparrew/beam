"use client";
/** The buttons of the booking card: attendance, and sending the confirmation or the reminder now. */
import { useState, type ReactNode } from "react";
import { Button, toast } from "@beam/ui";
import { checkIn, markNoShow, revertNoShow, sendBookingMail, undoCheckIn } from "../actions/attendance";
import type { AttendeeListLabels, AttendeeRowView } from "./attendee-list";
import { NotesCell } from "./attendee-list";
import { useBookingRefresh } from "./booking-refresh";

type Result = { ok: true } | { ok: false; error: { code: string; message: string } };

function useRun(errors: Record<string, string>) {
  const refresh = useBookingRefresh();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<Result>, done?: string) => {
    setBusy(true);
    try {
      const r = await fn();
      if (!r.ok) return void toast.error(errors[r.error.message] ?? errors[r.error.code] ?? errors.internal ?? r.error.code);
      if (done) toast.success(done);
      refresh();
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function AttendanceButtons({ row, labels }: { row: AttendeeRowView; labels: AttendeeListLabels }) {
  const { busy, run } = useRun(labels.errors);
  const input = { bookingId: row.bookingId };
  const buttons: [boolean, string, () => Promise<Result>, "default" | "outline"][] = [
    [row.canCheckIn, labels.checkIn, () => checkIn(input), "default"],
    [row.canUndo, labels.undo, () => undoCheckIn(input), "outline"],
    [row.canMarkNoShow, labels.markNoShow, () => markNoShow(input), "outline"],
    [row.canRevertNoShow, labels.revertNoShow, () => revertNoShow(input), "outline"],
  ];
  return (
    <>
      {buttons.map(([show, label, fn, variant]) =>
        show ? (
          <Button key={label} type="button" size="sm" variant={variant} disabled={busy} onClick={() => void run(fn)}>
            {label}
          </Button>
        ) : null,
      )}
    </>
  );
}

export function SendMailButton({ bookingId, mail, done, errors, children }: { bookingId: string; mail: "confirmation" | "reminder"; done: string; errors: Record<string, string>; children: ReactNode }) {
  const { busy, run } = useRun(errors);
  return (
    <Button type="button" size="sm" variant="outline" disabled={busy} data-testid={`send-${mail}`} onClick={() => void run(() => sendBookingMail({ bookingId, mail }), done)}>
      {children}
    </Button>
  );
}

export function CardNotes({ row, labels, canWrite }: { row: AttendeeRowView; labels: AttendeeListLabels; canWrite: boolean }) {
  // Keyed on the text: a reload after saving shows the stored note.
  return <NotesCell key={row.notes ?? ""} row={row} labels={labels} canWrite={canWrite} onError={(e) => (e ? toast.error(e) : undefined)} />;
}
