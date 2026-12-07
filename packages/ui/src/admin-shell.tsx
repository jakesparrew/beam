"use client";

import { ChevronRightIcon, ChevronsUpDownIcon, LifeBuoyIcon, LogOutIcon, MenuIcon, SearchIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { StatusPill } from "./back-office";
import { cn } from "./cn";
import { Avatar, AvatarFallback } from "./components/avatar";
import { Button } from "./components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./components/dropdown-menu";
import { NavIcon } from "./components/nav-icon";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./components/sheet";
import { Toaster } from "./components/sonner";

/** One navigation entry; `icon` is a lucide name from a module's `nav.ts` or an element. */
export type NavItem = {
  key: string;
  href: string;
  label: string;
  icon?: string | ReactNode;
  /** A count shown muted on the right of the entry (and read as "(n)"). */
  badge?: number;
  /** Greyed out and not clickable; the text is its tooltip ("Coming soon"). */
  disabled?: string;
};

/** A labelled group of navigation entries (the app filters them by permission). */
export type NavSection = {
  key: string;
  label: string;
  items: NavItem[];
  /** Rendered as a closed `<details>` group that opens when it holds the current page. */
  collapsible?: boolean;
  /**
   * A top-level menu entry: the row links here (with `icon`) and its `items` fold out below it,
   * opened while one of them (or the row itself) holds the current page.
   */
  href?: string;
  icon?: string | ReactNode;
  /** Small uppercase heading shown above this entry when it differs from the previous entry's. */
  group?: string;
  /** "bottom": listed with Help above the user card instead of in the main list (Settings). */
  placement?: "bottom";
};

export type AdminShellUser = {
  name: string;
  email?: string;
  /** Role name in the user's locale, shown in the user menu. */
  roleLabel?: string;
  /** Shows the tester badge (`users.is_tester`). */
  isTester?: boolean;
};

export type AdminShellLabels = {
  /** Skip link, for example "Skip to content". */
  skipToContent: string;
  /** Accessible name of the sidebar navigation, for example "Main navigation". */
  navigation: string;
  /** Mobile menu button, for example "Open menu". */
  openNavigation: string;
  /** Mobile menu close button, for example "Close menu". */
  closeNavigation: string;
  /** Accessible name of the user menu button, for example "Account menu". */
  userMenu: string;
  reportProblem: string;
  signOut: string;
  /** Tester badge text, for example "Tester". */
  tester?: string;
  /** Product name in the header, for example "BEAM". */
  brand: string;
  /** The Help link above the user card (with `helpHref`). */
  help?: string;
};

/** The search field of the top bar: a GET form to `action` (`?q=`); Ctrl+K or âŒ˜K focuses it. */
export type AdminShellSearch = { action: string; name?: string; label: string; placeholder: string };

export type AdminShellProps = {
  nav: NavSection[];
  user: AdminShellUser;
  /** Go-live or environment banner above the page. */
  banner?: ReactNode;
  userMenu: { onReportProblem: () => void; signOutHref: string };
  labels: AdminShellLabels;
  /** Current pathname, to mark the active entry with `aria-current="page"`. */
  currentPath?: string;
  /** Extra content on the right of the top bar (for example the language switch). */
  headerSlot?: ReactNode;
  /** Logo image for the sidebar (dark artwork on the light canvas); the brand text otherwise. */
  logoSrc?: string;
  search?: AdminShellSearch;
  /** Where "Help" in the sidebar leads (`labels.help`). */
  helpHref?: string;
  children: ReactNode;
};

const MAIN_ID = "main-content";

function isActive(href: string, currentPath?: string): boolean {
  if (!currentPath) return false;
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

/** The one href that wins across the whole menu: the longest that matches the current path. */
function bestMatch(nav: NavSection[], currentPath?: string): string | undefined {
  const hrefs = nav.flatMap((s) => [...(s.href ? [s.href] : []), ...s.items.map((i) => i.href)]);
  return hrefs.filter((h) => isActive(h, currentPath)).sort((a, b) => b.length - a.length)[0];
}

/** "Section / Page" of the current path, for the top bar. */
function crumbsFor(nav: NavSection[], currentPath?: string): string[] {
  const best = bestMatch(nav, currentPath);
  if (!best) return [];
  for (const s of nav) {
    const item = s.items.find((i) => i.href === best);
    if (item) return item.label === s.label ? [s.label] : [s.label, item.label];
    if (s.href === best) return [s.label];
  }
  return [];
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

const ROW =
  "flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-[0.84375rem] font-medium text-sidebar-foreground transition-colors hover:bg-black/[0.04] hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sidebar-ring";
const ROW_ACTIVE = "bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent";
const ICON = "grid size-[1.125rem] shrink-0 place-items-center [&_svg]:size-[1.125rem] [&_svg]:stroke-[1.75]";

function NavBadge({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <>
      <span aria-hidden="true" className="ml-auto pl-2 text-[0.75rem] font-medium text-muted-foreground tabular-nums">
        {n}
      </span>
      {" "}
      <span className="sr-only">({n})</span>
    </>
  );
}

/** A top-level entry with its sub-pages folding out underneath (sections with an `href`). */
function NavGroup({
  section,
  activeHref,
  onNavigate,
}: {
  section: NavSection & { href: string };
  activeHref?: string;
  onNavigate?: () => void;
}) {
  // Every page of the group is listed (the first one too, so "Agenda" shows "Sessies"); a group
  // with a single page has no sub-rows.
  const children = section.items.length > 1 ? section.items : [];
  // Only the most specific match in the whole menu is active: /admin/bookings/checkin is
  // "Onthaal", not also "Agenda > Boekingen".
  const activeChild = children.find((i) => i.href === activeHref)?.key;
  const holdsActive = section.href === activeHref || !!activeChild;
  const [open, setOpen] = useState(holdsActive);
  const selfActive = section.href === activeHref && !activeChild;
  return (
    <li data-nav-section={section.key}>
      <div className="relative flex items-center">
        <a
          href={section.href}
          data-nav-key={section.key}
          aria-current={selfActive ? "page" : undefined}
          onClick={onNavigate}
          className={cn(ROW, selfActive && ROW_ACTIVE, holdsActive && "text-sidebar-accent-foreground", children.length && "pr-9")}
        >
          <span className={cn(ICON, holdsActive ? "text-sidebar-accent-foreground" : "text-[#7a7873]")}>
            <NavIcon icon={section.icon} />
          </span>
          <span className="truncate">{section.label}</span>
        </a>
        {children.length ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={section.label}
            onClick={() => setOpen((v) => !v)}
            className="absolute right-1 grid size-7 place-items-center rounded-md text-[#8a8883] hover:bg-black/[0.05] hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
          >
            <ChevronRightIcon aria-hidden className={cn("size-3.5 transition-transform", open && "rotate-90")} />
          </button>
        ) : null}
      </div>
      {children.length && open ? (
        <ul className="mt-0.5 mb-1.5 ml-[1.1875rem] grid gap-px border-l border-[#dcdad5] pl-2">
          {children.map((item) => {
            if (item.disabled)
              return (
                <li key={item.key}>
                  <span aria-disabled="true" title={item.disabled} data-nav-key={item.key} className="flex h-8 cursor-not-allowed items-center rounded-md px-2.5 text-[0.8125rem] text-sidebar-foreground/45 select-none">
                    <span className="truncate">{item.label}</span>
                    <span className="sr-only"> ({item.disabled})</span>
                  </span>
                </li>
              );
            const active = item.key === activeChild;
            return (
              <li key={item.key} className="relative">
                {active ? <span aria-hidden="true" className="absolute top-2 bottom-2 -left-[9px] w-px bg-sidebar-accent-foreground" /> : null}
                <a
                  href={item.href}
                  data-nav-key={item.key}
                  aria-current={active ? "page" : undefined}
                  onClick={onNavigate}
                  className={cn(
                    "flex h-8 items-center rounded-md px-2.5 text-[0.8125rem] text-sidebar-foreground transition-colors hover:bg-black/[0.04] hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sidebar-ring",
                    active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground hover:bg-sidebar-accent",
                  )}
                >
                  <span className="truncate">{item.label}</span>
                  <NavBadge n={item.badge} />
                </a>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

const GROUP_LABEL = "px-2.5 pb-1.5 text-[0.6875rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase";

/** Consecutive sections that share a `group` heading. */
function byGroup(sections: NavSection[]): { label?: string; sections: NavSection[] }[] {
  const out: { label?: string; sections: NavSection[] }[] = [];
  for (const s of sections) {
    const last = out[out.length - 1];
    if (last && last.label === s.group) last.sections.push(s);
    else out.push({ label: s.group, sections: [s] });
  }
  return out;
}

function NavList({
  nav,
  currentPath,
  label,
  help,
  onNavigate,
}: {
  nav: NavSection[];
  currentPath?: string;
  label: string;
  help?: { href: string; label: string };
  onNavigate?: () => void;
}) {
  const scroll = "min-h-0 flex-1 overflow-y-auto px-3 pb-4 [scrollbar-width:thin]";
  const helpRow = help ? (
    <li>
      <a href={help.href} data-nav-key="help" aria-current={isActive(help.href, currentPath) ? "page" : undefined} onClick={onNavigate} className={cn(ROW, isActive(help.href, currentPath) && ROW_ACTIVE)}>
        <span className={cn(ICON, "text-[#7a7873]")}>
          <NavIcon icon="circle-help" />
        </span>
        <span className="truncate">{help.label}</span>
      </a>
    </li>
  ) : null;

  if (nav.length && nav.every((s) => s.href)) {
    const activeHref = bestMatch(nav, currentPath);
    const main = nav.filter((s) => s.placement !== "bottom");
    const bottom = nav.filter((s) => s.placement === "bottom");
    const row = (s: NavSection) => <NavGroup key={s.key} section={s as NavSection & { href: string }} activeHref={activeHref} onNavigate={onNavigate} />;
    return (
      <nav aria-label={label} className="flex min-h-0 flex-1 flex-col">
        <div className={scroll}>
          {byGroup(main).map((g, i) => (
            <div key={`${g.label ?? ""}:${i}`} className={i ? "pt-5" : "pt-2"}>
              {g.label ? <h2 className={GROUP_LABEL}>{g.label}</h2> : null}
              <ul className="grid gap-0.5">{g.sections.map(row)}</ul>
            </div>
          ))}
        </div>
        {bottom.length || helpRow ? (
          <ul className="grid max-h-[45%] shrink-0 gap-0.5 overflow-y-auto px-3 pt-2 pb-2 [scrollbar-width:thin]">
            {helpRow}
            {bottom.map(row)}
          </ul>
        ) : null}
      </nav>
    );
  }
  return (
    <nav aria-label={label} className="flex min-h-0 flex-1 flex-col">
      <div className={cn(scroll, "grid content-start gap-5 pt-2")}>
        {nav.map((section) => {
          const heading = <h2 className={GROUP_LABEL}>{section.label}</h2>;
          const list = (
            <ul className="grid gap-0.5">
              {section.items.map((item) => {
                const active = isActive(item.href, currentPath);
                return (
                  <li key={item.key}>
                    <a href={item.href} data-nav-key={item.key} aria-current={active ? "page" : undefined} onClick={onNavigate} className={cn(ROW, active && ROW_ACTIVE)}>
                      <span className={cn(ICON, active ? "text-sidebar-accent-foreground" : "text-[#7a7873]")}>
                        <NavIcon icon={item.icon} />
                      </span>
                      <span className="truncate">{item.label}</span>
                      <NavBadge n={item.badge} />
                    </a>
                  </li>
                );
              })}
            </ul>
          );
          if (section.collapsible) {
            const open = section.items.some((i) => isActive(i.href, currentPath));
            return (
              <details key={section.key} data-nav-section={section.key} open={open} className="group grid gap-1">
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-md pr-2 hover:bg-black/[0.04] [&::-webkit-details-marker]:hidden">
                  {heading}
                  <ChevronRightIcon aria-hidden className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" />
                </summary>
                {list}
              </details>
            );
          }
          return (
            <div key={section.key} data-nav-section={section.key} className="grid gap-0.5">
              {heading}
              {list}
            </div>
          );
        })}
      </div>
      {helpRow ? <ul className="grid shrink-0 gap-0.5 px-3 py-2">{helpRow}</ul> : null}
    </nav>
  );
}

/** The user card at the bottom of the sidebar: it opens the account menu. */
function UserCard({ user, labels, userMenu }: Pick<AdminShellProps, "user" | "labels" | "userMenu">) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={labels.userMenu}
          className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-card p-2 text-left shadow-[var(--bo-shadow)] transition-colors hover:bg-[var(--bo-row-hover)] focus-visible:outline-2 focus-visible:outline-sidebar-ring"
        >
          <Avatar className="size-8">
            <AvatarFallback className="bg-[var(--bo-navy)] text-[0.6875rem] font-semibold text-white">{initials(user.name)}</AvatarFallback>
          </Avatar>
          <span className="grid min-w-0 flex-1 leading-tight">
            <span className="truncate text-[0.8125rem] font-semibold text-foreground">{user.name}</span>
            {user.roleLabel || user.email ? <span className="truncate text-[0.75rem] text-muted-foreground">{user.roleLabel ?? user.email}</span> : null}
          </span>
          <ChevronsUpDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="admin-theme w-60">
        <DropdownMenuLabel className="grid gap-0.5">
          <span>{user.name}</span>
          {user.email ? <span className="text-xs font-normal text-muted-foreground">{user.email}</span> : null}
          {user.roleLabel ? <span className="text-xs font-normal text-muted-foreground">{user.roleLabel}</span> : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => userMenu.onReportProblem()}>
          <LifeBuoyIcon aria-hidden />
          {labels.reportProblem}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={userMenu.signOutHref}>
            <LogOutIcon aria-hidden />
            {labels.signOut}
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const noSubscribe = () => () => {};
const onMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);

/** The top bar's search: a plain GET form; Ctrl+K (âŒ˜K on a Mac) focuses it from anywhere. */
function TopSearch({ search }: { search: AdminShellSearch }) {
  const input = useRef<HTMLInputElement>(null);
  const mac = useSyncExternalStore(noSubscribe, onMac, () => false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form role="search" action={search.action} method="get" className="hidden w-full max-w-[26rem] shrink md:block">
      <label className="group relative flex items-center">
        <span className="sr-only">{search.label}</span>
        <SearchIcon aria-hidden className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <input
          ref={input}
          type="search"
          name={search.name ?? "q"}
          placeholder={search.placeholder}
          autoComplete="off"
          maxLength={100}
          aria-keyshortcuts="Control+K Meta+K"
          className="h-9 w-full rounded-lg border border-border bg-[var(--bo-canvas)]/60 pr-16 pl-9 text-[0.8125rem] text-foreground transition-colors placeholder:text-muted-foreground hover:border-input focus:border-[#b5852f] focus:bg-card focus:ring-[3px] focus:ring-[#c9973a]/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        <kbd aria-hidden="true" className="pointer-events-none absolute right-2 rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[0.6875rem] font-medium text-muted-foreground group-focus-within:invisible">
          {mac ? "âŒ˜K" : "Ctrl K"}
        </kbd>
      </label>
    </form>
  );
}

/**
 * The staff back-office chrome: a light canvas with the sidebar (logo, grouped navigation, Help
 * and Settings at the bottom, the user card with "Report a problem" and "Sign out", PL-86) and
 * one white container holding the top bar (breadcrumb, search, actions), the banner and the
 * `main` landmark (PL-90), which scrolls inside itself. Below `lg` the sidebar moves into the
 * menu sheet and the container goes edge to edge. It renders exactly the entries it is given;
 * permission filtering happens in the app.
 */
export function AdminShell({
  nav,
  user,
  banner,
  userMenu,
  labels,
  currentPath,
  headerSlot,
  logoSrc,
  search,
  helpHref,
  children,
}: AdminShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const crumbs = crumbsFor(nav, currentPath);
  const help = helpHref && labels.help ? { href: helpHref, label: labels.help } : undefined;
  const logo = (
    <a href="/admin" className="flex h-14 shrink-0 items-center gap-2 px-5 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-sidebar-ring">
      {logoSrc ? <img src={logoSrc} alt="" className="h-7 w-auto" /> : null}
      <span className={logoSrc ? "sr-only" : "text-lg font-semibold text-sidebar-accent-foreground"}>{labels.brand}</span>
    </a>
  );
  const sidebar = (onNavigate?: () => void) => (
    <>
      {logo}
      <NavList nav={nav} currentPath={currentPath} label={labels.navigation} help={help} onNavigate={onNavigate} />
      <div className="shrink-0 px-3 pt-1 pb-3">
        <UserCard user={user} labels={labels} userMenu={userMenu} />
      </div>
    </>
  );

  return (
    <div data-slot="admin-shell" className="flex min-h-dvh bg-[var(--bo-canvas)] text-foreground lg:h-dvh lg:p-2 lg:pl-0">
      <a
        href={`#${MAIN_ID}`}
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {labels.skipToContent}
      </a>
      <aside className="hidden w-[15.5rem] shrink-0 flex-col text-sidebar-foreground lg:flex">{sidebar()}</aside>
      <div data-slot="admin-frame" className="flex min-w-0 flex-1 flex-col bg-background lg:overflow-hidden lg:rounded-2xl lg:border lg:border-[var(--bo-frame-border)] lg:shadow-[var(--bo-shadow)]">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur-md sm:px-6 lg:static lg:bg-background">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" aria-label={labels.openNavigation}>
                  <MenuIcon aria-hidden />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" closeLabel={labels.closeNavigation} className="admin-theme w-[17rem] gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
                <SheetHeader className="sr-only">
                  <SheetTitle>{labels.navigation}</SheetTitle>
                  <SheetDescription>{labels.brand}</SheetDescription>
                </SheetHeader>
                {sidebar(() => setMobileOpen(false))}
              </SheetContent>
            </Sheet>
            <a href="/admin" className="lg:hidden">
              {logoSrc ? <img src={logoSrc} alt={labels.brand} className="h-6 w-auto" /> : <span className="font-semibold">{labels.brand}</span>}
            </a>
            <p className="hidden min-w-0 items-center gap-1.5 text-[0.8125rem] lg:flex" data-slot="admin-breadcrumb">
              {crumbs.length ? (
                crumbs.map((c, i) => (
                  <span key={`${c}:${i}`} className="flex min-w-0 items-center gap-1.5">
                    {i ? (
                      <span aria-hidden="true" className="text-muted-foreground/60">
                        /
                      </span>
                    ) : null}
                    <span className={cn("truncate", i === crumbs.length - 1 ? "font-medium text-foreground" : "text-muted-foreground")}>{c}</span>
                  </span>
                ))
              ) : (
                <span className="font-medium text-foreground">{labels.brand}</span>
              )}
            </p>
          </div>
          {search ? <TopSearch search={search} /> : null}
          <div className="flex min-w-max flex-1 items-center justify-end gap-2.5">
            {user.isTester && labels.tester ? <StatusPill tone="warn">{labels.tester}</StatusPill> : null}
            {headerSlot}
          </div>
        </header>
        {banner ? (
          <div data-slot="admin-shell-banner" className="shrink-0 border-b border-border px-4 py-3 sm:px-6 lg:px-8">
            {banner}
          </div>
        ) : null}
        <main id={MAIN_ID} tabIndex={-1} className="min-w-0 flex-1 px-4 pt-6 pb-12 outline-none sm:px-6 lg:overflow-y-auto lg:px-8 lg:pt-7 lg:[scrollbar-width:thin]">
          {children}
        </main>
      </div>
      <Toaster />
    </div>
  );
}
