"use client";
/**
 * One action dashboard list (ops spec 5, rules 22a-32), shown as one folding row of the "To
 * follow up" card: icon tile, title and hint, the first names, the count as a status pill; open,
 * the first rows (name, figure, link to the person) and "+ Create task" per row when allowed. The server formats every
 * text; this component only calls `createTaskFromCard` and shows its outcome next to the row.
 * Keyboard reachable: every row action is a link or a button with a visible focus ring.
 */
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { IconBadge, NavIcon, StatusPill, type StatusTone } from "@beam/ui";
import type { ActionCardKey } from "@beam/core/ops";
import { createTaskFromCard } from "../dashboard/actions";

/** Each list's icon tile and the tone of its count (back-office design: red for what is overdue or failed). */
const LOOK: Record<ActionCardKey, { icon: string; tone: StatusTone }> = {
  packages_nearing_completion: { icon: "package", tone: "warn" },
  vip_inactive: { icon: "user-x", tone: "warn" },
  new_leads_follow_up: { icon: "user-plus", tone: "info" },
  b2b_proposals: { icon: "briefcase", tone: "info" },
  memberships_expiring: { icon: "badge-check", tone: "member" },
  failed_payments: { icon: "credit-card", tone: "bad" },
  open_accounts: { icon: "receipt", tone: "warn" },
  webinar_leads_not_booked: { icon: "video", tone: "info" },
  unused_packages_expiring: { icon: "hourglass", tone: "warn" },
  shared_package_abuse: { icon: "shield", tone: "bad" },
  overdue_tasks: { icon: "clipboard-list", tone: "bad" },
  overdue_privacy_requests: { icon: "shield-check", tone: "bad" },
};

export type ActionCardRowView = {
  personId: string | null;
  refId: string;
  name: string;
  text: string;
  /** e.g. "due soon" for a date within 5 days (colour is never the only signal). */
  flag?: string;
  href: Route | null;
};

export type ActionCardLabels = {
  title: string;
  /** What the list is and what to do about it, in one line. */
  hint?: string;
  /** The first names on the list, shown folded so the row says who. */
  preview?: string[];
  count: string;
  empty: string;
  createTask: string;
  taskCreated: string;
  taskExists: string;
  openList: string;
  openPerson: string;
  /** Rule 29: the second figure shown apart from `count` (`ops.dashboard.card.<key>.secondary`), when the card has one. */
  secondary?: string;
  /** Rule 31: the label of the link to the screen that owns the card's list (`ops.dashboard.card.<key>.review`). */
  link?: string;
  /** Fallback message, and the per-code messages of `platform.errors.*`. */
  error: string;
  errors: Partial<Record<string, string>>;
};

type RowState = { kind: "busy" } | { kind: "done"; created: boolean } | { kind: "error"; message: string };

