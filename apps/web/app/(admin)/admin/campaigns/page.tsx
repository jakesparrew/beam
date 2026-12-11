import type { Route } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cn, EmptyState } from "@beam/ui";
import { CAMPAIGN_STATUSES, type CampaignStatus } from "@beam/core/email";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, softTranslator, translator } from "@/lib/i18n";
import { duplicateCampaign } from "@/modules/email/actions";
import { catalogueSection, listCampaigns, loadSendProgress } from "@/modules/email/queries";
import { SendDialog } from "@/modules/email/ui/campaign/SendDialog";
import { SendProgress } from "@/modules/email/ui/campaign/SendProgress";
import { SecondaryAction, StatusPill, Surface, td, th } from "@/modules/platform/ui/admin-kit";
import { aboveRow, Field, fieldClass, ListToolbar, listToolbarLabels, Notice, rowClass, rowLink } from "@/modules/platform/ui/admin-list-kit";
import { CAMPAIGN_TONE, EmailHeader } from "./email-header";

type Search = { status?: string; q?: string; page?: string; error?: string };

function field(form: FormData, name: string, fallback = ""): string {
  const v = form.get(name);
  return typeof v === "string" ? v : fallback;
}

async function duplicate(form: FormData) {
  "use server";
  const result = await duplicateCampaign({ campaignId: field(form, "campaignId") });
  if (!result.ok) redirect(`/admin/campaigns?error=${encodeURIComponent(result.error.message)}` as never);
  redirect(`/admin/campaigns/${result.data.campaignId}` as never);
}

const pct = (v: number | null) => (v === null ? "–" : `${(v * 100).toFixed(1)} %`);
/** The three states the team follows as tabs; the rarer ones sit behind "Filters". */
const TABS = ["draft", "scheduled", "sent"] as const;

/**
 * `/admin/campaigns` (`email.write`, or `reports.read` read-only), email spec section 5, in the
 * back-office kit (owner review, November 2026): the email area's header with the tabs
 * Nieuwsbrieven | Statistieken | Verzonden berichten, a search with the status tabs (the rarer
 * statuses behind "Filters"), and a table whose rows open the campaign: name with category and
 * audience, status pill, scheduled or sent date, the sending progress (live while it sends), open
 * and click rate; duplicate per row, and Send on a draft (`campaigns.send`).
 */
