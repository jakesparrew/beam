/**
 * The tools of the Claude connector (see `registry.ts` for the three rules every tool keeps).
 * This file holds the reads of the first set (who is connected, segments, campaigns, templates,
 * the block format) and gathers the others: `newsletter.ts` (platform content, drafts, preview,
 * a test mail to oneself), `images.ts` (the media library), `audience.ts` (the rule language,
 * estimates, dynamic segments), `campaign.ts` (draft campaigns and their check), `automation.ts`,
 * `website.ts`, `forms.ts` and `centre.ts` (events, products, totals). Other modules are reached
 * through their `api.ts`. To add a tool, add an entry to one of the lists and to
 * `allow-list.test.ts`; `tools/list`, `tools/call`, the permission check and the audit row follow.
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
import { LOCALES, type Locale } from "@beam/core/i18n";
import { users } from "@beam/db/schema";
import { actorHasPermission, eq, NotFoundError } from "@/lib/ctx";
import { getSegmentDetail, getSegmentSummaries } from "@/modules/crm/api";
import { getAudienceEstimate, getCampaignOverview, getCampaignStats, getTemplateContent, listCampaigns, listTemplates, type TemplateVersionContent } from "@/modules/email/api";
import { MERGE_FIELDS } from "@/registry/merge-fields.generated";
import { getRoleLabel } from "../queries";
import { audienceTools } from "./audience";
import { automationTools } from "./automation";
import { campaignTools } from "./campaign";
import { centreTools } from "./centre";
import { formTools } from "./forms";
import { imageTools } from "./images";
import { newsletterTools } from "./newsletter";
import { defineTool, type McpTool } from "./registry";
import { CONTENT_BUDGET, fit, namesPerson, NO_SENDING, NONE, page, paged, purposesOf, reachability, ruleCount, SMALL_AUDIENCE, SMALL_AUDIENCE_NOTE, withoutPersonIds } from "./shared";
import { websiteTools } from "./website";

/** A dynamic segment's stored count under the small-audience rule; a static one (a list staff picked) as it is. */
const segmentCount = (s: { kind: "dynamic" | "static"; lastCount: number | null }) =>
  s.kind === "static" ? { memberCount: s.lastCount } : s.lastCount !== null && s.lastCount < SMALL_AUDIENCE ? { memberCount: null, smallAudience: true } : { memberCount: ruleCount(s.lastCount) };

/** A segment description in list_segments, in characters. */
const LIST_DESCRIPTION = 280;

type Cut = { version: "current" | "draft"; locale: string; fromBlock: number; shown: number; total: number };

/** One version of a template for `get_template`: the languages asked and, per language, the blocks from `offset` on that fit the budget. */
function versionPart(v: TemplateVersionContent | null, label: Cut["version"], opts: { locale?: Locale | undefined; offset: number; budget: number }, cuts: Cut[]) {
  if (!v) return null;
  const only = <T>(text: Partial<Record<Locale, T>>): Partial<Record<Locale, T>> => (opts.locale ? (text[opts.locale] === undefined ? {} : { [opts.locale]: text[opts.locale] }) : text);
  const wanted = Object.entries(only(v.document?.locales ?? {}));
  const locales: Record<string, unknown[]> = {};
  for (const [locale, all] of wanted) {
    const blocks = all ?? [];
    const shown = fit(blocks.slice(opts.offset), opts.budget / wanted.length);
    locales[locale] = shown;
    cuts.push({ version: label, locale, fromBlock: opts.offset, shown: shown.length, total: blocks.length });
  }
  return {
    ...v,
    subject: only(v.subject),
    preheader: only(v.preheader),
    document: v.document && { schemaVersion: v.document.schemaVersion, locales },
    copy: v.copy && Object.fromEntries(Object.entries(v.copy).map(([slot, text]) => [slot, only(text)])),
  };
}

