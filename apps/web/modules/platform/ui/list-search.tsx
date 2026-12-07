"use client";
/**
 * One search bar per page (owner, December 2026): a list has no search field of its own. It hands
 * its search to the bar at the top, which then searches this list, and shows the active search as
 * a removable chip. The hidden field keeps the text in the list's filter form.
 */
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { filterHref } from "./auto-filter";
import { startProgress } from "./nav-progress";

export type ListTarget = { placeholder: string; apply: (q: string) => void };

let current: ListTarget | null = null;
const subscribers = new Set<() => void>();
function set(next: ListTarget | null) {
  current = next;
  for (const fn of subscribers) fn();
}

/** The list on the page that the top bar can search, or null. */
export function useListTarget(): ListTarget | null {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => void subscribers.delete(fn);
    },
    () => current,
    () => null,
  );
}

export function ListSearch({ name = "q", placeholder, defaultValue = "", removeLabel }: { name?: string; placeholder: string; defaultValue?: string | undefined; removeLabel: string }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const apply = useRef((q: string) => {
    const form = input.current?.form;
    if (!form || !input.current) return;
    input.current.value = q;
    const href = filterHref(form);
    startProgress(href);
    router.push(href as Route, { scroll: false });
  });
  useEffect(() => {
    const target: ListTarget = { placeholder, apply: (q) => apply.current(q) };
    set(target);
    return () => {
      if (current === target) set(null);
    };
  }, [placeholder]);
  return (
    <>
      <input key={defaultValue} ref={input} type="hidden" name={name} defaultValue={defaultValue} data-list-search="" />
      {defaultValue ? (
        <button type="button" onClick={() => apply.current("")} className="inline-flex h-7 max-w-56 items-center gap-1.5 rounded-full bg-[var(--bo-navy)] pr-2 pl-2.5 text-[0.75rem] font-medium text-white hover:opacity-90" data-applied-filter="search">
          <span className="truncate">“{defaultValue}”</span>
          <span aria-hidden="true">×</span>
          <span className="sr-only">{removeLabel}</span>
        </button>
      ) : null}
    </>
  );
}
