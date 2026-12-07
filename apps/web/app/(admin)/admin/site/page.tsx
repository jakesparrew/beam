import type { Route } from "next";
import Link from "next/link";
import { cn, EmptyState } from "@beam/ui";
import type { PageStatus } from "@beam/core/site";
import { requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getLatestAuditReport } from "@/modules/site/jobs/audit";
import { getContentIssues, listNavMenusForAdmin, listOpenEditRequests, listPagesForAdmin, siteAdminLabels, type AdminPageRow } from "@/modules/site/queries/admin";
import { ContentIssues } from "@/modules/site/ui/admin/content-issues";
import { SiteSectionNav } from "@/modules/site/ui/admin/pages-table";
import { SiteMap, type SitemapCard } from "@/modules/site/ui/admin/site-map";
import { buildSitemap } from "@/modules/site/ui/admin/sitemap-tree";
import { PageHeader, PrimaryAction, Segmented, StatusPill, Surface, td, th, type Tone } from "@/modules/platform/ui/admin-kit";
import { ListToolbar, listToolbarLabels, rowClass, rowLink } from "@/modules/platform/ui/admin-list-kit";

const STATUSES = ["draft", "published", "archived"] as const;
const TONE: Record<PageStatus, Tone> = { draft: "muted", published: "ok", archived: "muted" };
/** Issues a page's own mark already tells: it is not online, misses a language or has changes waiting. */
const TOLD_BY_MARK = new Set(["nav_target_hidden", "draft_issues"]);

/**
 * `/admin/site` (site spec section 5; `site.edit`), owner review of December 2026: the website as a
 * sitemap you drag and zoom, or (`?view=list`) as a plain list with search and status chips. What
 * needs attention is one line above it, and a mark on the page it is about.
 */
