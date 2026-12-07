/**
 * What still has to be right before a newsletter leaves (email spec rule 26, section 5 "every
 * blocking check with a link to fix it"): audience, content, every language of the audience, a
 * test mail after the last edit, the legal footer. Shared by the Send step and the Send pop-up of
 * the list. `action` replaces the link of one check (the test mail is sent on the spot).
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@beam/ui";
import type { Locale } from "@beam/core/i18n";
import { clab, type CampaignLabels } from "./CampaignStepper";
import { fixHref } from "./fix-href";

export type ReviewChecklistData = {
  checks: readonly { key: "segment" | "content" | "locales" | "test_send" | "footer"; ok: boolean; detail?: string }[];
  audienceLocales: readonly Locale[];
  missing: readonly { locale: Locale; missing: readonly string[] }[];
};

export function ReviewChecklist(props: {
  campaignId: string;
  checks: ReviewChecklistData["checks"];
  missing?: ReviewChecklistData["missing"];
  localeNames?: Record<Locale, string>;
  action?: Partial<Record<ReviewChecklistData["checks"][number]["key"], ReactNode>>;
  labels: CampaignLabels;
}) {
  const { labels } = props;
  return (
    <ul className="grid animate-in gap-2.5 duration-300 fade-in-0 slide-in-from-bottom-2" data-testid="review-checklist">
      {props.checks.map((c) => {
        const notes = c.ok
          ? []
          : c.key === "locales" && props.missing && props.localeNames
            ? props.missing.map((m) => clab(labels, "missing_in", { locale: props.localeNames![m.locale], items: m.missing.slice(0, 8).join(", ") + (m.missing.length > 8 ? ", ..." : "") }))
            : c.key === "footer" && c.detail
              ? [c.detail]
              : [];
        return (
          <li key={c.key} data-check={c.key} data-ok={c.ok} className="flex min-h-6 items-start gap-2.5 text-[0.8125rem] leading-5">
            <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold text-white", c.ok ? "bg-[var(--status-ok-solid)]" : "bg-[var(--status-bad-solid)]")}>
              {c.ok ? "✓" : "!"}
            </span>
            <span className={cn("grid min-w-0 flex-1", c.ok ? "text-muted-foreground" : "font-medium")}>
              <span>
                {clab(labels, `check_${c.key}`)}
                <span className="sr-only">: {clab(labels, c.ok ? "check_ok" : "check_missing")}</span>
              </span>
              {notes.map((n) => (
                <span key={n} className="text-[0.75rem] font-normal text-muted-foreground">
                  {n}
                </span>
              ))}
            </span>
            {props.action?.[c.key] ??
              (c.ok ? null : (
                <Link href={fixHref(props.campaignId, c.key)} className="shrink-0 font-semibold underline underline-offset-2">
                  {clab(labels, "fix")}
                </Link>
              ))}
          </li>
        );
      })}
    </ul>
  );
}
