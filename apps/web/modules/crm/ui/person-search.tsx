"use client";
/**
 * The table of `/admin/persons` (crm spec 5.1, owner review November 2026): one row per client
 * with the initials avatar, name and email, phone, status pill (member, customer, lead; a pin
 * when set by hand), usable day and night credits, last visit, next booking and the first tag with
 * the number of others. Every row is equally high, opens the 360 and has a "⋯" with the actions for
 * that client; narrow screens leave out the phone, last visit and tags. With `persons.write`, rows can be selected for a bulk tag or untag (at
 * most 5000); the bar appears once something is selected. Search, filters and paging live in
 * the page (URL state). Every string is a prop.
 */
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, NavIcon } from "@beam/ui";
import type { PersonStatus } from "@beam/core/crm";
import { aboveRow, Initials, rowClass, rowLink, StatusPill, Surface, td, th, theadClass, type Tone } from "./kit";
import { mailHref } from "./mail-dialog";
import { TagPicker, type TagOption, type TagPickerLabels } from "./tag-picker";

export type PersonRowView = {
  id: string;
  customerNumber: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: PersonStatus;
  isOverridden: boolean;
  isCorporate: boolean;
  tags: string[];
  dayCredits: number;
  nightCredits: number;
  /** ISO instants. */
  lastVisitAt: string | null;
  nextBookingAt: string | null;
};

export type PersonsTableLabels = {
  caption: string;
  /** The "Zakelijk" pill under the name of a corporate client. */
  corporate: string;
  columns: Record<"select" | "client" | "phone" | "status" | "credits" | "lastVisit" | "nextBooking" | "tags", string>;
  statuses: Record<PersonStatus, string>;
  overridePin: string;
  /** "{count} dag", "{count} nacht". */
  creditsDay: string;
  creditsNight: string;
  /** `crm.persons.list.selected` rendered for 1 and for 7 (the client swaps in the real count). */
  selectedOne: string;
  selectedOther: string;
  selectAll: string;
  picker: TagPickerLabels;
  /** The "⋯" of a row: its accessible name with {name}, then its entries. */
  menu: Record<"open" | "profile" | "book" | "mail" | "sell" | "call", string>;
};

const STATUS_TONE: Record<PersonStatus, Tone> = { member: "ok", customer: "muted", lead: "info" };

