"use server";
/**
 * email server actions (email spec section 4 "Server actions (staff)", all through `action()`).
 * email-P5: the template store. Each handler writes its own `audit_log` row with the spec's audit
 * name (`email.template_create`, `email.template_publish`, `email.template_archive`,
 * `email.test_send`), so the wrapper's automatic row is off; draft saves are not audited.
 *
 * - `createTemplate` (`email.write`): a marketing template with an empty draft.
 * - `saveTemplateDraft` (`email.write`): saves the one draft (created from the current version on
 *   the first edit of a published template); stale `draftUpdatedAt` answers `conflict`.
 * - `publishTemplateVersion` (`email.send`): completeness, tokens, footer, MJML compile; returns
 *   the accessibility and size warnings.
 * - `archiveTemplate` (`email.send`), `duplicateTemplate` (`email.write`).
 * - `sendTestEmail` (`email.write`; `persons.read` too for a real contact): staff addresses only.
 * - `uploadImage` (`email.write`): an editor image as a public `files` row of kind `image`
 *   through platform's `storeFile` (`image/png|jpeg|gif|webp`, at most 2 MB, rule 22), audited
 *   `files.upload_image` like platform's own upload action.
 * - `previewTemplate` (`email.write`, read-only): the editor's live preview.
 * - `listEmailContent`, `resolveEmailContent` (`email.write`, read-only): the editor's "BEAM
 *   content" library, its pickers and the cards on the canvas (`server/content-library.ts`);
 *   `previewUpcomingList`, the rows an upcoming list shows today.
 * - `listEmailSections`, `saveEmailSection`, `renameEmailSection`, `deleteEmailSection`
 *   (`email.write`): the builder's saved sections (`server/sections.ts`).
 *
 * email-P6, campaigns (`server/campaigns.ts`; each handler audits itself with the spec's name):
 * - `createCampaign`, `updateCampaign` (draft only), `duplicateCampaign` (`email.write`).
 * - `scheduleCampaign` (rule 26 checks, publishes the draft, enqueues `campaign.plan`),
 *   `unscheduleCampaign`, `refreshAudience`, `removeRecipient`, `restoreRecipient`,
 *   `pauseCampaign`, `resumeCampaign` (the campaign name after a bounce-rate pause),
 *   `stopCampaign`, `cancelCampaign` (`campaigns.send`).
 * - `estimateAudience` and `estimateAudienceRule` (`email.write`, read-only): the Audience step's live
 *   estimate of a saved audience or of the filters; `setCampaignAudienceRule` saves the filters.
 *
 * email-P7, messages and reports:
 * - `resendMessage` (`persons.write`; reception and customer service resend a booking
 *   confirmation or receipt at the desk): a transactional message in `sent`, `delivered`,
 *   `bounced` or `failed` is queued again as a new message with key `<original>:manual:<n>`, the
 *   same template version, data, context and attachments, to the person's current address.
 *   Refused for campaign, automation and test messages and while the address is suppressed
 *   (`hard_bounce`, `complaint` or `erased`, scope `all`). Audited `email.message_resend`.
 * - `cancelScheduledMessage` (`email.send`): rule 59 for a `queued` message with a future
 *   `send_at`. Audited `email.message_cancel`.
 * - `exportCampaignReport` (`reports.read` or `email.write`, read-only): the report's CSV.
 *
 * email-P10, R4 AI drafts (`server/ai-draft.ts`; each handler audits itself):
 * - `requestAiDraft` (`email.write` + `ai.use`): queues an `ai.draft_email` job for a brief.
 * - `acceptAiDraft` (`email.write` + `ai.use`): a ready draft becomes a `draft` campaign with the
 *   AI content in its template's draft version; never scheduled.
 * - `discardAiDraft` (`email.write`).
 */