export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const actor = await requireStaff();
  const canWrite = hasPermission(actor, "email.write");
  if (!canWrite && !hasPermission(actor, "reports.read")) notFound();
  const sp = await searchParams;
  const status = (CAMPAIGN_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as CampaignStatus) : undefined;
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const locale = await adminLocale();
  const tr = translator(locale);
  const t = (k: string, p?: Record<string, string | number>) => tr(`email.campaigns.${k}`, p);
  const soft = softTranslator(locale);
  const db = await getAppDb();
  const now = new Date();
  const canSend = hasPermission(actor, "campaigns.send");
  const labels = catalogueSection(locale, "email.campaigns");
  const list = await listCampaigns(db, { ...(status ? { status } : {}), ...(q ? { q } : {}), page });
  const progress = new Map((await loadSendProgress(db, list.items.filter((c) => c.status !== "draft" && c.status !== "cancelled").map((c) => c.id), now)).map((p) => [p.id, p]));
  const dateFmt = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", dateStyle: "medium", timeStyle: "short" });
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const errorKey = sp.error ? `email.campaigns.errors.${sp.error.replace(/[^a-z_]/g, "")}` : null;
  const errorText = errorKey ? (soft(errorKey) === errorKey ? t("errors.generic") : soft(errorKey)) : null;
  const href = (patch: Record<string, string | undefined>): Route => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q, status, ...patch })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/admin/campaigns?${s}` : "/admin/campaigns";
  };
  const rare = status && !(TABS as readonly string[]).includes(status) ? status : undefined;

  return (
    <div className="grid gap-4">
      <EmailHeader active="campaigns" canWrite={canWrite} tr={tr} />
      {errorText ? <Notice tone="bad">{errorText}</Notice> : null}

      <ListToolbar
        labels={listToolbarLabels(tr)}
        search={{ placeholder: t("search_placeholder"), defaultValue: q, label: t("search") }}
        filters={{
          count: rare ? 1 : 0,
          children: (
            <Field label={t("col_status")}>
              <select id="campaigns-status" name="status" defaultValue={status ?? ""} className={fieldClass}>
                <option value="">{t("all_statuses")}</option>
                {CAMPAIGN_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`status_${s}`)}
                  </option>
                ))}
              </select>
            </Field>
          ),
        }}
        chips={{
          label: t("col_status"),
          items: [
            { key: "all", label: t("all_statuses"), href: href({ status: undefined }), active: !status },
            ...TABS.map((s) => ({ key: s, label: t(`status_${s}`), href: href({ status: s }), active: status === s })),
          ],
        }}
        applied={rare ? [{ key: "status", label: t("col_status"), value: t(`status_${rare}`), href: href({ status: undefined }) }] : []}
      />

      {list.items.length === 0 ? (
        <EmptyState title={q || status ? t("empty_filtered") : t("empty")} />
      ) : (
        <Surface flush data-testid="campaigns-list">
          <div className="overflow-x-auto">
            <table className="w-full text-[0.8125rem]">
              <caption className="sr-only">{tr("email.nav.campaigns")}</caption>
              <thead className="bg-[#faf9f6]">
                <tr className="border-b border-border">
                  <th scope="col" className={th}>{t("col_name")}</th>
                  <th scope="col" className={cn(th, "md:w-32")}>{t("col_status")}</th>
                  <th scope="col" className={cn(th, "hidden w-40 lg:table-cell")}>{t("col_date")}</th>
                  <th scope="col" className={cn(th, "hidden w-44 sm:table-cell")}>{t("col_progress")}</th>
                  <th scope="col" className={cn(th, "hidden w-28 text-right xl:table-cell")}>{t("col_open_rate")}</th>
                  <th scope="col" className={cn(th, "hidden w-24 text-right xl:table-cell")}>{t("col_click_rate")}</th>
                  {canWrite ? (
                    <th scope="col" className={cn(th, "md:w-44")}>
                      <span className="sr-only">{t("col_actions")}</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {list.items.map((c) => {
                  const at = c.finishedAt ?? c.startedAt ?? c.scheduledAt;
                  const sending = progress.get(c.id);
                  return (
                    <tr key={c.id} data-campaign-id={c.id} className={rowClass}>
                      <td className={td}>
                        <span className="grid leading-tight">
                          <Link href={`/admin/campaigns/${c.id}`} className={cn(rowLink, "font-semibold hover:underline")}>
                            {c.name}
                          </Link>
                          <span className="line-clamp-2 max-w-[28rem] text-[0.75rem] text-muted-foreground" title={c.segmentName ?? undefined}>
                            {t(`purpose_${c.purpose}`)}
                            {c.segmentName ? ` · ${c.segmentName}` : ""}
                          </span>
                        </span>
                      </td>
                      <td className={td}>
                        <StatusPill tone={CAMPAIGN_TONE[c.status]} live={c.status === "sending" || c.status === "planning"}>{t(`status_${c.status}`)}</StatusPill>
                      </td>
                      <td className={cn(td, "hidden whitespace-nowrap lg:table-cell")}>{at ? dateFmt.format(at) : <span className="text-muted-foreground">–</span>}</td>
                      <td className={cn(td, "hidden sm:table-cell")}>{sending ? <SendProgress initial={sending} due={!!c.scheduledAt && c.scheduledAt <= now} locale={locale} labels={labels} /> : <span className="text-muted-foreground">–</span>}</td>
                      <td className={cn(td, "hidden text-right tabular-nums xl:table-cell")}>{pct(c.openRate)}</td>
                      <td className={cn(td, "hidden text-right tabular-nums xl:table-cell")}>{pct(c.clickRate)}</td>
                      {canWrite ? (
                        <td className={cn(td, "text-right")}>
                          <span className={cn(aboveRow, "inline-flex items-center justify-end gap-3")}>
                            <form action={duplicate} className="hidden md:block">
                              <input type="hidden" name="campaignId" value={c.id} />
                              <button type="submit" className="text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
                                {t("duplicate")}
                              </button>
                            </form>
                            {canSend && c.status === "draft" ? <SendDialog campaignId={c.id} name={c.name} locale={locale} labels={labels} /> : null}
                          </span>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
      {pages > 1 ? (
        <nav className="flex items-center gap-2" aria-label={t("pagination")}>
          {page > 1 ? <SecondaryAction href={href({ page: String(page - 1) })}>{t("previous")}</SecondaryAction> : null}
          <span className="text-[0.8125rem] text-muted-foreground">{t("page_of", { page, pages })}</span>
          {page < pages ? <SecondaryAction href={href({ page: String(page + 1) })}>{t("next")}</SecondaryAction> : null}
        </nav>
      ) : null}
    </div>
  );
}
