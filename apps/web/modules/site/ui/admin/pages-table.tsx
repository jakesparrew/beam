/**
 * The section tabs of the "Website" area (site spec section 5): what an owner uses as tabs, the
 * rare technical sections behind "More" (owner review, December 2026). "More" is a native
 * `<details data-popover>`, which the admin shell closes on Escape or a click outside. Drawn here
 * because the back-office kit is platform's and may not be imported by a module (PL-82).
 */
import type { ReactNode } from "react";
import NextLink from "next/link";
import { cn } from "@beam/ui";
import type { SiteAdminLabels } from "../../queries/admin";

const SECTIONS = [
  ["/admin/site", "nav.pages"],
  ["/admin/site/navigation", "nav.navigation"],
  ["/admin/site/media", "nav.media"],
  ["/admin/site/settings", "nav.settings"],
] as const;
const MORE = [
  ["/admin/site/redirects", "nav.redirects"],
  ["/admin/site/imports", "nav.imports"],
  ["/admin/site/insights", "nav.insights"],
] as const;

const tab = (active: boolean) =>
  cn("-mb-px flex h-10 items-center gap-1 border-b-2 whitespace-nowrap", active ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground");

/** The section links of the "Website" area; `aside` sits at the right end of the same row. */
export function SiteSectionNav({ L, current, aside }: { L: SiteAdminLabels; current: (typeof SECTIONS | typeof MORE)[number][0]; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border">
      <nav aria-label={L["nav.website"]} className="flex items-center gap-4 text-[0.8125rem] font-medium sm:gap-5">
        {SECTIONS.map(([href, key]) => (
          <NextLink key={href} href={href} aria-current={href === current ? "page" : undefined} className={tab(href === current)}>
            {L[key]}
          </NextLink>
        ))}
        <details className="relative" data-popover="">
          <summary className={cn(tab(MORE.some(([href]) => href === current)), "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
            {L["nav.more"]}
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <ul className="absolute right-0 z-20 mt-1.5 grid min-w-48 gap-0.5 rounded-xl border border-border bg-card p-1.5 shadow-lg sm:right-auto sm:left-0">
            {MORE.map(([href, key]) => (
              <li key={href}>
                <NextLink href={href} aria-current={href === current ? "page" : undefined} className={cn("block rounded-md px-2.5 py-1.5 whitespace-nowrap hover:bg-muted", href === current && "bg-muted")}>
                  {L[key]}
                </NextLink>
              </li>
            ))}
          </ul>
        </details>
      </nav>
      {aside}
    </div>
  );
}