import { z } from "zod";
import {
  ArchiveTemplateInput,
  CancelCampaignInput,
  CreateCampaignInput,
  DuplicateCampaignInput,
  GetAudienceEstimateInput,
  MarketingPurposeSchema,
  PauseCampaignInput,
  RefreshAudienceInput,
  RemoveRecipientInput,
  RestoreRecipientInput,
  ResumeCampaignInput,
  ScheduleCampaignInput,
  StopCampaignInput,
  UnscheduleCampaignInput,
  UpdateCampaignInput,
  CreateTemplateInput,
  DuplicateTemplateInput,
  GetPreviewInput,
  PublishTemplateVersionInput,
  SaveTemplateDraftInput,
  SendTestEmailInput,
} from "@beam/core/email";
import { emailHash, SegmentRuleSchema } from "@beam/core/crm";
import { ForbiddenError } from "@beam/core/errors";
import { CancelScheduledMessageInput, ResendMessageInput } from "@beam/core/email";
import { emailMessages, jobs, persons, suppressions } from "@beam/db/schema";
import { action, scheduleJobs } from "@/lib/action";
import { actorHasPermission, and, eq, inArray, NotFoundError, sql, ValidationError, type Ctx } from "@/lib/ctx";
import { rowsOf } from "@/lib/sensitive";
import { checkSegmentDefinition, findSegmentByRule, saveSegment, segmentRuleAudienceSql } from "@/modules/crm/api";
import { storeFile } from "@/modules/platform/api";
import { cancelScheduledMessage as cancelMessage } from "./api";
import { campaignReportCsv, getPreview, RESENDABLE_STATUSES } from "./queries";
import { COMPLAINT_EXEMPT_TEMPLATES, queueMessage, SEND_PRIORITY } from "./server/send";
import {
  campaignVersion,
  cancelCampaignRecord,
  createCampaignRecord,
  dueCampaignJobs,
  duplicateCampaignRecord,
  loadCampaignCheck,
  loadSendProgress,
  pauseCampaignRecord,
  refreshAudienceRecord,
  removeRecipientRecord,
  restoreRecipientRecord,
  resumeCampaignRecord,
  scheduleCampaignRecord,
  stopCampaignRecord,
  unscheduleCampaignRecord,
  updateCampaignRecord,
} from "./server/campaigns";
import { AcceptAiDraftInput, acceptAiDraftRecord, DiscardAiDraftInput, discardAiDraftRecord, RequestAiDraftInput, requestAiDraftRecord } from "./server/ai-draft";
import { listContent, ListContentInput, resolveContent, ResolveContentInput, resolveUpcoming, UpcomingListInput } from "./server/content-library";
import { getAudienceEstimate, getAudienceSample, type AudienceInput } from "./server/plan";
import { deleteSectionRecord, DeleteSectionInput, listSections, renameSectionRecord, RenameSectionInput, saveSectionRecord, SaveSectionInput, type EmailSection } from "./server/sections";
import {
  archiveTemplateRecord,
  createTemplateRecord,
  duplicateTemplateRecord,
  publishTemplateRecord,
  renameTemplateRecord,
  saveTemplateDraftRecord,
  sendTestEmailRecord,
} from "./server/templates";

export const createTemplate = action(
  { name: "email.template_create", audience: "staff", permission: "email.write", input: CreateTemplateInput, audit: false },
  (ctx, input) => createTemplateRecord(ctx, input),
);

export const saveTemplateDraft = action(
  { name: "email.template_save", audience: "staff", permission: "email.write", input: SaveTemplateDraftInput, audit: false },
  (ctx, input) => saveTemplateDraftRecord(ctx, input),
);

export const publishTemplateVersion = action(
  { name: "email.template_publish", audience: "staff", permission: "email.send", input: PublishTemplateVersionInput, audit: false },
  (ctx, input) => publishTemplateRecord(ctx, input),
);

export const archiveTemplate = action(
  { name: "email.template_archive", audience: "staff", permission: "email.send", input: ArchiveTemplateInput, audit: false },
  (ctx, input) => archiveTemplateRecord(ctx, input),
);

/** The builder's top bar: a marketing template's name, changed in place (`email.write`; audited `email.template_rename`). */
export const renameTemplate = action(
  { name: "email.template_rename", audience: "staff", permission: "email.write", input: z.object({ templateId: z.uuid(), name: z.string().trim().min(1).max(160) }), audit: false },
  (ctx, input) => renameTemplateRecord(ctx, input),
);

export const duplicateTemplate = action(
  { name: "email.template_duplicate", audience: "staff", permission: "email.write", input: DuplicateTemplateInput, audit: false },
  (ctx, input) => duplicateTemplateRecord(ctx, input),
);

