import { notFound } from "next/navigation";
import { Alert, AlertDescription } from "@beam/ui";
import { brusselsParts, emptyDocument } from "@beam/core/email";
import { hasPermission, requireStaff } from "@/lib/auth";
import { getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { getSegmentDetail, getSegmentSummaries } from "@/modules/crm/api";
import { listTags } from "@/modules/crm/queries";
import { Surface } from "@/modules/platform/ui/admin-kit";
import { sendTestEmail } from "@/modules/email/actions";
import { filtersOf } from "@/modules/email/audience-filters";
import { catalogueSection, getCampaign, getCampaignReport, getEditorFrame, getTemplate, loadSendProgress, staffEmailOf } from "@/modules/email/queries";
import { CampaignReport } from "@/modules/email/ui/CampaignReport";
import { AudiencePicker } from "@/modules/email/ui/campaign/AudiencePicker";
import { CAMPAIGN_STEPS, CampaignStepper, clab, type CampaignStep } from "@/modules/email/ui/campaign/CampaignStepper";
import { ReviewChecklist } from "@/modules/email/ui/campaign/ReviewChecklist";
import { SchedulePanel } from "@/modules/email/ui/campaign/SchedulePanel";
import { SendProgress } from "@/modules/email/ui/campaign/SendProgress";
import { BlockEditor } from "@/modules/email/ui/editor/BlockEditor";
import { TestSendDialog } from "@/modules/email/ui/editor/TestSendDialog";
import { CampaignHeader } from "./campaign-header";

/** `YYYY-MM-DDTHH:mm` of an instant in Brussels (the datetime-local value). */
function localValue(at: Date): string {
  const p = brusselsParts(at);
  return `${p.date}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** True when the date lies ahead of this request. */
const isAhead = (at: Date | null): at is Date => !!at && at.getTime() > Date.now();

/**
 * `/admin/campaigns/[id]` (edit `email.write`; schedule and controls `campaigns.send`, hidden and
 * server-refused otherwise; `reports.read` reads), email spec section 5. A draft has three steps:
 * Content (the block editor of the campaign's template; scheduling publishes the draft), Audience
 * (with the live estimate) and Send (what is still missing beside now or later). Once it left
 * `draft`, one overview: the live progress and the results below it.
 */
export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const actor = await requireStaff();
  const canWrite = hasPermission(actor, "email.write");
  const canReports = hasPermission(actor, "reports.read");
  if (!canWrite && !canReports) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const db = await getAppDb();
  const detail = await getCampaign(db, id);
  if (!detail) notFound();
  const { campaign: c, template, review } = detail;
  const locale = await adminLocale();
  const tr = translator(locale);
  const labels = catalogueSection(locale, "email.campaigns");
  const editorLabels = catalogueSection(locale, "email.editor");
  const localeNames = { "nl-BE": tr("email.editor.locale_nl"), "fr-BE": tr("email.editor.locale_fr"), en: tr("email.editor.locale_en") };
  const header = <CampaignHeader detail={detail} actor={actor} active="overview" backLabel={tr("email.nav.campaigns")} locale={locale} labels={labels} />;

  if (c.status !== "draft") {
    const [[progress], report] = await Promise.all([loadSendProgress(db, [c.id], new Date()), getCampaignReport(db, c.id, { unmasked: hasPermission(actor, "persons.read") })]);
    return (
      <div className="grid gap-4" data-campaign-status={c.status}>
        {header}
        {c.status === "paused" && c.pausedReason ? (
          <Alert variant={c.pausedReason === "bounce_rate" ? "destructive" : "default"}>
            <AlertDescription>{clab(labels, `paused_${c.pausedReason}`)}</AlertDescription>
          </Alert>
        ) : null}
        {progress && c.status !== "sent" && c.status !== "cancelled" ? (
          <Surface data-testid="campaign-progress">
            <SendProgress initial={progress} due={!isAhead(c.scheduledAt)} locale={locale} labels={labels} size="card" />
          </Surface>
        ) : null}
        {report && report.stats.sent > 0 ? <CampaignReport report={report} locale={locale} labels={catalogueSection(locale, "email.report")} localeNames={localeNames} canExport={canReports} /> : null}
      </div>
    );
  }

  const canSend = hasPermission(actor, "campaigns.send");
  const ok = (k: string) => review.checks.find((x) => x.key === k)?.ok ?? false;
  const done = { content: ok("content") && ok("locales"), audience: ok("segment"), review: false };
  // `schedule` was a step of its own; old links still land on Send.
  const step: CampaignStep = sp.step === "schedule" ? "review" : ((CAMPAIGN_STEPS.find((s) => s === sp.step) ?? "content") satisfies CampaignStep);
  const templateDetail = step === "content" && canWrite ? await getTemplate(db, template.id) : null;
  const [segments, tags, audience] =
    step === "audience" ? await Promise.all([getSegmentSummaries(db), listTags(db), c.segmentId ? getSegmentDetail(db, c.segmentId) : null]) : [[], [], null];
  const defaultTo = step === "audience" ? "" : await staffEmailOf(db, actor.userId);

  return (
    <div className="grid gap-4" data-campaign-status={c.status}>
      {header}
      {!canWrite ? <p className="text-sm text-muted-foreground">{clab(labels, "read_only")}</p> : null}
      {c.lastError ? (
        <Alert variant="destructive">
          <AlertDescription>{clab(labels, "last_error", { error: c.lastError })}</AlertDescription>
        </Alert>
      ) : null}
      <CampaignStepper campaignId={c.id} current={step} done={done} labels={labels} />

      {step === "content" && templateDetail?.editing ? (
        <BlockEditor
          templateId={template.id}
          canPublish={false}
          canReadPersons={hasPermission(actor, "persons.read")}
          localeNames={localeNames}
          defaultTo={defaultTo}
          labels={editorLabels}
          mergeFields={templateDetail.mergeFields}
          header={{ name: c.name, status: clab(labels, `status_${c.status}`), rename: { campaignId: c.id, version: c.version } }}
          next={{ href: `/admin/campaigns/${c.id}?step=audience`, label: tr("email.editor.next_audience") }}
          frame={await getEditorFrame(db, templateDetail.template)}
          initial={{
            subject: templateDetail.editing.subject,
            preheader: templateDetail.editing.preheader,
            document: templateDetail.editing.document ?? emptyDocument(),
            draftUpdatedAt: (templateDetail.draftUpdatedAt ?? templateDetail.editing.updatedAt).toISOString(),
            completeness: templateDetail.completeness,
            hasDraft: !!templateDetail.draft,
            hasCurrent: !!templateDetail.current,
          }}
        />
      ) : null}

      {step === "audience" ? (
        <AudiencePicker
          campaignId={c.id}
          version={c.version}
          purpose={c.purpose}
          segments={segments.map((s) => ({ id: s.id, name: s.name, lastCount: s.lastCount }))}
          segmentId={c.segmentId}
          filters={!audience ? {} : audience.kind === "dynamic" && !audience.excludeSegmentIds.length ? filtersOf(audience.definition) : null}
          tags={tags.map((x) => ({ value: x.key, label: x.name[locale] ?? x.key }))}
          excludeSegmentIds={c.excludeSegmentIds}
          editable={canWrite}
          localeNames={localeNames}
          locale={locale}
          labels={labels}
        />
      ) : null}

      {step === "review" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Surface className="grid content-start gap-4">
            <h2 className="text-[0.9375rem] font-semibold">{clab(labels, "review_title")}</h2>
            <ReviewChecklist
              campaignId={c.id}
              checks={review.checks}
              missing={review.missing}
              localeNames={localeNames}
              action={
                canWrite
                  ? {
                      test_send: (
                        <span id="test-send" className="shrink-0">
                          <TestSendDialog
                            templateId={template.id}
                            campaignId={c.id}
                            defaultTo={defaultTo}
                            hasDraft={!!detail.draft}
                            hasCurrent={!!detail.current}
                            canReadPersons={hasPermission(actor, "persons.read")}
                            localeNames={localeNames}
                            sendTestEmail={sendTestEmail}
                            labels={editorLabels}
                            link
                          />
                        </span>
                      ),
                    }
                  : undefined
              }
              labels={labels}
            />
          </Surface>
          <Surface>
            <SchedulePanel
              campaignId={c.id}
              version={c.version}
              {...(isAhead(c.scheduledAt) ? { initialLocal: localValue(c.scheduledAt) } : {})}
              canSchedule={canSend}
              ready={review.checks.every((x) => x.ok)}
              labels={labels}
            />
          </Surface>
        </div>
      ) : null}
    </div>
  );
}
