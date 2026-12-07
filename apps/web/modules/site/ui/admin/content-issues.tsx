/**
 * What needs attention on the website, as one line of `/admin/site` that opens the details (owner
 * review, December 2026); nothing renders when there is nothing to do. It gathers the content
 * issues (site spec section 5; go-live issues first, with a red dot), the latest weekly Claude
 * audit (`site_audit_reports`, fixes before tips; Claude's own suggestion is in English) and the
 * pages Claude is working on. A server component.
 */
import type { ReactNode } from "react";
import NextLink from "next/link";
import type { Route } from "next";
import { cn, TONE_SOLID, type StatusTone } from "@beam/ui";
import type { Locale } from "@beam/core/i18n";
import { AUDIT_AI_CODES, type AuditReportView } from "../../jobs/audit";
import type { ContentIssue, ContentIssueCode, OpenEditRequest, SiteAdminLabels } from "../../queries/admin";

/** At most this many audit findings are listed; the rest are counted. */
export const AUDIT_FINDINGS_SHOWN = 50;

/** Where an issue that belongs to no page is solved. */
const SOLVED_AT: Partial<Record<ContentIssueCode, string>> = {
  legal_page_missing: "/admin/site/pages/new",
  company_identification_missing: "/admin/site/settings",
  opening_hours_missing: "/admin/settings/business_hours",
};

/** One entry per problem: a menu item hidden in two languages is one thing to fix, not two. */
export function groupIssues(issues: readonly ContentIssue[]): (ContentIssue & { locales: Locale[] })[] {
  const out = new Map<string, ContentIssue & { locales: Locale[] }>();
  for (const i of issues) {
    const key = [i.code, i.pageId ?? i.details?.join()].join(":");
    const known = out.get(key) ?? { ...i, locales: [] };
    if (i.locale && !known.locales.includes(i.locale)) known.locales.push(i.locale);
    out.set(key, known);
  }
  return [...out.values()];
}

function Row({ tone, href, title, children }: { tone: StatusTone; href?: string; title?: string; children: ReactNode }) {
  return (
    <li className="flex items-baseline gap-2.5 px-3.5 py-2">
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 -translate-y-px rounded-full", TONE_SOLID[tone])} />
      <span className="min-w-0">
        {title && href ? (
          <>
            <NextLink className="font-semibold hover:underline" href={href as Route}>
              {title}
            </NextLink>{" "}
            <span className="text-muted-foreground">{children}</span>
          </>
        ) : href ? (
          <NextLink className="font-semibold hover:underline" href={href as Route}>
            {children}
          </NextLink>
        ) : (
          children
        )}
      </span>
    </li>
  );
}

export function ContentIssues({
  issues,
  report,
  requests,
  L,
  tr,
}: {
  issues: ContentIssue[];
  report: AuditReportView | null;
  requests: OpenEditRequest[];
  L: SiteAdminLabels;
  tr: (key: string, params?: Record<string, string | number>) => string;
}) {
  const problems = groupIssues(issues);
  const fixes = report?.findings.filter((f) => f.severity === "warn") ?? [];
  const tips = report?.findings.filter((f) => f.severity !== "warn") ?? [];
  const findings = [...fixes, ...tips];
  const todo = problems.length + fixes.length;
  const summary = [
    todo ? tr("site.admin.attention.todo", { count: todo }) : null,
    tips.length ? tr("site.admin.attention.tips", { count: tips.length }) : null,
    requests.length ? tr("site.admin.attention.running", { count: requests.length }) : null,
  ].filter((s) => s !== null);
  if (!summary.length) return null;

  const page = (pageId: string) => `/admin/site/pages/${pageId}`;
  const languages = (locales: readonly Locale[]) => locales.map((l) => tr(`site.public.languages.${l}`)).join(", ");
  const explain = (i: (typeof problems)[number]) => {
    const text = (i.code === "draft_issues" ? L["editor.issues"] : L[`issue.${i.code}`]) ?? i.code;
    const detail =
      i.code === "legal_page_missing"
        ? L[`legalKey.${i.details?.[0]}`]
        : i.code === "company_identification_missing"
          ? i.details?.join(", ")
          : i.code === "draft_issues"
            ? i.details?.map((c) => L[`issue.${c}`] ?? c).join(" ")
            : languages(i.locales);
    return detail ? `${text} (${detail})` : text;
  };

  return (
    <details className="group rounded-lg border border-border bg-card text-[0.8125rem] shadow-[var(--bo-shadow)]" data-testid="site-attention">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-3.5 py-2 hover:bg-[var(--bo-row-hover)] [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", TONE_SOLID[problems.some((i) => i.goLive) ? "bad" : todo ? "warn" : "info"])} />
        {summary.join(" · ")}
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto border-t border-border">
        {problems.map((i, k) => (
          <Row key={`issue-${k}`} tone={i.goLive ? "bad" : "warn"} href={i.pageId ? page(i.pageId) : SOLVED_AT[i.code]} title={i.title}>
            {explain(i)}
          </Row>
        ))}
        {findings.slice(0, AUDIT_FINDINGS_SHOWN).map((f, k) => (
          <Row key={`finding-${k}`} tone={f.severity === "warn" ? "warn" : "info"} href={page(f.pageId)} title={f.title}>
            {L[`audit.code.${f.code}`] ?? L[`issue.${f.code}`] ?? f.code} ({languages([f.locale])}){(AUDIT_AI_CODES as readonly string[]).includes(f.code) ? `: ${f.message}` : ""}
          </Row>
        ))}
        {findings.length > AUDIT_FINDINGS_SHOWN ? <Row tone="muted">{tr("site.admin.audit.more", { count: findings.length - AUDIT_FINDINGS_SHOWN })}</Row> : null}
        {requests.map((r) => (
          <Row key={r.editRequestId} tone="info" href={page(r.pageId)} title={r.title}>
            {L["claude.running"]}
          </Row>
        ))}
      </ul>
    </details>
  );
}