export const sendTestEmail = action(
  { name: "email.test_send", audience: "staff", permission: "email.write", input: SendTestEmailInput, audit: false },
  (ctx, input) => sendTestEmailRecord(ctx, input),
);

export const previewTemplate = action(
  {
    name: "email.template_preview",
    audience: "staff",
    permission: "email.write",
    input: GetPreviewInput.extend({ versionId: z.uuid().optional() }),
    audit: false,
  },
  async (ctx, input) => {
    const { versionId, ...args } = input;
    return getPreview(ctx.tx, args, { canReadPersons: actorHasPermission(ctx.actor, "persons.read"), ...(versionId ? { versionId } : {}) });
  },
);

/** The editor's "BEAM content" library and pickers (read-only): upcoming events and sessions, shop products and webinars. */
export const listEmailContent = action(
  { name: "email.content_list", audience: "staff", permission: "email.write", input: ListContentInput, audit: false },
  (ctx, input) => listContent(ctx.tx, input, ctx.now),
);

/** The cards of the products, sessions and webinars an open document already points at (read-only). */
export const resolveEmailContent = action(
  { name: "email.content_resolve", audience: "staff", permission: "email.write", input: ResolveContentInput, audit: false },
  (ctx, input) => resolveContent(ctx.tx, input, ctx.now),
);

/** The rows an `upcoming` block shows right now, for the canvas (read-only): the same rule the preview and the send apply. */
export const previewUpcomingList = action(
  { name: "email.upcoming_preview", audience: "staff", permission: "email.write", input: UpcomingListInput, audit: false },
  async (ctx, input) => (await resolveUpcoming(ctx.tx, input, ctx.now)).map((row) => ({ id: row.id, title: row.title, startsAt: row.startsAt.toISOString(), location: row.location ?? null })),
);

/**
 * Saved sections of the builder (`server/sections.ts`): shared by every staff member with
 * `email.write`, who can save, rename and delete them; each write is audited under its name.
 */
export const listEmailSections = action({ name: "email.section_list", audience: "staff", permission: "email.write", input: z.object({}), audit: false }, (ctx) => listSections(ctx.tx));
export const saveEmailSection = action(
  { name: "email.section_save", audience: "staff", permission: "email.write", input: SaveSectionInput, audit: { entityType: "email_section", entityId: (_i, o: EmailSection) => o.id } },
  (ctx, input) => saveSectionRecord(ctx, input),
);
export const renameEmailSection = action(
  { name: "email.section_rename", audience: "staff", permission: "email.write", input: RenameSectionInput, audit: { entityType: "email_section", entityId: (i) => i.sectionId } },
  (ctx, input) => renameSectionRecord(ctx, input),
);
export const deleteEmailSection = action(
  { name: "email.section_delete", audience: "staff", permission: "email.write", input: DeleteSectionInput, audit: { entityType: "email_section", entityId: (i) => i.sectionId } },
  (ctx, input) => deleteSectionRecord(ctx, input),
);

/** Editor images may be at most 5 MB (owner, December 2026; the editor scales photos down and refuses larger files before upload). */
const MAX_EDITOR_IMAGE_BYTES = 5 * 1024 * 1024;
const EDITOR_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export const uploadImage = action(
  { name: "files.upload_image", audience: "staff", permission: "email.write", input: z.instanceof(FormData), audit: false },
  async (ctx, form): Promise<{ fileId: string; url: string }> => {
    const file = form.get("file");
    if (!(file instanceof Blob)) throw new ValidationError("file_required", { file: "required" });
    if (file.size > MAX_EDITOR_IMAGE_BYTES) throw new ValidationError("file_too_large", { file: "too_large" });
    if (!(EDITOR_IMAGE_TYPES as readonly string[]).includes(file.type)) throw new ValidationError("image_type_not_allowed", { file: "type_not_allowed" });
    const name = (file as Blob & { name?: string }).name ?? "image";
    const { fileId, sha256 } = await storeFile(ctx, { kind: "image", name, mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()), isPublic: true });
    await ctx.audit({ action: "files.upload_image", entityType: "files", entityId: fileId, newValue: { name, mime: file.type, size_bytes: file.size, sha256 } });
    return { fileId, url: `/api/public/files/${fileId}` };
  },
);

// ---------------------------------------------------------------------------
// Campaigns (email-P6)
// ---------------------------------------------------------------------------

