"use client";
/**
 * The new-booking pop-up of the whole back-office, mounted once in the admin layout: a plain click
 * on any link to `/admin/bookings/new` (with its `personId` or `sessionId`) opens the booking on top
 * of the page staff are on. The links stay real links: a new tab, or a click before this has
 * loaded, opens the page.
 */
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@beam/ui";
import { BookingFlow } from "./booking-flow";
import type { BookingFlowLabels } from "./booking-flow-labels";

const PAGE = "/admin/bookings/new";

/** The `personId` and `sessionId` of a click that should open the pop-up, else null. */
export function bookingClick(e: MouseEvent): { personId?: string; sessionId?: string } | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || (link.target && link.target !== "_self")) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname !== PAGE) return null;
  const personId = url.searchParams.get("personId");
  const sessionId = url.searchParams.get("sessionId");
  return { ...(personId ? { personId } : {}), ...(sessionId ? { sessionId } : {}) };
}

export function BookingDialogHost({ labels, ...flow }: { canOverride: boolean; canAddClient: boolean; locale: string; labels: BookingFlowLabels }) {
  const onPage = usePathname() === PAGE;
  const [start, setStart] = useState<{ personId?: string; sessionId?: string }>({});
  const [run, setRun] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (onPage) return;
    // In the capture phase: `next/link` leaves a click alone that is already prevented.
    const onClick = (e: MouseEvent) => {
      const hit = bookingClick(e);
      if (!hit) return;
      e.preventDefault();
      setStart(hit);
      setRun((n) => n + 1);
      setOpen(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [onPage]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* A click beside the pop-up does not throw away a half-made booking; Escape and the cross do close it. */}
      <DialogContent className="admin-theme gap-5 sm:max-w-2xl" closeLabel={labels.close} aria-describedby={undefined} onInteractOutside={(e) => e.preventDefault()}>
        <DialogTitle>{labels.title}</DialogTitle>
        <BookingFlow key={run} {...flow} {...start} labels={labels} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
