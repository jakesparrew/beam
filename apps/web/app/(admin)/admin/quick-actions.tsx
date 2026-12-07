"use client";
/** The "+" of the top bar (owner, December 2026): the things staff start most, from any page. */
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, NavIcon } from "@beam/ui";

export type QuickAction = { key: string; href: string; label: string; icon: string };

export function QuickActions({ label, items }: { label: string; items: QuickAction[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className="group grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground shadow-[var(--bo-shadow)] transition-transform hover:opacity-90 active:scale-95"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" className="size-4 transition-transform duration-200 group-data-[state=open]:rotate-45">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </DropdownMenuTrigger>
      {/* The pop-up links are stopped before the menu sees the click, so it closes itself here. */}
      <DropdownMenuContent align="end" className="admin-theme w-56" onClickCapture={() => setOpen(false)}>
        {items.map((it) => (
          <DropdownMenuItem key={it.key} asChild>
            <Link href={it.href as Route}>
              <NavIcon icon={it.icon} />
              {it.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
