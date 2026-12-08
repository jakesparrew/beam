"use client";
/**
 * The booking pop-up of the whole back-office (owner, December 2026), mounted once in the admin
 * layout: a plain click on any link to a booking, a day, a time of the weekly planning or an email
 * opens that card, with everything staff can do with it, on top of the page they are on. A card
 * opened from another card has a way back. The links stay real links: a new tab, or a click before
 * this has loaded, opens the page.
 */
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle, NavIcon, Skeleton } from "@beam/ui";
import { loadBookingCard, loadDayCard, loadSeriesCard } from "../actions/card";
import { CardPopup } from "./booking-refresh";

type Loaded = { ok: true; data: ReactNode } | { ok: false; error: unknown };
/** The email module's card: the layout passes its action, a module does not import another's. */
type LoadMessage = (input: { messageId: string }) => Promise<Loaded>;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DAY_PAGE = "/admin/sessions/day/";

const CARDS: ReadonlyArray<[RegExp, (m: RegExpExecArray, loadMessage: LoadMessage) => Promise<Loaded>]> = [
  [new RegExp(`^/admin/bookings/(${UUID})$`, "i"), (m) => loadBookingCard({ bookingId: m[1]! })],
  // With a query (`?view=list`) the link means the day's own page.
  [/^\/admin\/sessions\/day\/(\d{4}-\d{2}-\d{2})$/, (m) => loadDayCard({ onDate: m[1]! })],
  [/^\/admin\/sessions\/exceptions\?close$/, () => loadDayCard({ onDate: null })],
  [new RegExp(`^/admin/sessions/templates/(${UUID})$`, "i"), (m) => loadSeriesCard({ id: m[1]! })],
  [/^\/admin\/sessions\/templates\/new(?:\?day=([1-7]))?$/, (m) => loadSeriesCard({ weekday: m[1] ? Number(m[1]) : null })],
  [new RegExp(`^/admin/email/messages/(${UUID})$`, "i"), (m, loadMessage) => loadMessage({ messageId: m[1]! })],
];

const cardOf = (path: string): ((loadMessage: LoadMessage) => Promise<Loaded>) | null => {
  for (const [pattern, load] of CARDS) {
    const m = pattern.exec(path);
    if (m) return (loadMessage) => load(m, loadMessage);
  }
  return null;
};

/** The address of the card a click should open in the pop-up, else null. */
export function cardClick(e: MouseEvent): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || (link.target && link.target !== "_self")) return null;
  const url = new URL(link.href, window.location.href);
  const path = url.pathname + url.search;
  // On a day's own page the arrows go to the next day's page.
  if (url.origin !== window.location.origin || (path.startsWith(DAY_PAGE) && window.location.pathname.startsWith(DAY_PAGE))) return null;
  return cardOf(path) ? path : null;
}

export function BookingCardHost({ loadMessage, labels }: { loadMessage: LoadMessage; labels: { title: string; close: string; back: string; error: string } }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // The page the pop-up was opened on: a link inside it that leaves the page closes it.
  const [openedOn, setOpenedOn] = useState(pathname);
  const [card, setCard] = useState<ReactNode>(null);
  const [failed, setFailed] = useState(false);
  const current = useRef<string | null>(null);
  // The cards this one was opened from.
  const [trail, setTrail] = useState<readonly string[]>([]);

  const load = useCallback(async (next?: string) => {
    const path = next ?? current.current;
    const fetchCard = path ? cardOf(path) : null;
    if (!path || !fetchCard) return;
    const isOther = path !== current.current;
    current.current = path;
    setFailed(false);
    // The same card stays on screen while it reloads.
    if (isOther) setCard(null);
    const r = await fetchCard(loadMessage).catch(() => null);
    if (current.current !== path) return;
    if (r?.ok) setCard(r.data);
    else setFailed(true);
  }, [loadMessage]);

  const show = useCallback((o: boolean) => {
    setOpen(o);
    if (!o) current.current = null;
  }, []);

  useEffect(() => {
    // In the capture phase: `next/link` leaves a click alone that is already prevented.
    const onClick = (e: MouseEvent) => {
      const path = cardClick(e);
      if (!path) return;
      e.preventDefault();
      const from = current.current;
      setTrail((t) => (from && from !== path ? [...t, from] : from ? t : []));
      setOpenedOn(window.location.pathname);
      setOpen(true);
      void load(path);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [load]);

  const popup = useMemo(() => ({ reload: (path?: string) => void load(path), close: () => show(false) }), [load, show]);

  return (
    <Dialog open={open && openedOn === pathname} onOpenChange={show}>
      <DialogContent className="admin-theme sm:max-w-2xl" closeLabel={labels.close} aria-describedby={undefined}>
        <DialogTitle className="sr-only">{labels.title}</DialogTitle>
        {trail.length ? (
          <button
            type="button"
            className="flex w-fit items-center gap-1 text-[0.8125rem] font-semibold text-muted-foreground hover:text-foreground"
            onClick={() => {
              setTrail(trail.slice(0, -1));
              void load(trail.at(-1));
            }}
          >
            <NavIcon icon="chevron-right" className="size-4 rotate-180" />
            {labels.back}
          </button>
        ) : null}
        <CardPopup.Provider value={popup}>
          {failed ? (
            <p role="alert" className="py-6 text-center text-[0.8125rem] text-[var(--status-bad)]">
              {labels.error}
            </p>
          ) : (
            (card ?? (
              <div aria-busy="true" className="grid gap-4">
                <div className="flex gap-4">
                  <Skeleton className="size-16 rounded-xl" />
                  <div className="grid flex-1 content-center gap-2">
                    <Skeleton className="h-5 w-48" />
                    <Skeleton className="h-4 w-64 max-w-full" />
                  </div>
                </div>
                <Skeleton className="h-9 w-80 max-w-full" />
                <Skeleton className="h-40 w-full rounded-xl" />
              </div>
            ))
          )}
        </CardPopup.Provider>
      </DialogContent>
    </Dialog>
  );
}
