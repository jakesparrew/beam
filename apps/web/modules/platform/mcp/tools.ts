/**
 * The tools of the Claude connector (see `registry.ts` for the two rules every tool keeps).
 * This first set only reads: who is connected, segments, campaigns, templates and the block
 * format. Other modules are reached through their `api.ts`. To add a tool, add an entry to
 * `TOOLS`; `tools/list`, `tools/call`, the permission check and the audit row follow from it.
 */
import { z } from "zod";
import {
  BLOCK_ID_PATTERN,
  BLOCK_TYPES,
  BlockDocumentSchema,
  BUTTON_HREF_PATTERN,
  CAMPAIGN_STATUSES,
  EMAIL_TOKENS,
  MARKETING_PURPOSES,
  MAX_BLOCKS_PER_LOCALE,
  MAX_DOCUMENT_BYTES,
  TEMPLATE_KINDS,
  TEMPLATE_STATUSES,
} from "@beam/core/email";
import { LOCALES } from "@beam/core/i18n";
import { users } from "@beam/db/schema";
import { actorHasPermission, eq, NotFoundError } from "@/lib/ctx";
import { getSegmentDetail, getSegmentSummaries } from "@/modules/crm/api";
import { getAudienceEstimate, getCampaignOverview, getCampaignStats, getTemplateContent, listCampaigns, listTemplates } from "@/modules/email/api";
import { MERGE_FIELDS } from "@/registry/merge-fields.generated";
import { getRoleLabel } from "../queries";
import { defineTool, type McpTool } from "./registry";

const NONE = z.strictObject({});
const page = z.number().int().min(1).max(1000).optional().describe("Page number, starting at 1 (50 items per page).");

/** Below this many members a reachability breakdown describes single people (security review). */
const SMALL_AUDIENCE = 5;

/** A segment rule without the person a booking rule may name (`where.owner_person_id`): no person id leaves through the connector. */
function withoutPersonIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPersonIds);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !/person_?id/i.test(key))
      .map(([key, v]) => [key, withoutPersonIds(v)]),
  );
}

const NO_SENDING = "This connector reads and prepares. It can never send, schedule or publish; a staff member does that in BEAM.";

