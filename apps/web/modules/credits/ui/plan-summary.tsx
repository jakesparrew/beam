/**
 * A membership plan as a client reads it: name, price, what is included. The plan cards of
 * `/admin/memberships/plans` and the live preview of the editor, so both always look the same.
 */
import type { ReactNode } from "react";
import { cn } from "@beam/ui";

export function PlanSummary({
  as: Heading = "h2",
  name,
  price,
  description,
  lines,
  empty,
  badge,
}: {
  as?: "h2" | "h3";
  name: string;
  price: string;
  description?: string | undefined;
  lines: string[];
  /** Shown when nothing is included yet. */
  empty: string;
  badge?: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-3">
      <div className="grid gap-0.5">
        <div className="flex items-start justify-between gap-3">
          <Heading className="min-w-0 text-[0.9375rem] font-semibold break-words">{name}</Heading>
          {badge}
        </div>
        <p className="text-[1.125rem] font-medium tracking-[-0.015em] tabular-nums">{price}</p>
        {description ? <p className="mt-1 text-[0.8125rem] break-words text-muted-foreground">{description}</p> : null}
      </div>
      <ul className={cn("grid gap-1.5 text-[0.8125rem]", lines.length === 0 && "text-muted-foreground")}>
        {lines.length === 0 ? <li>{empty}</li> : null}
        {lines.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span aria-hidden="true" className="text-[var(--status-gold)]">
              ✓
            </span>
            <span className="min-w-0 break-words">{line}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
