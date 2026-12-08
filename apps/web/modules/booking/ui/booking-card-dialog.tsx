"use client";
/**
 * The booking pop-up of the whole back-office (owner, December 2026), mounted once in the admin
 * layout: a plain click on any link to a booking, a day, a time of the weekly planning, an email or
 * a client's card (`/admin/persons/<id>?card`) opens that card, with everything staff can do with it, on top of the page they are on. A card
 * opened from another card has a way back. The links stay real links: a new tab, or a click before
 * this has loaded, opens the page.
 */
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle, NavIcon, Skeleton } from "@beam/ui";
import { CardPopup } from "./booking-refresh";

type Loaded = { ok: true; data: ReactNode } | { ok: false; error: unknown };
/**
 * The server actions that render the cards. The admin layout imports them and passes them in: Next
 * can only show the client components inside a card when the page's own server code reaches them.
 */
export type CardLoaders = {
  booking: (input: { bookingId: string }) => Promise<Loaded>;
  day: (input: { onDate: string | null }) => Promise<Loaded>;
  series: (input: { id?: string; weekday?: number | null }) => Promise<Loaded>;
  message: (input: { messageId: string }) => Promise<Loaded>;
  person: (input: { personId: string }) => Promise<Loaded>;
};
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DAY_PAGE = "/admin/sessions/day/";

const CARDS: ReadonlyArray<[RegExp, (m: RegExpExecArray, load: CardLoaders) => Promise<Loaded>]> = [
  [new RegExp(`^/admin/bookings/(${UUID})$`, "i"), (m, load) => load.booking({ bookingId: m[1]! })],
  // With a query (`?view=list`) the link means the day's own page.
  [/^\/admin\/sessions\/day\/(\d{4}-\d{2}-\d{2})$/, (m, load) => load.day({ onDate: m[1]! })],
  [/^\/admin\/sessions\/exceptions\?close$/, (_, load) => load.day({ onDate: null })],
  [new RegExp(`^/admin/sessions/templates/(${UUID})$`, "i"), (m, load) => load.series({ id: m[1]! })],
  [/^\/admin\/sessions\/templates\/new(?:\?day=([1-7]))?$/, (m, load) => load.series({ weekday: m[1] ? Number(m[1]) : null })],
  [new RegExp(`^/admin/email/messages/(${UUID})$`, "i"), (m, load) => load.message({ messageId: m[1]! })],
  [new RegExp(`^/admin/persons/(${UUID})\\?card=?$`, "i"), (m, load) => load.person({ personId: m[1]! })],
];

const cardOf = (path: string): ((load: CardLoaders) => Promise<Loaded>) | null => {
  for (const [pattern, card] of CARDS) {
    const m = pattern.exec(path);
    if (m) return (load) => card(m, load);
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

export function BookingCardHost({ loaders, labels }: { loaders: CardLoaders; labels: { title: string; close: string; back: string; error: string } }) {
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
    const r = await fetchCard(loaders).catch(() => null);
    if (current.current !== path) return;
    if (r?.ok) setCard(r.data);
    else setFailed(true);
  }, [loaders]);

  const show = useCallback((o: boolean) => {
    setOpen(o);
    if (!o) current.current = null;
  }, []);

  useEffect(() => {
    // First of all, on the window: `next/link` and the loading bar leave a prevented click alone.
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
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, [load]);

  const popup = useMemo(() => ({ reload: (path?: string) => void load(path), close: () => show(false) }), [load, show]);

  return (
    <Dialog open={open && openedOn === pathname} onOpenChange={show}>
      <DialogContent className="admin-theme transition-[max-width] duration-200 sm:max-w-2xl has-[[data-testid=series-form]_details[open]]:lg:max-w-5xl" closeLabel={labels.close} aria-describedby={undefined}>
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
