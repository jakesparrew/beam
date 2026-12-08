/**
 * The conversations of the inbox (crm spec 5.1), newest first: who, about what, the last words and
 * when. The page formats every value on the server; this component only lays them out.
 */
import type { Route } from "next";
import Link from "next/link";
import { cn } from "@beam/ui";
import { PersonAvatar, StatusPill } from "../kit";

export type ThreadListItem = {
  id: string;
  href: string;
  sender: string;
  subject: string;
  preview: string;
  /** Nobody answered the last message yet. */
  open: boolean;
  /** The channel, when it is not a mail. */
  channel: string | null;
  lastMessageAt: string;
  escalated: boolean;
};

export function ThreadList({ items, labels, selectedId }: { items: ThreadListItem[]; labels: { list: string; escalated: string; open: string }; selectedId?: string | undefined }) {
  return (
    <ul aria-label={labels.list} className="divide-y divide-border">
      {items.map((t) => (
        <li key={t.id}>
          <Link
            href={t.href as Route}
            scroll={false}
            aria-current={t.id === selectedId ? "true" : undefined}
            className="relative grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-3 transition-colors hover:bg-[var(--bo-row-hover)] focus-visible:bg-[var(--bo-row-hover)] focus-visible:outline-none lg:aria-[current=true]:bg-[var(--status-gold-soft)]"
          >
            <PersonAvatar id={t.id} name={t.sender} />
            <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] leading-snug">
              <span className="flex items-baseline gap-2">
                <span className={cn("min-w-0 flex-1 truncate text-[0.8125rem]", t.open ? "font-semibold" : "font-medium")}>{t.sender}</span>
                <time className="shrink-0 text-[0.6875rem] text-muted-foreground tabular-nums">{t.lastMessageAt}</time>
              </span>
              <span className="flex items-center gap-2">
                <span className={cn("min-w-0 flex-1 truncate text-[0.8125rem]", !t.open && "text-muted-foreground")}>{t.subject}</span>
                {t.open ? <span role="img" aria-label={labels.open} title={labels.open} className="size-2 shrink-0 rounded-full bg-[var(--bo-gold)]" /> : null}
              </span>
              <span className="truncate text-[0.75rem] text-muted-foreground">{t.preview}</span>
              {t.escalated || t.channel ? (
                <span className="mt-1 flex gap-1.5">
                  {t.escalated ? <StatusPill tone="bad">{labels.escalated}</StatusPill> : null}
                  {t.channel ? <StatusPill tone="muted">{t.channel}</StatusPill> : null}
                </span>
              ) : null}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
