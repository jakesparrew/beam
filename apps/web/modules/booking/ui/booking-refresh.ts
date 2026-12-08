"use client";
/**
 * After a change on a card (a booking, a day, a weekly time): refreshes the page and, inside the
 * pop-up, the card too. A moved booking gets a new id, which the pop-up then shows.
 */
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { createContext, useContext } from "react";

/** Set inside the pop-up: loads the card again (or another one, by its address) and closes it. */
export const CardPopup = createContext<{ reload: (path?: string) => void; close: () => void } | null>(null);

export function useBookingRefresh(): (bookingId?: string) => void {
  const router = useRouter();
  const popup = useContext(CardPopup);
  return (bookingId) => {
    popup?.reload(bookingId ? `/admin/bookings/${bookingId}` : undefined);
    router.refresh();
  };
}

/** A form that is finished: closes the pop-up or, on the card's own page, goes to `page`. */
export function useCardDone(page: Route): () => void {
  const router = useRouter();
  const popup = useContext(CardPopup);
  return () => {
    if (popup) popup.close();
    else router.push(page);
    router.refresh();
  };
}
