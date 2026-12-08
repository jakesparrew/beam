import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cn, EmptyState } from "@beam/ui";
import { AUTOMATION_CATEGORIES } from "@beam/core/automation";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale } from "@/lib/i18n";
import { automationLabels, canViewAutomations, listAutomations, listSegmentOptions, type AutomationStatus } from "@/modules/automation/queries";
import { triggerWords } from "@/modules/automation/ui/automation-table";
import { fill } from "@/modules/automation/ui/outcome-badge";
import { PageHeader, PrimaryAction, Segmented, StatusPill, Surface, Toolbar, td, th, type Tone } from "@/modules/platform/ui/admin-kit";
import { Disclosure, rowClass, rowLink, SearchField } from "@/modules/platform/ui/admin-list-kit";

const STATUSES = ["active", "paused", "draft", "archived"] as const;
const STATUS_TONE: Record<AutomationStatus, Tone> = { draft: "muted", active: "ok", paused: "warn", archived: "muted" };
const COLS = 5;

/**
 * `/admin/automations` (automation spec 5; `automations.write` or `reports.read`, New needs
 * `automations.write`; owner review, December 2026): every automation in plain words, grouped by
 * what it is about: when it starts, what it sends, how many people are in it and what it sent in
 * the last 7 days (`v_automation_stats`). Tabs per status and a search. The groups, and with
 * `automations.publish` the frequency rules and the conflict report, sit behind "More".
 */
export default async function AutomationsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const actor = await requireStaff();
  if (!canViewAutomations(actor)) notFound();
  const sp = await searchParams;
  const l = automationLabels(await adminLocale(), ["list", "status", "detail", "when"]);
  const db = await getAppDb();
  const status = STATUSES.find((s) => s === sp.status);
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const [all, segments] = await Promise.all([listAutomations(db, { q }), listSegmentOptions(db)]);
  const segmentNames = Object.fromEntries(segments.map((s) => [s.id, s.name]));
  // Archived automations have their own tab.
  const shown = all.filter((r) => (status ? r.status === status : r.status !== "archived"));
  const rows = AUTOMATION_CATEGORIES.flatMap((c) => shown.filter((r) => r.category === c));
  const canWrite = hasPermission(actor, "automations.write");
  const href = (next?: AutomationStatus): Route => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(next ? { status: next } : {}) }).toString();
    return (p ? `/admin/automations?${p}` : "/admin/automations") as Route;
  };
  const sends = (types: readonly string[]) => {
    const count = (type: string) => types.filter((t) => t === type).length;
    const part = (key: string, n: number) => (n ? fill(l[`list.${key}_${n === 1 ? "one" : "other"}`], { count: n }) : null);
    return [part("mails", count("email")), part("tasks", count("task"))].filter(Boolean).join(", ") || l["list.no_mail"];
  };
  // The rules (A-32) and conflict report (A-37) screens need `automations.publish`.
  const more: { key: string; href: Route }[] = [
    { key: "groups", href: "/admin/automations/groups" },
    ...(hasPermission(actor, "automations.publish")
      ? [
          { key: "rules", href: "/admin/automations/rules" as Route },
          { key: "conflicts", href: "/admin/automations/conflicts" as Route },
        ]
      : []),
  ];

  return (
    <div className="grid gap-4">
      <PageHeader
        title={l["list.title"]}
        description={l["list.description"]}
        actions={
          <>
            <Disclosure label={l["list.more"] ?? ""} align="right">
              <ul className="grid gap-0.5 text-[0.8125rem]">
                {more.map((m) => (
                  <li key={m.key}>
                    <Link href={m.href} className="block rounded-md px-2 py-1.5 font-medium hover:bg-muted">
                      {l[`list.${m.key}`]}
                    </Link>
                  </li>
                ))}
              </ul>
            </Disclosure>
            {canWrite ? <PrimaryAction href="/admin/automations/new">+ {l["list.new"]}</PrimaryAction> : null}
          </>
        }
      />

      <form data-auto-filter="" method="get" action="/admin/automations" role="search" data-testid="automation-filters">
        <Toolbar>
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <SearchField label={l["list.search"] ?? ""} placeholder={l["list.search_placeholder"] ?? ""} defaultValue={q} />
          <Segmented
            label={l["list.filter_status"] ?? ""}
            items={[
              { key: "all", label: l["list.category_all"], href: href(), active: !status, count: all.filter((r) => r.status !== "archived").length },
              ...STATUSES.map((s) => ({ key: s, label: l[`status.${s}`], href: href(s), active: s === status, count: all.filter((r) => r.status === s).length })).filter((s) => s.count || s.active),
            ]}
          />
        </Toolbar>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={status || q ? l["list.empty_filtered"] : l["list.empty"]} action={!(status || q) && canWrite ? <PrimaryAction href="/admin/automations/new">+ {l["list.new"]}</PrimaryAction> : undefined} />
      ) : (
        <Surface flush>
          <table data-testid="automation-table" className="w-full text-[0.8125rem]">
            <caption className="sr-only">{l["list.title"]}</caption>
            <thead className="bg-[#faf9f6]">
              <tr className="border-b border-border">
                <th scope="col" className={th}>{l["list.col_name"]}</th>
                <th scope="col" className={cn(th, "hidden w-40 md:table-cell")}>{l["list.col_sends"]}</th>
                <th scope="col" className={cn(th, "hidden w-28 text-right md:table-cell")}>{l["list.col_active"]}</th>
                <th scope="col" className={cn(th, "hidden w-32 text-right md:table-cell")}>{l["list.col_sent_7d"]}</th>
                <th scope="col" className={cn(th, "w-32")}>{l["list.col_status"]}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => [
                r.category !== rows[i - 1]?.category ? (
                  <tr key={`category-${r.category}`} data-category-heading={r.category} className="border-b border-border bg-[#faf9f6]">
                    <th scope="colgroup" colSpan={COLS} className={cn(th, "text-foreground")}>
                      {l[`list.category.${r.category}`] ?? r.category}
                    </th>
                  </tr>
                ) : null,
                <tr key={r.id} data-slug={r.slug} className={rowClass}>
                  <td className={td}>
                    <span className="grid leading-snug">
                      <Link href={`/admin/automations/${r.id}`} className={cn(rowLink, "font-semibold hover:underline")}>
                        {r.name}
                      </Link>
                      <span className="text-[0.75rem] text-muted-foreground">{triggerWords(r.trigger, l, segmentNames)}</span>
                    </span>
                  </td>
                  <td className={cn(td, "hidden md:table-cell")}>{sends(r.stepTypes)}</td>
                  <td className={cn(td, "hidden text-right tabular-nums md:table-cell", !r.activeCount && "text-muted-foreground")}>{r.activeCount}</td>
                  <td className={cn(td, "hidden text-right tabular-nums md:table-cell", !r.sent7d && "text-muted-foreground")}>{r.sent7d}</td>
                  <td className={td}>
                    <span data-status={r.status} data-testid="automation-status">
                      {r.failed7d ? (
                        <StatusPill tone="bad">{fill(l["list.failed"], { count: r.failed7d })}</StatusPill>
                      ) : (
                        <StatusPill tone={STATUS_TONE[r.status]}>{l[`status.${r.status}`] ?? r.status}</StatusPill>
                      )}
                    </span>
                  </td>
                </tr>,
              ])}
            </tbody>
          </table>
        </Surface>
      )}
    </div>
  );
}