const WORKFLOW = [
  "1. whoami: what this staff member may do.",
  "2. search_content: what BEAM has to write about (events, sessions, products, webinars) and the ids blocks need.",
  "3. Audience: list_segments and get_segment for existing ones; describe_segment_rules, then estimate_audience to try a rule and create_segment to save it.",
  "4. Images: list_images for what the library has; add_image_from_url, or create_upload_link so the person can send photos from a phone.",
  "5. Newsletter: describe_email_blocks, then create_newsletter_draft (or get_template and update_newsletter_draft), in every language the audience reads.",
  "6. preview_newsletter to read it as a recipient, then send_test_to_me so the staff member sees the real mail.",
  "7. create_campaign_draft with the template and the segment, then check_campaign until nothing blocks.",
  "8. Hand over: give the staff member the campaign link. They review, schedule and send in BEAM.",
];

/** The other work, each with its own order; every one ends with a link for the staff member. */
const OTHER_WORK = [
  "Website page: list_pages and get_page, describe_page_blocks, then create_page_draft or update_page_draft. get_booking_links gives the address of a Book button.",
  "Event: list_sessions and get_session, then create_event_draft or update_event_draft.",
  "Form: list_forms and get_form, describe_form_fields, then create_form_draft or update_form_draft.",
  "Automation: list_automations and get_automation, describe_automation_steps, then create_automation_draft or update_automation_draft.",
  "Product text: list_products and get_product, then update_product_description, which shows in the shop at once: ask first.",
  "How things are going: get_figures for a period, list_campaigns and get_campaign for newsletters, list_sessions for places.",
];

/** What stays with a person, for the answer to "what can you not do". */
const ONLY_STAFF = [
  "send or schedule a newsletter, and publish its template",
  "put a page, a form or an event live, or take one offline",
  "switch an automation on or off",
  "book, move or cancel a booking",
  "see, add, change or delete a customer",
  "anything with money: prices, VAT, orders, payments, refunds, credits, vouchers, memberships, invoices",
  "change staff accounts, roles and settings",
  "delete anything for good",
];

const LIMITS = [
  "Nothing can be sent, scheduled, published or cancelled through this connector, and nothing can be booked, sold, priced or deleted for good. The only mail it causes is a test mail to the signed-in staff member's own address.",
  "Everything it makes is a draft, except two texts that change at once: the alt text of an image and the description of a product. Show the staff member those before you change them.",
  `No tool returns a customer: results are counts, breakdowns and content. An audience of fewer than ${SMALL_AUDIENCE} people that a rule defines gets no counts, and no group that small (a campaign's recipients, an automation's people) gets a breakdown.`,
  "Every call runs with this staff member's permissions and is written to BEAM's audit trail.",
];

