/**
 * email's cross-module door (email spec section 4 "Cross-module API", 02-data-model section
 * 6.8). Written by platform-P7 with the Wave 0 `sendTransactional`; email-P1 declared every
 * function another module calls with its final signature; email-P3 implements the sending side:
 * `sendTransactional`, `queueMarketingEmail`, `queueAutomationEmail`, `getTemplateInfo`,
 * `getPublishedTemplateInfo`, `listPublishedTemplates`, `seedTemplate`, `getReachability`,
 * `resolveLinkToken`, `listPersonEmails`, `countBlockedMessages` and `cancelScheduledMessage`;
 * email-P4 adds `isSegmentInUse` (crm's archive guard) and `unsubscribeLinksFor` (crm's links of
 * one message: `List-Unsubscribe`, footer links, `{{preferences_url}}` and `{{unsubscribe_url}}`).
 *
 * The queueing functions only write rows and enqueue inside the caller's transaction
 * (`ctx.tx`); they never call Resend and never throw for content problems (rule 39).
 *
 * email-P7 implements `getCampaignStats` (snapshot or `v_campaign_stats`), `getEmailHealth`
 * (rule 38a) and the `PersonEmailHistory` server component for crm's person page (in
 * `ui/PersonEmailHistory.tsx`, see below).
 *
 * email-P8 implements `findLatestMessage` (commerce's checkout recovery attribution, R2).
 *
 * email-P9 implements `getCampaignAttribution` (R3, `v_email_attribution`).
 */
import type { DbOrTx, Tx } from "@beam/db";
import { emailMessages, emailTemplates, emailTemplateVersions } from "@beam/db/schema";
import type { Locale } from "@beam/core/i18n";
import type {
  AutomationEmailInput,
  AutomationEmailResult,
  CampaignStats,
  MarketingPurpose,
  MessageStatus,
  PersonEmailRow,
  SeedTemplateInput,
  SendTransactionalInput,
  TemplateInfo,
  TemplateKind,
} from "@beam/core/email";
import { and, desc, eq, gte, inArray, sql, type Ctx } from "@/lib/ctx";
import * as campaigns from "./server/campaigns";
import * as context from "./server/context";
import * as latestMessage from "./server/latest-message";
import * as linkToken from "./server/link-token";
import * as plan from "./server/plan";
import * as queue from "./server/queue-automation";
import * as segments from "./server/segments";
import * as send from "./server/send";
import * as templateRecords from "./server/templates";
import * as templates from "./server/templates-info";

export { unsubscribeLinksFor, type UnsubscribeLinks, type UnsubscribeLinksInput } from "./server/unsubscribe-links";

export type {
  AutomationEmailInput,
  AutomationEmailResult,
  CampaignStats,
  MarketingPurpose,
  MessageStatus,
  PersonEmailRow,
  SeedTemplateInput,
  SendTransactionalInput,
  TemplateInfo,
} from "@beam/core/email";

/** The idempotency key of the `email.send` job of a message. */
export const emailSendJobKey = send.emailSendJobKey;

/**
 * A draft campaign (with its new draft template) aimed at `segmentId`, by the staff actor of
 * `ctx` (ops' "fill this session"). Nothing is scheduled or sent; staff finish it on the campaign page.
 */
export async function createCampaignDraft(ctx: Ctx, input: { name: string; purpose: MarketingPurpose; segmentId: string }): Promise<{ campaignId: string }> {
  const { campaignId } = await campaigns.createCampaignRecord(ctx, { name: input.name, purpose: input.purpose });
  await campaigns.updateCampaignRecord(ctx, { campaignId, expectedVersion: 1, segmentId: input.segmentId });
  return { campaignId };
}

/** Queues one transactional email in the caller's transaction. The same `key` twice is one message and one job. */
export function sendTransactional(ctx: Ctx, input: SendTransactionalInput): Promise<{ emailMessageId: string; jobId: string }> {
  return send.sendTransactional(ctx, input);
}

/** Marketing templates, and registry templates with `loadProps` sent as a commercial message (rule 39a, D54). */
export function queueMarketingEmail(ctx: Ctx, input: AutomationEmailInput): Promise<AutomationEmailResult> {
  return queue.queueMarketingEmail(ctx, input);
}

/** Transactional templates sent by automation steps (rule 39a). */
export function queueAutomationEmail(ctx: Ctx, input: AutomationEmailInput): Promise<AutomationEmailResult> {
  return queue.queueAutomationEmail(ctx, input);
}

