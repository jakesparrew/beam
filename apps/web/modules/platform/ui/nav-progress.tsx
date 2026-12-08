"use client";
/**
 * The thin bar at the top of the back-office that starts the moment staff click something that
 * opens a page and fills up when the page is there (owner, December 2026). It also opens the
 * sidebar's plain links as client transitions, so the menu no longer reloads the whole app.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Route } from "next";
import { useEffect, useSyncExternalStore } from "react";
import { cn } from "@beam/ui";

/** A click that never led to a new address (a failed request) stops the bar after this. */
const GIVE_UP_MS = 60_000;

let loading = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const subscribers = new Set<() => void>();
const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => void subscribers.delete(fn);
};
function set(next: boolean) {
  clearTimeout(timer);
  if (next) timer = setTimeout(() => set(false), GIVE_UP_MS);
  if (loading === next) return;
  loading = next;
  for (const fn of subscribers) fn();
}

/** Starts the bar, unless `href` is the page staff are already on. */
export function startProgress(href: string) {
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
  set(true);
}

/** The internal back-office link of a plain click that opens another page in this tab, else null. */
export function pageLink(e: MouseEvent): HTMLAnchorElement | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin || !/^\/admin(\/|$)/.test(url.pathname)) return null;
  // These links open a pop-up on the page itself (the booking and mail dialogs).
  if (url.pathname === "/admin/bookings/new" || url.searchParams.has("mail")) return null;
  return link;
}

export function NavProgress() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const on = useSyncExternalStore(subscribe, () => loading, () => false);

  useEffect(() => set(false), [pathname, search]);
  // On a wide screen the page scrolls inside `main`, which the router does not move back up.
  useEffect(() => {
    document.getElementById("main-content")?.scrollTo?.(0, 0);
  }, [pathname]);

  useEffect(() => {
    const onCapture = (e: MouseEvent) => {
      // A click that opens a pop-up is prevented before it gets here (`BookingCardHost`).
      const link = e.defaultPrevented ? null : pageLink(e);
      if (link) startProgress(link.href);
    };
    const onClick = (e: MouseEvent) => {
      const link = e.defaultPrevented ? null : pageLink(e);
      if (!link?.hasAttribute("data-nav-key")) return;
      e.preventDefault();
      const url = new URL(link.href);
      router.push(`${url.pathname}${url.search}` as Route);
    };
    const onShow = () => set(false);
    document.addEventListener("click", onCapture, true);
    window.addEventListener("click", onClick);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("click", onCapture, true);
      window.removeEventListener("click", onClick);
      window.removeEventListener("pageshow", onShow);
    };
  }, [router]);

  return (
    <div
      aria-hidden="true"
      data-slot="nav-progress"
      data-loading={on || undefined}
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px] origin-left bg-gradient-to-r from-[#c9973a] via-[#f0cf8a] to-[#c9973a]",
        on ? "nav-progress" : "opacity-0 transition-[opacity,transform] duration-300",
      )}
    />
  );
}
