/**
 * One timeline row (crm spec 5.1, rules 3.26, 3.36, 3.37): time, category, the summary the server
 * built from the kind's catalogue entry (an unknown kind arrives as its raw kind string), the
 * mode for webinar activity, an optional detail line (a note's body, an interaction's summary).
 * A sensitive note shows only the placeholder and, for holders of `persons.sensitive_read`, a
 * Reveal button; the revealed body is passed in by the timeline and never stored. Every string
 * is a prop.
 */
import type { Route } from "next";
import Link from "next/link";
import { Badge, Button, cn } from "@beam/ui";

export type TimelineRowView = {
  id: string;
  /** ISO timestamp, for `<time dateTime>` and the paging cursor. */
  occurredAt: string;
  /** Formatted in Europe/Brussels by the server. */
  timeLabel: string;
  kind: string;
  category: string;
  categoryLabel: string;
  summary: string;
  detail: string | null;
  /** The order, booking, invoice, email or conversation it is about. */
  href: string | null;
  modeLabel: string | null;
  isSensitive: boolean;
  /** True when no catalogue entry exists: `summary` is the raw kind. */
  isUnknown: boolean;
};

export type EventRowLabels = { sensitiveNote: string; reveal: string };

export function EventRow({
  row,
  labels,
  canReveal,
  revealed,
  revealing,
  onReveal,
}: {
  row: TimelineRowView;
  labels: EventRowLabels;
  canReveal: boolean;
  revealed?: string | null;
  revealing?: boolean;
  onReveal?: (id: string) => void;
}) {
  return (
    <li
      className={cn("relative grid gap-x-4 gap-y-0.5 border-b border-border px-4 py-2.5 text-[0.8125rem] last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5", row.href && "transition-colors hover:bg-[var(--bo-row-hover)]")}
      data-testid="timeline-row"
      data-kind={row.kind}
      data-category={row.category}
    >
      {row.isSensitive ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium" data-testid="sensitive-placeholder">
            {labels.sensitiveNote}
          </span>
          {revealed ? (
            <p className="w-full whitespace-pre-wrap" data-testid="sensitive-revealed">
              {revealed}
            </p>
          ) : canReveal && onReveal ? (
            <Button type="button" size="sm" variant="outline" disabled={revealing} onClick={() => onReveal(row.id)}>
              {labels.reveal}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="min-w-0">
          <p className={row.isUnknown ? "font-mono" : "font-medium"}>
            {row.href ? (
              <Link href={row.href as Route} className="after:absolute after:inset-0 after:content-['']">
                {row.summary}
              </Link>
            ) : (
              row.summary
            )}
          </p>
          {row.detail ? <p className="[overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">{row.detail}</p> : null}
        </div>
      )}
      <div className="flex items-center gap-2 self-start text-[0.75rem] text-muted-foreground sm:flex-row-reverse">
        <time className="tabular-nums sm:w-36 sm:text-right" dateTime={row.occurredAt}>
          {row.timeLabel}
        </time>
        <Badge variant="outline">{row.categoryLabel}</Badge>
        {row.modeLabel ? <Badge variant="secondary">{row.modeLabel}</Badge> : null}
      </div>
    </li>
  );
}
