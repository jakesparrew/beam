"use client";
/**
 * The one search bar of the back-office (owner, December 2026): from the first letter it shows the
 * clients and companies that match, with the menu pages below, and on a list page the search in
 * that list. Arrow keys and Enter open a result; Enter without a choice shows them all in the
 * list. Ctrl+K (⌘K) or `/` focuses it. On a phone it opens over the header from an icon.
 */
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@beam/ui";
import { useListTarget } from "./list-search";
import { startProgress } from "./nav-progress";

const DEBOUNCE_MS = 120;
const CLIENTS = "/admin/persons";

export type SearchHit = { id: string; href: string; title: string; sub?: string };
export type SearchHits = { persons: SearchHit[]; companies: SearchHit[] };
export type SearchAction = (input: { q: string }) => Promise<{ ok: true; data: SearchHits } | { ok: false; error: unknown }>;
export type TopSearchLabels = Record<"label" | "placeholder" | "open" | "close" | "persons" | "companies" | "pages" | "inList" | "allClients" | "none" | "searching", string>;

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The text with the part staff typed in bold, the start of a word first. */
export function highlight(text: string, q: string): ReactNode {
  const needle = fold(q.trim());
  const hay = fold(text);
  if (!needle || hay.length !== text.length) return text;
  const word = ` ${hay}`.indexOf(` ${needle}`);
  const at = word >= 0 ? word : hay.indexOf(needle);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-transparent font-bold text-[var(--status-gold)]">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

type Option = { key: string; group?: string; title: ReactNode; sub?: string; href?: string; run?: () => void; avatar?: string };
const noSubscribe = () => () => {};
const onMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);
const initials = (name: string) =>
  name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0]!.toUpperCase())
    .join("");