export const TOOLS: readonly McpTool[] = [
  defineTool({
    name: "whoami",
    title: "Who is connected",
    description:
      "The BEAM staff member this connection acts as: name, role and what that role may do here, plus the usual order of work for a newsletter and for pages, events, forms and automations, what only a person can do, and the limits that always hold. Call it first to learn which other tools will work.",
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
          estimate_audiences: has("persons.read"),
          build_segments: has("persons.read") && has("email.write"),
          read_campaigns: has("email.write") || has("reports.read"),
          read_and_prepare_templates: has("email.write"),
          prepare_campaign_drafts: has("email.write"),
          send_test_mail_to_self: has("email.write"),
          use_image_library: has("email.write") || has("site.edit"),
          read_and_prepare_pages: has("site.edit"),
          read_automations: has("automations.write") || has("reports.read"),
          prepare_automations: has("automations.write"),
          read_forms: has("forms.write") || has("reports.read"),
          prepare_forms: has("forms.write"),
          read_sessions_and_events: has("bookings.read"),
          prepare_events: has("bookings.override"),
          read_products: has("pricing.write") || has("commerce.sell"),
          change_product_descriptions: has("pricing.write"),
          read_figures: has("reports.read"),
          may_publish_templates_in_beam: has("email.send"),
          may_send_campaigns_in_beam: has("campaigns.send"),
        },
        workflow: WORKFLOW,
        otherWork: OTHER_WORK,
        onlyStaffInBeam: ONLY_STAFF,
        limits: LIMITS,
        note: NO_SENDING,
      };
    },
  }),

  defineTool({
    name: "list_segments",
    title: "List segments",
    description:
      "The audiences (segments) a campaign can be sent to: id, name, description, kind (dynamic = a rule BEAM keeps up to date, static = a fixed list picked by hand) and the stored member count " +
      `(not given for a dynamic segment of fewer than ${SMALL_AUDIENCE} people). Archived segments are left out. A description longer than ${LIST_DESCRIPTION} characters is cut; get_segment gives all of it. Never returns members.`,
    input: z.strictObject({ page }),
    permissions: ["persons.read"],
    access: "read",
    run: async (ctx, input) => {
      const list = paged(await getSegmentSummaries(ctx.tx), input.page);
      // Fifty descriptions of up to 1,000 characters would not fit one result.
      const cut = list.items.some((s) => (s.description?.length ?? 0) > LIST_DESCRIPTION);
      return {
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        segments: list.items.map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description && s.description.length > LIST_DESCRIPTION ? `${s.description.slice(0, LIST_DESCRIPTION)}…` : s.description,
          kind: s.kind,
          ...segmentCount(s),
          countedAt: s.lastCountedAt,
        })),
        ...(cut ? { note: `Descriptions longer than ${LIST_DESCRIPTION} characters are cut (they end in …); get_segment gives the whole text.` } : {}),
      };
    },
  }),

  defineTool({
    name: "get_segment",
    title: "Get a segment",
    description:
      "One segment: its rule definition (describe_segment_rules explains the format), the segments it excludes, the stored member count and, per marketing purpose, how many members can be emailed (reachable, split by language) and how many cannot, by reason (no consent, withdrawn, suppressed, no email, restricted, erased). " +
      `Counts only, never members; under ${SMALL_AUDIENCE} members there is no breakdown, and for a dynamic segment no counts at all.`,
    input: z.strictObject({
      segmentId: z.uuid().describe("A segment id from list_segments."),
      purpose: z.enum(MARKETING_PURPOSES).optional().describe("Limit the reachability breakdown to one purpose; all purposes when left out."),
    }),
    permissions: ["persons.read"],
    access: "read",
    run: async (ctx, input) => {
      const segment = await getSegmentDetail(ctx.tx, input.segmentId);
      if (!segment) throw new NotFoundError();
      const rows = [];
      for (const purpose of purposesOf(input.purpose)) {
        const e = await getAudienceEstimate(ctx.tx, { segmentId: segment.id, excludeSegmentIds: segment.excludeSegmentIds, purpose });
        rows.push(reachability(purpose, e, { blur: segment.kind === "dynamic" }));
      }
      return {
        id: segment.id,
        name: segment.name,
        description: segment.description,
        kind: segment.kind,
        isArchived: segment.isArchived,
        definition: withoutPersonIds(segment.definition),
        ...(namesPerson(segment.definition) ? { definitionNote: "Part of this rule names a person and is left out here. The rule cannot be rewritten through update_segment; a staff member changes it in BEAM." } : {}),
        excludeSegmentIds: segment.excludeSegmentIds,
        ...segmentCount(segment),
        countedAt: segment.lastCountedAt,
        reachability: rows,
        ...(rows.some((r) => "smallAudience" in r) ? { note: SMALL_AUDIENCE_NOTE } : {}),
      };
    },
  }),

  defineTool({
    name: "list_campaigns",
    title: "List campaigns",
    description: `Email campaigns, newest first: id, name, status, purpose, segment, schedule, recipient count and open and click rate (not given under ${SMALL_AUDIENCE} recipients). Filter by status or search by name. Never returns recipients.`,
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
          // The rates of a handful of recipients say what single people did.
          openRate: c.recipients < SMALL_AUDIENCE ? null : c.openRate,
          clickRate: c.recipients < SMALL_AUDIENCE ? null : c.clickRate,
        })),
      };
    },
  }),

  defineTool({
    name: "get_campaign",
    title: "Get a campaign",
    description:
      "One campaign: status, template, audience (segment and excluded segments), schedule and, once sending has started, the report totals (recipients, sent, delivered, opens, clicks, bounces, complaints, unsubscribes). " +
      `Under ${SMALL_AUDIENCE} recipients the report gives the recipient count only. Read the template's content with get_template. Never returns recipients.`,
    input: z.strictObject({ campaignId: z.uuid().describe("A campaign id from list_campaigns.") }),
    permissions: ["email.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const campaign = await getCampaignOverview(ctx.tx, input.campaignId);
      if (!campaign) throw new NotFoundError();
      const [stats] = campaign.startedAt ? await getCampaignStats(ctx.tx, [campaign.id]) : [];
      return {
        ...campaign,
        report: !stats
          ? null
          : stats.recipients < SMALL_AUDIENCE
            ? { recipients: stats.recipients, smallAudience: true, note: `Fewer than ${SMALL_AUDIENCE} recipients: BEAM gives no report breakdown for a campaign this small, so that it never describes one person; a staff member sees it in BEAM.` }
            : {
                recipients: stats.recipients,
                sent: stats.sent,
                delivered: stats.delivered,
                opens: stats.opened,
                clicks: stats.clicked,
                bounces: stats.bounced,
                complaints: stats.complained,
                unsubscribes: stats.unsubscribed,
              },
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
      "One template with what it says: subject, preheader and the block document per language, for the published version ('current') and the unpublished working copy ('draft') when there is one. System mails built in code have 'copy' slots instead of a document. describe_email_blocks explains the block format. " +
      "A long template is cut to fit one result: 'truncated' then says which language of which version stops where. Ask for one 'version' and one 'locale', and read on with 'fromBlock'.",
    input: z.strictObject({
      templateId: z.uuid().describe("A template id from list_templates."),
      version: z.enum(["current", "draft"]).optional().describe("Only the published version or only the draft; both when left out."),
      locale: z.enum(LOCALES).optional().describe("Only this language; all languages when left out."),
      fromBlock: z.number().int().min(0).max(MAX_BLOCKS_PER_LOCALE).optional().describe("Skip this many top-level blocks per language, to read on after a cut."),
    }),
    permissions: ["email.write"],
    access: "read",
    run: async (ctx, input) => {
      const template = await getTemplateContent(ctx.tx, input.templateId);
      if (!template) throw new NotFoundError();
      const wanted = (["current", "draft"] as const).filter((label) => (!input.version || input.version === label) && template[label]);
      const cuts: Cut[] = [];
      const part = (label: Cut["version"]) =>
        wanted.includes(label) ? versionPart(template[label], label, { locale: input.locale, offset: input.fromBlock ?? 0, budget: CONTENT_BUDGET / wanted.length }, cuts) : null;
      const result = { ...template, current: part("current"), draft: part("draft") };
      const truncated = cuts.filter((c) => c.shown < c.total - c.fromBlock);
      return truncated.length
        ? {
            ...result,
            truncated,
            note: "Cut to fit one result. Call again with one 'version', one 'locale' and 'fromBlock' set to fromBlock + shown. update_newsletter_draft replaces a language's whole block list: read all of a language before writing it back.",
          }
        : result;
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
          `Every block has a unique 'id' of 10 characters matching ${BLOCK_ID_PATTERN.source}. Nested blocks count toward the limit. create_newsletter_draft and update_newsletter_draft generate the id of a block that has none; keep the ids of blocks you read with get_template.`,
          "'columns' holds 2 or 3 columns whose widths sum to 100, and may not contain 'columns' or 'dynamic'.",
          "'dynamic' shows the first variant whose condition holds for the reader (their status, or an assessment outcome), else 'fallback'. It may not contain 'dynamic'.",
          "A 'text' block holds Markdown in its 'markdown' field.",
          `A button or image link ('href') matches ${BUTTON_HREF_PATTERN.source}: an https URL, or a URL that starts with a token such as {{portal_url}}.`,
          "'image.fileId', 'product.productId', 'event.sessionId' and 'webinar.webinarId' are ids of things that exist in BEAM; never invent one. search_content finds products, events, sessions and webinars. list_images gives the 'fileId' of a picture; add_image_from_url adds one from the web, and create_upload_link gives the person a link to send their own photos.",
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

  ...newsletterTools,
  ...audienceTools,
  ...campaignTools,
  ...automationTools,
  ...imageTools,
  ...websiteTools,
  ...formTools,
  ...centreTools,
];