function RowMenu({ row, canBook, canMail, canSell, labels }: { row: PersonRowView; canBook: boolean; canMail: boolean; canSell: boolean; labels: PersonsTableLabels["menu"] }) {
  const [open, setOpen] = useState(false);
  const items = [
    ...(canBook ? [{ key: "book", href: `/admin/bookings/new?personId=${row.id}`, label: labels.book, icon: "calendar-check" }] : []),
    ...(canMail && row.email ? [{ key: "mail", href: mailHref(row.id), label: labels.mail, icon: "mail" }] : []),
    ...(canSell ? [{ key: "sell", href: `/admin/pos?personId=${row.id}`, label: labels.sell, icon: "shopping-cart" }] : []),
    ...(row.phone ? [{ key: "call", href: `tel:${row.phone.replace(/[^+\d]/g, "")}`, label: labels.call, icon: "phone" }] : []),
    { key: "profile", href: `/admin/persons/${row.id}`, label: labels.profile, icon: "contact" },
  ];
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={labels.open.replace("{name}", row.name)} className={cn(aboveRow, "grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted")}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-4">
            <circle cx="5" cy="12" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="19" cy="12" r="1.75" />
          </svg>
        </button>
      </DropdownMenuTrigger>
      {/* The pop-up links are stopped before the menu sees the click, so it closes itself here. */}
      <DropdownMenuContent align="end" className="admin-theme w-48" onClickCapture={() => setOpen(false)}>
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

export function PersonsTable({ rows, tags, canWrite, canBook, canSell, locale, labels }: { rows: PersonRowView[]; tags: TagOption[]; canWrite: boolean; canBook: boolean; canSell: boolean; locale: string; labels: PersonsTableLabels }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Brussels" });
  const dayTime = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
  const tagOf = new Map(tags.map((t) => [t.key, t]));
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const fill = (s: string, n: number) => s.replace("{count}", String(n));

  return (
    <div className="grid gap-2">
      {canWrite && selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-2">
          <span className="text-[0.8125rem] font-semibold" role="status">
            {selected.size === 1 ? labels.selectedOne : labels.selectedOther.replace(/\b7\b/, String(selected.size))}
          </span>
          <TagPicker tags={tags} selected={[...selected]} labels={labels.picker} onDone={() => setSelected(new Set())} />
        </div>
      ) : null}
      <Surface flush data-testid="persons-list">
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-[0.8125rem]">
            <caption className="sr-only">{labels.caption}</caption>
            <thead className={theadClass}>
              <tr className="border-b border-border">
                {canWrite ? (
                  <th scope="col" className={cn(th, "w-10")}>
                    <input
                      type="checkbox"
                      aria-label={labels.selectAll}
                      checked={allOnPage}
                      onChange={(e) => setSelected((s) => new Set(e.target.checked ? [...s, ...rows.map((r) => r.id)] : [...s].filter((id) => !rows.some((r) => r.id === id))))}
                      className="size-4 accent-[var(--primary)]"
                    />
                  </th>
                ) : null}
                <th scope="col" className={th}>{labels.columns.client}</th>
                <th scope="col" className={cn(th, "hidden w-32 xl:table-cell")}>{labels.columns.phone}</th>
                <th scope="col" className={cn(th, "w-24")}>{labels.columns.status}</th>
                <th scope="col" className={cn(th, "hidden w-28 sm:table-cell")}>{labels.columns.credits}</th>
                <th scope="col" className={cn(th, "hidden w-32 xl:table-cell")}>{labels.columns.lastVisit}</th>
                <th scope="col" className={cn(th, "hidden w-36 sm:table-cell")}>{labels.columns.nextBooking}</th>
                <th scope="col" className={cn(th, "hidden w-36 lg:table-cell")}>{labels.columns.tags}</th>
                <th scope="col" className={cn(th, "w-14")}>
                  <span className="sr-only">{labels.columns.select}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={cn(rowClass, "h-14")} data-testid="persons-row" data-person-id={r.id}>
                  {canWrite ? (
                    <td className={td}>
                      <input type="checkbox" aria-label={`${labels.columns.select} ${r.name}`} checked={selected.has(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} className={cn(aboveRow, "size-4 accent-[var(--primary)]")} />
                    </td>
                  ) : null}
                  <td className={td}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Initials name={r.name} />
                      <span className="grid min-w-0 leading-tight">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Link href={`/admin/persons/${r.id}` as never} className={cn(rowLink, "truncate font-medium hover:underline")}>
                            {r.name}
                          </Link>
                          {r.isCorporate ? <StatusPill tone="gold">{labels.corporate}</StatusPill> : null}
                        </span>
                        <span className="truncate text-[0.75rem] text-muted-foreground">{[r.email, r.customerNumber].filter(Boolean).join(" · ")}</span>
                      </span>
                    </span>
                  </td>
                  <td className={cn(td, "hidden truncate tabular-nums xl:table-cell")}>{r.phone ?? <span className="text-muted-foreground">–</span>}</td>
                  <td className={td}>
                    <StatusPill tone={STATUS_TONE[r.status]} data-testid="person-status" title={r.isOverridden ? labels.overridePin : undefined} className={r.isOverridden ? "ring-1 ring-current ring-inset" : undefined}>
                      {labels.statuses[r.status]}
                      {r.isOverridden ? <span className="sr-only"> ({labels.overridePin})</span> : null}
                    </StatusPill>
                  </td>
                  <td className={cn(td, "hidden truncate font-medium tabular-nums sm:table-cell")}>
                    {r.dayCredits || r.nightCredits ? (
                      [r.dayCredits ? fill(labels.creditsDay, r.dayCredits) : null, r.nightCredits ? fill(labels.creditsNight, r.nightCredits) : null].filter(Boolean).join(" · ")
                    ) : (
                      <span className="font-normal text-muted-foreground">–</span>
                    )}
                  </td>
                  <td className={cn(td, "hidden whitespace-nowrap xl:table-cell")}>{r.lastVisitAt ? day.format(new Date(r.lastVisitAt)) : <span className="text-muted-foreground">–</span>}</td>
                  <td className={cn(td, "hidden whitespace-nowrap sm:table-cell")}>{r.nextBookingAt ? <span className="first-letter:uppercase">{dayTime.format(new Date(r.nextBookingAt))}</span> : <span className="text-muted-foreground">–</span>}</td>
                  <td className={cn(td, "hidden lg:table-cell")}>
                    {r.tags.length ? (
                      <span className={cn(aboveRow, "flex w-fit max-w-full items-center gap-1")} title={r.tags.map((k) => tagOf.get(k)?.label ?? k).join(", ")}>
                        <span className="inline-flex min-w-0 items-center gap-1 rounded-full border border-border px-1.5 py-px text-[0.6875rem] font-medium">
                          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ background: tagOf.get(r.tags[0]!)?.color ?? "currentColor" }} />
                          <span className="truncate">{tagOf.get(r.tags[0]!)?.label ?? r.tags[0]}</span>
                        </span>
                        {r.tags.length > 1 ? <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">+{r.tags.length - 1}</span> : null}
                      </span>
                    ) : null}
                  </td>
                  <td className={cn(td, "pl-0 text-right")}>
                    <span className="inline-flex">
                      <RowMenu row={r} canBook={canBook} canMail={canWrite} canSell={canSell} labels={labels.menu} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
}