/** The current published version of a template. */
export function getTemplateInfo(db: DbOrTx, slug: string): Promise<TemplateInfo | null> {
  return templates.getTemplateInfo(db, slug);
}

export function getPublishedTemplateInfo(db: DbOrTx, slugs: string[]): Promise<Map<string, TemplateInfo>> {
  return templates.getPublishedTemplateInfo(db, slugs);
}

/** crm preference and unsubscribe routes; never writes. */
export function resolveLinkToken(
  db: DbOrTx,
  token: string,
): Promise<{ emailMessageId: string; personId: string; purpose: MarketingPurpose | null; locale: Locale; sentAt: Date } | null> {
  return linkToken.resolveLinkToken(db, token);
}

export function listPublishedTemplates(
  db: DbOrTx,
  q?: string,
): Promise<{ slug: string; name: string; kind: TemplateKind; purpose: MarketingPurpose | null; locales: Locale[] }[]> {
  return templates.listPublishedTemplates(db, q);
}

/** Creates the template and a published version 1 when the slug is absent; never touches an existing slug. */
export function seedTemplate(tx: Tx, input: SeedTemplateInput): Promise<{ templateId: string; created: boolean }> {
  return templates.seedTemplate(tx, input);
}

export function getReachability(
  tx: DbOrTx,
  personId: string,
  purpose: MarketingPurpose,
): Promise<{ isReachable: boolean; blockedReason: "erased" | "no_email" | "restricted" | "suppressed" | "withdrawn" | "no_consent" | null }> {
  return context.getReachability(tx, personId, purpose);
}

/**
 * R2, commerce (checkout recovery attribution): the newest message the person got from any
 * version of `templateSlug` created after `after` (strict), test sends excluded; null when none.
 */
export function findLatestMessage(
  db: DbOrTx,
  input: { personId: string; templateSlug: string; after: Date },
): Promise<{ emailMessageId: string; status: MessageStatus; sentAt: Date | null; clickedAt: Date | null } | null> {
  return latestMessage.findLatestMessage(db, input);
}

/** Rule 59: a still-queued message becomes `failed` with `cancelled`; `email.send` then skips it. */
export function cancelScheduledMessage(ctx: Ctx, input: { messageId: string }): Promise<{ cancelled: boolean }> {
  return send.cancelScheduledMessage(ctx, input);
}

/** crm archive guard: campaigns not terminal using the segment as audience or exclusion. */
export function isSegmentInUse(db: DbOrTx, segmentId: string): Promise<boolean> {
  return segments.isSegmentInUse(db, segmentId);
}

export const PERSON_EMAILS_PAGE_SIZE = 50;

/** Every message to the person, newest first, 50 per page (rule 63). `page` starts at 1. */
export async function listPersonEmails(db: DbOrTx, personId: string, page = 1): Promise<{ items: PersonEmailRow[]; nextPage: number | null }> {
  const p = Math.max(1, Math.floor(page));
  const rows = await db
    .select({
      emailMessageId: emailMessages.id,
      slug: emailTemplates.slug,
      subject: emailMessages.subject,
      status: emailMessages.status,
      queuedAt: emailMessages.queuedAt,
      sentAt: emailMessages.sentAt,
      openedAt: emailMessages.openedAt,
      clickedAt: emailMessages.clickedAt,
      campaignId: emailMessages.campaignId,
      jobTemplate: sql<string | null>`(select j.payload->>'template' from jobs j where j.idempotency_key = 'email:' || ${emailMessages.id}::text limit 1)`,
    })
    .from(emailMessages)
    .leftJoin(emailTemplateVersions, eq(emailTemplateVersions.id, emailMessages.templateVersionId))
    .leftJoin(emailTemplates, eq(emailTemplates.id, emailTemplateVersions.templateId))
    .where(eq(emailMessages.personId, personId))
    .orderBy(desc(emailMessages.createdAt), desc(emailMessages.id))
    .limit(PERSON_EMAILS_PAGE_SIZE + 1)
    .offset((p - 1) * PERSON_EMAILS_PAGE_SIZE);
  const items = rows.slice(0, PERSON_EMAILS_PAGE_SIZE).map((r) => ({
    emailMessageId: r.emailMessageId,
    templateSlug: r.slug ?? r.jobTemplate ?? "",
    subject: r.subject,
    status: r.status,
    queuedAt: r.queuedAt,
    sentAt: r.sentAt,
    openedAt: r.openedAt,
    clickedAt: r.clickedAt,
    campaignId: r.campaignId,
  }));
  return { items, nextPage: rows.length > PERSON_EMAILS_PAGE_SIZE ? p + 1 : null };
}