export const createCampaign = action(
  { name: "email.campaign_create", audience: "staff", permission: "email.write", input: CreateCampaignInput, audit: false },
  (ctx, input) => createCampaignRecord(ctx, input),
);

export const updateCampaign = action(
  { name: "email.campaign_update", audience: "staff", permission: "email.write", input: UpdateCampaignInput, audit: false },
  (ctx, input) => updateCampaignRecord(ctx, input),
);

export const duplicateCampaign = action(
  { name: "email.campaign_duplicate", audience: "staff", permission: "email.write", input: DuplicateCampaignInput, audit: false },
  (ctx, input) => duplicateCampaignRecord(ctx, input),
);

export const scheduleCampaign = action(
  { name: "email.campaign_schedule", audience: "staff", permission: "campaigns.send", input: ScheduleCampaignInput, audit: false },
  (ctx, input) => scheduleCampaignRecord(ctx, input),
);

export const unscheduleCampaign = action(
  { name: "email.campaign_unschedule", audience: "staff", permission: "campaigns.send", input: UnscheduleCampaignInput, audit: false },
  (ctx, input) => unscheduleCampaignRecord(ctx, input),
);

export const refreshAudience = action(
  { name: "email.campaign_refresh", audience: "staff", permission: "campaigns.send", input: RefreshAudienceInput, audit: false },
  (ctx, input) => refreshAudienceRecord(ctx, input),
);

export const removeRecipient = action(
  { name: "email.recipient_remove", audience: "staff", permission: "campaigns.send", input: RemoveRecipientInput, audit: false },
  (ctx, input) => removeRecipientRecord(ctx, input),
);

export const restoreRecipient = action(
  { name: "email.recipient_restore", audience: "staff", permission: "campaigns.send", input: RestoreRecipientInput, audit: false },
  (ctx, input) => restoreRecipientRecord(ctx, input),
);

export const pauseCampaign = action(
  { name: "email.campaign_pause", audience: "staff", permission: "campaigns.send", input: PauseCampaignInput, audit: false },
  (ctx, input) => pauseCampaignRecord(ctx, input),
);

export const resumeCampaign = action(
  { name: "email.campaign_resume", audience: "staff", permission: "campaigns.send", input: ResumeCampaignInput, audit: false },
  (ctx, input) => resumeCampaignRecord(ctx, input),
);

export const stopCampaign = action(
  { name: "email.campaign_stop", audience: "staff", permission: "campaigns.send", input: StopCampaignInput, audit: false },
  (ctx, input) => stopCampaignRecord(ctx, input),
);

export const cancelCampaign = action(
  { name: "email.campaign_cancel", audience: "staff", permission: "campaigns.send", input: CancelCampaignInput, audit: false },
  (ctx, input) => cancelCampaignRecord(ctx, input),
);

/** What the Send pop-up of the newsletters list shows: the checks of rule 26 and who can be reached. */
export const checkCampaignSend = action(
  { name: "email.campaign_send_check", audience: "staff", permission: "campaigns.send", input: z.object({ campaignId: z.uuid() }), audit: false },
  async (ctx, input) => {
    const check = await loadCampaignCheck(ctx.tx, input.campaignId);
    if (!check) throw new NotFoundError("campaign_not_found");
    return { version: await campaignVersion(ctx.tx, input.campaignId), checks: check.checks, audience: check.segment?.name ?? null, reachable: check.estimate?.reachable ?? 0 };
  },
);

/**
 * The live progress bar (`ui/campaign/SendProgress.tsx`). Someone is watching, so the due jobs of
 * these campaigns also run right after the answer instead of at the next tick; the job runner
 * claims each job once, whoever starts it.
 */
export const getSendProgress = action(
  { name: "email.campaign_progress", audience: "staff", input: z.object({ campaignIds: z.array(z.uuid()).min(1).max(50) }), audit: false },
  async (ctx, input) => {
    if (!actorHasPermission(ctx.actor, "email.write") && !actorHasPermission(ctx.actor, "reports.read")) throw new ForbiddenError("forbidden: email.write", "email.write");
    scheduleJobs(await dueCampaignJobs(ctx.tx, input.campaignIds));
    return loadSendProgress(ctx.tx, input.campaignIds, ctx.now);
  },
);