export default async function SiteAdminPage({ searchParams }: { searchParams: Promise<{ view?: string; status?: string; q?: string }> }) {
  await requireStaff({ permission: "site.edit" });
  const sp = await searchParams;
  const locale = await adminLocale();
  const tr = translator(locale);
  const t = (key: string, params?: Record<string, string | number>) => tr(`site.admin.${key}`, params);
  const L = siteAdminLabels(locale);
  const status = STATUSES.find((s) => s === sp.status);
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const isList = sp.view === "list" || !!status || !!q;
  const db = await getAppDb();
  const [found, menus, issues, requests, report] = await Promise.all([
    listPagesForAdmin({ q }, locale, db),
    isList ? [] : listNavMenusForAdmin(db),
    getContentIssues(db, { locale }),
    listOpenEditRequests(locale, db),
    getLatestAuditReport(locale, db).catch(() => null),
  ]);
  const pages = found.map((p) => (p.kind === "home" ? { ...p, title: t("kind.home") } : p));
  const needsAttention = !!(issues.length || requests.length || report?.findings.length);

  /** What to tell about a page, most important first; nothing for a page that is fine. */
  const marks = (p: AdminPageRow): { key: string; label: string; detail?: string }[] => {
    const own = issues.filter((i) => i.pageId === p.pageId && !TOLD_BY_MARK.has(i.code));
    return [
      ...(p.status === "draft" ? [{ key: "notOnline", label: t("mark.notOnline") }] : []),
      ...(own.length ? [{ key: "check", label: t("mark.check"), detail: own.map((i) => t(`issue.${i.code}`)).join(" ") }] : []),
      ...(p.missingLocales.length ? [{ key: "missing", label: t("mark.missing", { languages: p.missingLocales.map((l) => tr(`site.public.languages.${l}`)).join(", ") }) }] : []),
      ...(p.status === "published" && p.hasChanges ? [{ key: "changes", label: t("mark.changes") }] : []),
    ];
  };

  const header = (
    <>
      <PageHeader title={t("nav.website")} actions={<PrimaryAction href="/admin/site/pages/new">+ {t("pages.new")}</PrimaryAction>} />
      <SiteSectionNav
        L={L}
        current="/admin/site"
        aside={
          <div className="max-sm:pb-2">
            <Segmented
              label={t("pages.view")}
              items={[
                { key: "sitemap", label: t("pages.viewSitemap"), href: "/admin/site", active: !isList },
                { key: "list", label: t("pages.viewList"), href: "/admin/site?view=list" as Route, active: isList },
              ]}
            />
          </div>
        }
      />
      <ContentIssues issues={issues} report={report} requests={requests} L={L} tr={tr} />
    </>
  );

  if (!isList) {
    const card = (p: AdminPageRow): SitemapCard & Pick<AdminPageRow, "kind" | "status"> => {
      const all = marks(p);
      return {
        pageId: p.pageId,
        kind: p.kind,
        status: p.status,
        title: p.title,
        address: p.address,
        isLive: p.isLive,
        image: p.image,
        mark: all[0] ? { label: all[0].label, detail: all.map((m) => m.detail ?? m.label).join(" · ") } : null,
      };
    };
    const items = (key: "header" | "footer" | "legal") => menus.find((m) => m.key === key)?.items ?? [];
    const map = buildSitemap(pages.map(card), { header: items("header"), footer: items("footer"), legal: items("legal") }, { footer: t("sitemap.footer"), legal: t("sitemap.legal"), other: t("sitemap.other") }, locale);
    return (
      <div className="grid gap-4">
        {header}
        {map.home || map.branches.length ? (
          <SiteMap
            map={map}
            labels={{ title: t("pages.viewSitemap"), zoomIn: t("sitemap.zoomIn"), zoomOut: t("sitemap.zoomOut"), fit: t("sitemap.fit"), openLive: t("sitemap.openLive") }}
            // The rest of the window under the header rows, so the map and the page do not both scroll.
            className={cn("h-[70dvh] lg:-mb-6", needsAttention ? "lg:h-[max(32rem,calc(100dvh-18.25rem))]" : "lg:h-[max(32rem,calc(100dvh-14.75rem))]")}
          />
        ) : (
          <EmptyState title={t("pages.empty")} />
        )}
      </div>
    );
  }

  const href = (next: PageStatus | undefined): Route => {
    const p = new URLSearchParams({ view: "list", ...(q ? { q } : {}), ...(next ? { status: next } : {}) });
    return `/admin/site?${p.toString()}` as Route;
  };
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Europe/Brussels" }).format(new Date(iso));
  const rows = pages
    .filter((p) => !status || p.status === status)
    .sort((a, b) => Number(b.kind === "home") - Number(a.kind === "home") || a.title.localeCompare(b.title, locale));
  return (
    <div className="grid gap-4">
      {header}
      <ListToolbar
        labels={listToolbarLabels(tr)}
        search={{ placeholder: t("pages.search"), defaultValue: q, label: t("pages.search") }}
        hidden={{ view: "list", status }}
        chips={{
          label: t("pages.filterStatus"),
          items: [
            { key: "all", label: t("pages.all"), href: href(undefined), active: !status, count: pages.length },
            ...STATUSES.map((s) => ({ key: s, label: t(`status.${s}`), href: href(s), active: status === s, count: pages.filter((p) => p.status === s).length })),
          ],
        }}
      />
      {rows.length === 0 ? (
        <EmptyState title={t(q || status ? "pages.noMatch" : "pages.empty")} />
      ) : (
        <Surface flush>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-[0.8125rem]">
              <caption className="sr-only">{t("pages.title")}</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={th}>{t("pages.col.page")}</th>
                  <th scope="col" className={cn(th, "w-80")}>{t("pages.col.status")}</th>
                  <th scope="col" className={cn(th, "w-40")}>{t("pages.col.changed")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.pageId} className={rowClass} data-page-id={p.pageId}>
                    <td className={td}>
                      <span className="grid leading-tight">
                        <Link className={cn(rowLink, "font-semibold hover:underline")} href={`/admin/site/pages/${p.pageId}` as Route}>
                          {p.title}
                        </Link>
                        <span className="text-[0.75rem] text-muted-foreground">{p.address}</span>
                      </span>
                    </td>
                    <td className={td}>
                      <span className="flex flex-wrap gap-1">
                        <StatusPill tone={TONE[p.status]}>{t(`status.${p.status}`)}</StatusPill>
                        {p.scheduledAt ? <StatusPill tone="info">{t("state.scheduled", { date: date(p.scheduledAt) })}</StatusPill> : null}
                        {marks(p)
                          .filter((m) => m.key !== "notOnline")
                          .map((m) => (
                            <StatusPill key={m.key} tone="warn">
                              {m.label}
                            </StatusPill>
                          ))}
                      </span>
                    </td>
                    <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{date(p.changedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}