export function TopSearch({ search, pages, labels }: { search: SearchAction; pages: { href: string; label: string; section?: string }[]; labels: TopSearchLabels }) {
  const router = useRouter();
  const pathname = usePathname();
  const list = useListTarget();
  const mac = useSyncExternalStore(noSubscribe, onMac, () => false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<string, SearchHits>());
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ q: string; data: SearchHits } | null>(null);
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [active, setActive] = useState(-1);
  const text = q.trim();

  const focus = () => {
    setMobile(true);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  };
  const close = () => {
    setOpen(false);
    setMobile(false);
    setActive(-1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable);
      const combo = (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing;
      if (!combo && !slash) return;
      e.preventDefault();
      focus();
    };
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.current?.contains(e.target)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, []);

  useEffect(() => {
    if (!text) return;
    let stale = false;
    const known = cache.current.get(text);
    const timer = setTimeout(
      async () => {
        const r = known ? { ok: true as const, data: known } : await search({ q: text }).catch(() => null);
        const data = r?.ok ? r.data : { persons: [], companies: [] };
        if (r?.ok) cache.current.set(text, data);
        if (!stale) setHits({ q: text, data });
      },
      known ? 0 : DEBOUNCE_MS,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text, search]);

  const busy = !!text && hits?.q !== text;
  const go = (href: string) => {
    startProgress(href);
    router.push(href as Route);
    setQ("");
    close();
  };
  const inList = list
    ? () => {
        list.apply(text);
        setQ("");
        close();
      }
    : null;
  const onClients = pathname === CLIENTS;
  const allClients = `${CLIENTS}?q=${encodeURIComponent(text)}`;
  const listOption: Option | null = inList ? { key: "list", title: labels.inList.replace("{q}", text), run: inList } : null;
  const toOptions = (rows: SearchHit[], group: string): Option[] => rows.map((h) => ({ key: h.id, group, title: highlight(h.title, text), ...(h.sub ? { sub: h.sub } : {}), href: h.href, avatar: initials(h.title) }));
  const data = text ? hits?.data : undefined;
  const options: Option[] = text
    ? [
        ...(listOption && !onClients ? [listOption] : []),
        ...toOptions(data?.persons ?? [], labels.persons),
        ...(data?.persons.length && !onClients ? [{ key: "all", title: labels.allClients.replace("{q}", text), href: allClients }] : []),
        ...toOptions(data?.companies ?? [], labels.companies),
        ...pages
          .filter((p) => ` ${fold(p.label)}`.includes(` ${fold(text)}`))
          .slice(0, 4)
          .map((p) => ({ key: p.href, group: labels.pages, title: highlight(p.label, text), ...(p.section && p.section !== p.label ? { sub: p.section } : {}), href: p.href })),
        ...(onClients && listOption && data?.persons.length ? [listOption] : []),
      ]
    : [];
  const shown = open && !!text;
  const choose = (o: Option | undefined) => {
    if (o?.run) o.run();
    else if (o?.href) go(o.href);
    else if (inList) inList();
    else if (text) go(allClients);
  };

  return (
    <>
      <button type="button" onClick={focus} aria-label={labels.open} className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted md:hidden">
        <SearchGlyph />
      </button>
      <div ref={box} role="search" className={cn("w-full max-w-[26rem] shrink md:relative md:block", mobile ? "absolute inset-0 z-10 flex max-w-none items-center gap-2 bg-background px-4 md:max-w-[26rem] md:bg-transparent md:px-0" : "hidden")}>
        <label className="group relative flex flex-1 items-center">
          <span className="sr-only">{labels.label}</span>
          <SearchGlyph className="pointer-events-none absolute left-3 text-muted-foreground" />
          <input
            ref={input}
            type="search"
            role="combobox"
            aria-expanded={shown}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined}
            aria-keyshortcuts="Control+K Meta+K /"
            value={q}
            placeholder={list?.placeholder ?? labels.placeholder}
            autoComplete="off"
            spellCheck={false}
            maxLength={100}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                if (!options.length) return;
                e.preventDefault();
                setOpen(true);
                setActive((i) => (e.key === "ArrowDown" ? (i + 1) % options.length : i <= 0 ? options.length - 1 : i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(active >= 0 ? options[active] : undefined);
              } else if (e.key === "Escape") {
                if (!q) input.current?.blur();
                setQ("");
                close();
              }
            }}
            className="h-9 w-full rounded-lg border border-border bg-[var(--bo-canvas)]/60 pr-16 pl-9 text-[0.8125rem] text-foreground transition-colors placeholder:text-muted-foreground hover:border-input focus:border-[#b5852f] focus:bg-card focus:ring-[3px] focus:ring-[#c9973a]/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          <kbd aria-hidden="true" className="pointer-events-none absolute right-2 hidden rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[0.6875rem] font-medium text-muted-foreground group-focus-within:invisible md:block">
            {mac ? "⌘K" : "Ctrl K"}
          </kbd>
        </label>
        <button type="button" onClick={close} className="text-[0.8125rem] font-semibold text-muted-foreground md:hidden">
          {labels.close}
        </button>
        {shown ? (
          <div className="pop-in absolute inset-x-2 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-border bg-card shadow-lg md:inset-x-0">
            <div aria-hidden="true" className={cn("h-0.5", busy && "shimmer bg-[var(--status-gold-soft)]")} />
            <ul id={`${id}-list`} role="listbox" aria-label={labels.label} className="grid max-h-[min(30rem,70dvh)] gap-px overflow-y-auto p-1.5 pt-1 [scrollbar-width:thin]">
              {options.map((o, i) => {
                const heading = o.group && o.group !== options[i - 1]?.group ? o.group : null;
                const body = (
                  <>
                    {o.avatar ? (
                      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[0.6875rem] font-semibold text-muted-foreground">
                        {o.avatar}
                      </span>
                    ) : null}
                    <span className="grid min-w-0 leading-tight">
                      <span className={cn("truncate text-[0.8125rem]", o.avatar ? "font-medium" : "font-semibold")}>{o.title}</span>
                      {o.sub ? <span className="truncate text-[0.75rem] text-muted-foreground">{o.sub}</span> : null}
                    </span>
                  </>
                );
                const row = cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left", i === active && "bg-[var(--bo-row-hover)]");
                return (
                  <li key={`${o.group ?? ""}:${o.key}`} id={`${id}-${i}`} className={cn(i > 0 && o.key === "list" && "mt-1 border-t border-border pt-1")} role="option" aria-selected={i === active} onPointerMove={() => setActive(i)}>
                    {heading ? <span className="block px-2 pt-2 pb-1 text-[0.6875rem] font-semibold text-muted-foreground">{heading}</span> : null}
                    {o.href ? (
                      <Link
                        href={o.href as Route}
                        tabIndex={-1}
                        prefetch={false}
                        className={row}
                        onClick={() => {
                          setQ("");
                          close();
                        }}
                      >
                        {body}
                      </Link>
                    ) : (
                      <button type="button" tabIndex={-1} className={row} onClick={o.run}>
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {!data?.persons.length && !data?.companies.length ? (
              <p role="status" className="px-3.5 pb-3 text-[0.8125rem] text-muted-foreground">
                {busy ? labels.searching : labels.none.replace("{q}", text)}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

function SearchGlyph({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={cn("size-4", className)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