/** Names only for who may read persons. */
const estimateWithNames = async (ctx: Ctx, input: AudienceInput) => ({
  ...(await getAudienceEstimate(ctx.tx, input)),
  sample: actorHasPermission(ctx.actor, "persons.read") ? await getAudienceSample(ctx.tx, input) : [],
});

export const estimateAudience = action(
  { name: "email.audience_estimate", audience: "staff", permission: "email.write", input: GetAudienceEstimateInput, audit: false },
  (ctx, input) => estimateWithNames(ctx, input),
);

const AudienceRuleInput = z.object({ definition: SegmentRuleSchema, excludeSegmentIds: z.array(z.uuid()).max(20).default([]) });

/** The same estimate for the filters of the Audience step, before anything is saved. */
export const estimateAudienceRule = action(
  { name: "email.audience_rule_estimate", audience: "staff", permission: "email.write", input: AudienceRuleInput.extend({ purpose: MarketingPurposeSchema }), audit: false },
  async (ctx, input) => {
    await checkSegmentDefinition(ctx.tx, input);
    return estimateWithNames(ctx, { purpose: input.purpose, audience: segmentRuleAudienceSql(input.definition, input.excludeSegmentIds, ctx.now) });
  },
);

/** Aims the newsletter at the chosen filters: the saved audience with the same rule, or a new one. */
export const setCampaignAudienceRule = action(
  {
    name: "email.campaign_audience_rule",
    audience: "staff",
    permission: "email.write",
    input: AudienceRuleInput.extend({ campaignId: z.uuid(), expectedVersion: z.number().int().min(1), name: z.string().trim().min(1).max(200) }),
    audit: false,
  },
  async (ctx, input) => {
    const segmentId =
      (await findSegmentByRule(ctx.tx, input.definition)) ?? (await saveSegment(ctx, { name: input.name, kind: "dynamic", definition: input.definition, excludeSegmentIds: [] })).id;
    return updateCampaignRecord(ctx, {
      campaignId: input.campaignId,
      expectedVersion: input.expectedVersion,
      segmentId,
      excludeSegmentIds: input.excludeSegmentIds.filter((id) => id !== segmentId),
    });
  },
);

// ---------------------------------------------------------------------------
// Messages and reports (email-P7)
// ---------------------------------------------------------------------------

/** The root idempotency key of a message: a resend of a resend counts from the original. */
const rootKey = (key: string) => key.replace(/(:manual:\d+)+$/, "");

async function resendMessageRecord(ctx: Ctx, input: { messageId: string }): Promise<{ messageId: string }> {
  const tx = ctx.tx;
  const [m] = await tx.select().from(emailMessages).where(eq(emailMessages.id, input.messageId)).for("update");
  if (!m) throw new NotFoundError("email_message_not_found");
  if (m.kind !== "transactional") throw new ValidationError("not_transactional", { messageId: "not_transactional" });
  if (!(RESENDABLE_STATUSES as readonly string[]).includes(m.status)) throw new ValidationError("not_resendable", { messageId: "not_resendable" });
  // `props` are purged 30 days after sending (`email.purge_props`): the data to render is gone.
  if (m.props === null) throw new ValidationError("data_expired", { messageId: "data_expired" });

  let to = m.toEmail;
  if (m.personId) {
    const [p] = await tx.select({ email: persons.email, erasedAt: persons.erasedAt }).from(persons).where(eq(persons.id, m.personId));
    if (p?.erasedAt) throw new ValidationError("person_erased", { messageId: "person_erased" });
    to = p?.email ?? m.toEmail;
  }
  to = to?.trim() || null;
  if (!to) throw new ValidationError("no_recipient", { messageId: "no_recipient" });

  const [job] = await tx.select({ payload: jobs.payload }).from(jobs).where(eq(jobs.idempotencyKey, `email:${m.id}`));
  const [tpl] = m.templateVersionId
    ? rowsOf<{ slug: string }>(
        await tx.execute(sql`select t.slug from email_template_versions v join email_templates t on t.id = v.template_id where v.id = ${m.templateVersionId}::uuid`),
      )
    : [];
  const template = (job?.payload as { template?: string } | undefined)?.template ?? tpl?.slug ?? "(none)";

  const reasons = (COMPLAINT_EXEMPT_TEMPLATES as readonly string[]).includes(template) ? (["hard_bounce", "erased"] as const) : (["hard_bounce", "complaint", "erased"] as const);
  const [suppressed] = await tx
    .select({ id: suppressions.id })
    .from(suppressions)
    .where(and(eq(suppressions.emailHash, emailHash(to)), eq(suppressions.scope, "all"), inArray(suppressions.reason, [...reasons])))
    .limit(1);
  if (suppressed) throw new ValidationError("address_suppressed", { messageId: "address_suppressed" });

  const root = rootKey(m.idempotencyKey);
  const [prior] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(emailMessages)
    .where(sql`${emailMessages.idempotencyKey} like ${`${root.replace(/[\\%_]/g, (x) => `\\${x}`)}:manual:%`}`);
  const key = `${root}:manual:${Number(prior?.n ?? 0) + 1}`;

  const queued = await queueMessage(
    ctx,
    {
      personId: m.personId,
      toEmail: to,
      kind: "transactional",
      fromDomain: "mail.beam.be",
      templateVersionId: m.templateVersionId,
      locale: m.locale,
      props: m.props ?? {},
      context: m.context,
      attachments: m.attachments,
      replyTo: m.replyTo,
      extraHeaders: m.extraHeaders,
      sendAt: null,
      idempotencyKey: key,
      status: "queued",
    },
    { template, priority: SEND_PRIORITY.transactional, always: true },
  );
  await ctx.audit({
    action: "email.message_resend",
    entityType: "email_message",
    entityId: queued.emailMessageId,
    oldValue: { email_message_id: m.id },
    newValue: { email_message_id: queued.emailMessageId, idempotency_key: key, template },
  });
  return { messageId: queued.emailMessageId };
}