export function ActionCard({
  cardKey,
  count,
  rows,
  canCreateTask,
  listHref,
  linkHref,
  labels,
  open = false,
}: {
  cardKey: ActionCardKey;
  count: number;
  rows: ActionCardRowView[];
  canCreateTask: boolean;
  listHref: Route | { pathname: Route; query: Record<string, string> } | null;
  /** The screen of another module where the card's list is worked on (rule 31), shown with `labels.link`. */
  linkHref?: Route | null;
  labels: ActionCardLabels;
  /** Folded open (the single-card view); the dashboard shows each list as one folded row. */
  open?: boolean;
}) {
  const [state, setState] = useState<Record<string, RowState>>({});

  async function create(row: ActionCardRowView) {
    if (!row.personId) return;
    const key = `${row.personId}:${row.refId}`;
    setState((s) => ({ ...s, [key]: { kind: "busy" } }));
    const result = await createTaskFromCard({ card: cardKey, personId: row.personId, refId: row.refId });
    setState((s) => ({
      ...s,
      [key]: result.ok ? { kind: "done", created: result.data.created } : { kind: "error", message: labels.errors[result.error.code] ?? labels.error },
    }));
  }

  const look = LOOK[cardKey];
  return (
    <details className="group border-b border-border last:border-b-0" data-testid={`action-card-${cardKey}`} data-count={count} open={open}>
      <summary className="grid cursor-pointer list-none grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 px-5 py-3 transition-colors hover:bg-[var(--bo-row-hover)] md:grid-cols-[auto_minmax(0,1fr)_minmax(0,14rem)_auto_auto] [&::-webkit-details-marker]:hidden">
        <IconBadge icon={look.icon} tone={count > 0 ? look.tone : "muted"} />
        <span className="grid min-w-0 gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[0.8125rem] font-semibold">{labels.title}</span>
            {labels.secondary ? (
              <span className="truncate text-[0.75rem] text-muted-foreground" data-testid="action-card-secondary">
                {labels.secondary}
              </span>
            ) : null}
          </span>
          {labels.hint ? <span className="truncate text-[0.75rem] text-muted-foreground">{labels.hint}</span> : null}
        </span>
        <span className="hidden min-w-0 truncate text-[0.75rem] text-muted-foreground md:block">
          {labels.preview?.length && !open ? (
            <>
              {labels.preview.join(", ")}
              {count > labels.preview.length ? ` +${count - labels.preview.length}` : ""}
            </>
          ) : null}
        </span>
        <StatusPill tone={count > 0 ? look.tone : "muted"} className="justify-self-end">
          {labels.count}
        </StatusPill>
        <span aria-hidden="true" className="grid size-6 place-items-center rounded-md text-muted-foreground transition-transform group-open:rotate-90">
          <NavIcon icon="chevron-right" className="size-4" />
        </span>
      </summary>
      <div className="bg-[var(--bo-row-hover)] px-5 pt-1 pb-3 md:pl-16">
        {rows.length === 0 ? (
          <p className="py-2 text-[0.8125rem] text-muted-foreground">{labels.empty}</p>
        ) : (
          <ul className="grid">
            {rows.map((row) => {
              const key = `${row.personId}:${row.refId}`;
              const st = state[key];
              return (
                <li key={key} className="grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-3 border-b border-border py-2 text-[0.8125rem] last:border-b-0" data-ref-id={row.refId}>
                  {row.href ? (
                    <Link href={row.href} className="truncate font-semibold hover:underline" aria-label={`${labels.openPerson}: ${row.name}`}>
                      {row.name}
                    </Link>
                  ) : (
                    <span className="truncate font-semibold">{row.name}</span>
                  )}
                  <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                    <span className="truncate">{row.text}</span>
                    {row.flag ? (
                      <StatusPill tone="bad" className="shrink-0">
                        {row.flag}
                      </StatusPill>
                    ) : null}
                  </span>
                  {canCreateTask && row.personId ? (
                    st?.kind === "done" ? (
                      <span className="text-[0.75rem] text-[var(--status-ok)]" role="status" data-testid="task-result">
                        {st.created ? labels.taskCreated : labels.taskExists}
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        {st?.kind === "error" ? (
                          <span className="text-[0.75rem] text-destructive" role="status">
                            {st.message}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          title={labels.createTask}
                          aria-label={`${labels.createTask}: ${row.name}`}
                          disabled={st?.kind === "busy"}
                          onClick={() => void create(row)}
                          data-testid="create-task"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[0.75rem] font-medium text-muted-foreground shadow-[var(--bo-shadow)] hover:border-[var(--bo-gold)] hover:text-foreground disabled:opacity-50"
                        >
                          <span aria-hidden="true">+</span>
                          <span className="hidden sm:inline" aria-hidden="true">
                            {labels.createTask}
                          </span>
                        </button>
                      </span>
                    )
                  ) : (
                    <span />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {(listHref && count > rows.length) || (linkHref && labels.link) ? (
          <div className="flex flex-wrap gap-4 pt-2.5 text-[0.75rem] font-semibold">
            {listHref && count > rows.length ? (
              <Link href={listHref} className="text-[var(--status-gold)] hover:underline">
                {labels.openList} →
              </Link>
            ) : null}
            {linkHref && labels.link ? (
              <Link href={linkHref} className="text-[var(--status-gold)] hover:underline" data-testid="action-card-link">
                {labels.link} →
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