export const TOOLS: readonly McpTool[] = [
  defineTool({
    name: "whoami",
    title: "Who is connected",
    description: "The BEAM staff member this connection acts as: name, role and what that role may do with newsletters. Call it first to learn which other tools will work.",
    input: NONE,
    permissions: [],
    access: "read",
    run: async (ctx) => {
      if (ctx.actor.kind !== "staff") throw new NotFoundError();
      const [user] = await ctx.tx.select({ name: users.name }).from(users).where(eq(users.id, ctx.actor.userId));
      const has = (permission: string) => actorHasPermission(ctx.actor, permission);
      return {
        name: user?.name ?? null,
        role: { key: ctx.actor.roleKey, name: await getRoleLabel(ctx.tx, ctx.actor.roleKey, ctx.locale) },
        capabilities: {
          read_segments: has("persons.read"),
          read_campaigns: has("email.write") || has("reports.read"),
          read_and_prepare_templates: has("email.write"),
          may_publish_templates_in_beam: has("email.send"),
          may_send_campaigns_in_beam: has("campaigns.send"),
        },
        note: NO_SENDING,
      };
    },
  }),

  defineTool({
    name: "list_segments",
    title: "List segments",
    description: "The audiences (segments) a campaign can be sent to: id, name, description, kind (dynamic = a rule, static = a fixed list) and the stored member count. Archived segments are left out. Never returns members.",
    input: NONE,
    permissions: ["persons.read"],
    access: "read",
    run: async (ctx) => ({
      segments: (await getSegmentSummaries(ctx.tx)).map((s) => ({ id: s.id, name: s.name, description: s.description, kind: s.kind, memberCount: s.lastCount, countedAt: s.lastCountedAt })),
    }),
  }),

  defineTool({
    name: "get_segment",
    title: "Get a segment",
    description:
      "One segment: its rule definition, the segments it excludes, the stored member count and, per marketing purpose, how many members can be emailed (reachable, split by language) and how many cannot, by reason (no consent, withdrawn, suppressed, no email, restricted, erased). Counts only, never members.",
    input: z.strictObject({
      segmentId: z.uuid().describe("A segment id from list_segments."),
      purpose: z.enum(MARKETING_PURPOSES).optional().describe("Limit the reachability breakdown to one purpose; all purposes when left out."),
    }),
    permissions: ["persons.read"],
    access: "read",
    run: async (ctx, input) => {
      const segment = await getSegmentDetail(ctx.tx, input.segmentId);
      if (!segment) throw new NotFoundError();
      const reachability = [];
      for (const purpose of input.purpose ? [input.purpose] : MARKETING_PURPOSES) {
        const e = await getAudienceEstimate(ctx.tx, { segmentId: segment.id, excludeSegmentIds: segment.excludeSegmentIds, purpose });
        // Under SMALL_AUDIENCE members a breakdown says why one person cannot be mailed: totals only.
        reachability.push(e.total < SMALL_AUDIENCE ? { purpose, total: e.total, reachable: e.reachable } : { purpose, total: e.total, reachable: e.reachable, reachableByLocale: e.byLocale, blockedByReason: e.blockedByReason });
      }
      return {
        id: segment.id,
        name: segment.name,
        description: segment.description,
        kind: segment.kind,
        isArchived: segment.isArchived,
        definition: withoutPersonIds(segment.definition),
        excludeSegmentIds: segment.excludeSegmentIds,
        memberCount: segment.lastCount,
        countedAt: segment.lastCountedAt,
        reachability,
      };
    },
  }),

  defineTool({
    name: "list_campaigns",
    title: "List campaigns",
    description: "Email campaigns, newest first: id, name, status, purpose, segment, schedule, recipient count and open and click rate. Filter by status or search by name. Never returns recipients.",
    input: z.strictObject({
      status: z.enum(CAMPAIGN_STATUSES).optional(),
      q: z.string().trim().max(100).optional().describe("Part of the campaign name."),
      page,
    }),
    permissions: ["email.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const list = await listCampaigns(ctx.tx, input);
      return {
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        campaigns: list.items.map((c) => ({
          id: c.id,
          name: c.name,
          status: c.status,
          purpose: c.purpose,
          segment: c.segmentId ? { id: c.segmentId, name: c.segmentName } : null,
          scheduledAt: c.scheduledAt,
          startedAt: c.startedAt,
          finishedAt: c.finishedAt,
          recipients: c.recipients,
          openRate: c.openRate,
          clickRate: c.clickRate,
        })),
      };
    },
  }),

  defineTool({
    name: "get_campaign",
    title: "Get a campaign",
    description:
      "One campaign: status, template, audience (segment and excluded segments), schedule and, once sending has started, the report totals (recipients, sent, delivered, opens, clicks, bounces, complaints, unsubscribes). Read the template's content with get_template. Never returns recipients.",
    input: z.strictObject({ campaignId: z.uuid().describe("A campaign id from list_campaigns.") }),
    permissions: ["email.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const campaign = await getCampaignOverview(ctx.tx, input.campaignId);
      if (!campaign) throw new NotFoundError();
      const [stats] = campaign.startedAt ? await getCampaignStats(ctx.tx, [campaign.id]) : [];
      return {
        ...campaign,
        report: stats
          ? {
              recipients: stats.recipients,
              sent: stats.sent,
              delivered: stats.delivered,
              opens: stats.opened,
              clicks: stats.clicked,
              bounces: stats.bounced,
              complaints: stats.complained,
              unsubscribes: stats.unsubscribed,
            }
          : null,
      };
    },
  }),

  defineTool({
    name: "list_templates",
    title: "List email templates",
    description:
      "Email templates: id, slug, name, kind (marketing = newsletters, transactional = system mails), purpose, status, the languages of the published version and whether an unpublished draft exists. Archived templates only with status 'archived'.",
    input: z.strictObject({
      kind: z.enum(TEMPLATE_KINDS).optional(),
      status: z.enum(TEMPLATE_STATUSES).optional(),
      q: z.string().trim().max(100).optional().describe("Part of the name or slug."),
      page,
    }),
    permissions: ["email.write"],
    access: "read",
    run: async (ctx, input) => {
      const list = await listTemplates(ctx.tx, input);
      return {
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        templates: list.items.map((t) => ({
          id: t.id,
          slug: t.slug,
          name: t.name,
          kind: t.kind,
          purpose: t.purpose,
          status: t.status,
          isSystem: t.isSystem,
          currentVersion: t.currentVersion,
          locales: t.locales,
          hasDraft: t.hasDraft,
          lastPublishedAt: t.lastPublishedAt,
        })),
      };
    },
  }),

  defineTool({
    name: "get_template",
    title: "Get an email template",
    description:
      "One template with what it says: subject, preheader and the block document per language, for the published version ('current') and the unpublished working copy ('draft') when there is one. System mails built in code have 'copy' slots instead of a document. describe_email_blocks explains the block format.",
    input: z.strictObject({ templateId: z.uuid().describe("A template id from list_templates.") }),
    permissions: ["email.write"],
    access: "read",
    run: async (ctx, input) => {
      const template = await getTemplateContent(ctx.tx, input.templateId);
      if (!template) throw new NotFoundError();
      return template;
    },
  }),

  defineTool({
    name: "describe_email_blocks",
    title: "Describe the email block format",
    description:
      "The format a template's block document is written in: the JSON Schema of the document and every block type, the nesting and size limits, and the personalisation tokens. Read it before writing or reviewing a document.",
    input: NONE,
    permissions: ["email.write"],
    access: "read",
    // eslint-disable-next-line @typescript-eslint/require-await -- pure, the registry's `run` is async
    run: async () => ({
      document: {
        shape: "{ schemaVersion: 1, locales: { 'nl-BE'?: Block[], 'fr-BE'?: Block[], 'en'?: Block[] } }",
        locales: LOCALES,
        blockTypes: BLOCK_TYPES,
        limits: { maxBlocksPerLocale: MAX_BLOCKS_PER_LOCALE, maxDocumentBytes: MAX_DOCUMENT_BYTES },
        rules: [
          "Each language has its own list of blocks; the lists may differ in structure. A language a template is sent in must be complete: there is no fallback language.",
          `Every block has a unique 'id' of 10 characters matching ${BLOCK_ID_PATTERN.source}. Nested blocks count toward the limit.`,
          "'columns' holds 2 or 3 columns whose widths sum to 100, and may not contain 'columns' or 'dynamic'.",
          "'dynamic' shows the first variant whose condition holds for the reader (their status, or an assessment outcome), else 'fallback'. It may not contain 'dynamic'.",
          "A 'text' block holds Markdown in its 'markdown' field.",
          `A button or image link ('href') matches ${BUTTON_HREF_PATTERN.source}: an https URL, or a URL that starts with a token such as {{portal_url}}.`,
          "'image.fileId', 'product.productId', 'event.sessionId' and 'webinar.webinarId' are ids of things that exist in BEAM; never invent one.",
        ],
        jsonSchema: z.toJSONSchema(BlockDocumentSchema, { reused: "ref" }),
      },
      tokens: {
        syntax: "{{token}} or {{token|fallback text}}. A missing value without a fallback renders as an empty string.",
        names: EMAIL_TOKENS,
        mergeFields: Object.keys(MERGE_FIELDS),
        mergeFieldNote: "Merge fields are written {{module.field}} and only have a value in mails about that thing (for example a webinar).",
      },
      note: NO_SENDING,
    }),
  }),
];