export const resendMessage = action(
  { name: "email.message_resend", audience: "staff", permission: "persons.write", input: ResendMessageInput, audit: false },
  (ctx, input) => resendMessageRecord(ctx, input),
);

export const cancelScheduledMessage = action(
  { name: "email.message_cancel", audience: "staff", permission: "email.send", input: CancelScheduledMessageInput, audit: false },
  async (ctx, input) => {
    const [m] = await ctx.tx.select({ id: emailMessages.id, status: emailMessages.status, sendAt: emailMessages.sendAt }).from(emailMessages).where(eq(emailMessages.id, input.messageId));
    if (!m) throw new NotFoundError("email_message_not_found");
    if (m.status !== "queued" || !m.sendAt || m.sendAt <= ctx.now) throw new ValidationError("not_scheduled", { messageId: "not_scheduled" });
    const result = await cancelMessage(ctx, { messageId: m.id });
    if (result.cancelled) {
      await ctx.audit({ action: "email.message_cancel", entityType: "email_message", entityId: m.id, oldValue: { status: "queued" }, newValue: { status: "failed", error: "cancelled" } });
    }
    return { ok: result.cancelled };
  },
);

export const exportCampaignReport = action(
  { name: "email.report_export", audience: "staff", permission: "reports.read", input: z.object({ campaignId: z.uuid() }), audit: false },
  async (ctx, input): Promise<{ filename: string; csv: string }> => ({
    filename: `campaign-${input.campaignId}.csv`,
    csv: await campaignReportCsv(ctx.tx, input.campaignId),
  }),
);

// ---------------------------------------------------------------------------
// AI drafts (email-P10, R4). The wrapper checks `email.write`; the handlers require `ai.use`.
// ---------------------------------------------------------------------------

export const requestAiDraft = action(
  { name: "email.ai_draft_request", audience: "staff", permission: "email.write", input: RequestAiDraftInput, audit: false },
  async (ctx, input): Promise<{ draftId: string }> => ({ draftId: (await requestAiDraftRecord(ctx, input)).draftId }),
);

export const acceptAiDraft = action(
  { name: "email.ai_draft_accept", audience: "staff", permission: "email.write", input: AcceptAiDraftInput, audit: false },
  (ctx, input) => acceptAiDraftRecord(ctx, input),
);

export const discardAiDraft = action(
  { name: "email.ai_draft_discard", audience: "staff", permission: "email.write", input: DiscardAiDraftInput, audit: false },
  (ctx, input) => discardAiDraftRecord(ctx, input),
);