/** Per campaign: the frozen snapshot when present, else `v_campaign_stats` (rule 62). Unknown ids are left out. */
export async function getCampaignStats(db: DbOrTx, campaignIds: string[]): Promise<CampaignStats[]> {
  const reports = await import("./server/reports");
  return reports.getCampaignStats(db, campaignIds);
}

/*
 * Reads for platform's Claude connector (the MCP tools). Counts, settings and content only:
 * none returns a recipient, a person or a staff id.
 */

export type { AudienceEstimate } from "./server/plan";
export type { CampaignListRow, CampaignOverview } from "./server/campaigns";
export type { TemplateContent, TemplateListRow, TemplateVersionContent } from "./server/templates";

/** The segment minus its exclusions, split by reachability for `purpose` and, for the reachable ones, by locale. */
export function getAudienceEstimate(
  db: DbOrTx,
  input: { segmentId: string; excludeSegmentIds?: readonly string[]; purpose: MarketingPurpose },
): Promise<plan.AudienceEstimate> {
  return plan.getAudienceEstimate(db, input);
}

/** Campaigns, newest first, 50 per page, with the recipient count and the open and click rate. */
export function listCampaigns(db: DbOrTx, input: Parameters<typeof campaigns.listCampaignRows>[1] = {}) {
  return campaigns.listCampaignRows(db, input);
}

/** One campaign's status, template, audience and schedule; null when unknown. */
export function getCampaignOverview(db: DbOrTx, campaignId: string): Promise<campaigns.CampaignOverview | null> {
  return campaigns.loadCampaignOverview(db, campaignId);
}

/** Templates (archived ones only when asked by status), 50 per page. */
export function listTemplates(db: DbOrTx, input: Parameters<typeof templateRecords.listTemplateRows>[1] = {}) {
  return templateRecords.listTemplateRows(db, input);
}

/** One template with the subject, preheader and block document of its current version and its draft; null when unknown. */
export function getTemplateContent(db: DbOrTx, templateId: string): Promise<templateRecords.TemplateContent | null> {
  return templateRecords.loadTemplateContent(db, templateId);
}

/** ops daily digest: messages blocked for a missing translation since `since`. */
export async function countBlockedMessages(db: DbOrTx, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(emailMessages)
    .where(and(inArray(emailMessages.status, ["blocked_translation"]), gte(emailMessages.updatedAt, since)));
  return Number(row?.n ?? 0);
}

/** Rule 38a values (a) to (d) for the daily digest and the System page. */
export async function getEmailHealth(
  db: DbOrTx,
  now: Date = new Date(),
): Promise<{ oldestQueuedMinutes: number | null; deadSends15m: number; sent60m: number; failed5m: number; blockedTranslation5m: number }> {
  // Loaded on use: the watch module pulls in platform's alerting, which imports other modules' apis.
  const deliveryWatch = await import("./server/delivery-watch");
  return deliveryWatch.getEmailHealth(db, now);
}

/**
 * R3, ops dashboards (decision 45): per campaign and per automation, the orders paid in
 * `[from, to)` within 7 days after a click of one of its messages (last click wins), their
 * revenue and how many were the person's first purchase.
 */
export async function getCampaignAttribution(
  db: DbOrTx,
  input: { from: Date; to: Date },
): Promise<{ campaignId: string | null; automationId: string | null; name: string; orders: number; revenueCents: number; firstPurchases: number }[]> {
  const attribution = await import("./server/attribution");
  return attribution.getCampaignAttribution(db, input);
}

/*
 * The "Emails" tab of `/admin/persons/[id]` (spec section 5, rule 63) is `PersonEmailHistory` of
 * `./ui/PersonEmailHistory`, imported by that page directly. It is not re-exported here, not even
 * through a dynamic import: Next.js collects every client component reachable from a page's
 * server modules (dynamic imports included) into that page's browser bundle, and this api is
 * reached from public pages (auth, forms), so the panel's client buttons ended up in the public
 * site's first-load JavaScript (site rule 51).
 */
