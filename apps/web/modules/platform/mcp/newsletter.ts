/**
 * Newsletter tools of the Claude connector: what the platform has to write about, a draft of a
 * newsletter (a marketing template), how it reads for a recipient, and a test mail to the staff
 * member's own address. A draft is never published here: a staff member does that in BEAM.
 */
import { z } from "zod";
import { BLOCK_TYPES, BlockDocumentSchema, MARKETING_PURPOSES, MAX_BLOCKS_PER_LOCALE, newBlockId, SAMPLE_PERSONAS, validateDocument, type BlockDocument } from "@beam/core/email";
import { LOCALES, LocalizedTextSchema } from "@beam/core/i18n";
import { NotFoundError, ValidationError } from "@/lib/ctx";
import { createTemplateDraft, getTemplatePreview, listEmailContent, sendTestToSelf, updateTemplateDraft, type DraftReport } from "@/modules/email/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, CONTENT_BUDGET } from "./shared";

const locale = z.enum(LOCALES);
const templateId = z.uuid().describe("A template id from list_templates, create_newsletter_draft or a campaign's template.");
const subject = LocalizedTextSchema.describe('The subject line per language, for example { "nl-BE": "...", "fr-BE": "...", "en": "..." }.');
const preheader = LocalizedTextSchema.describe("The preview text an inbox shows after the subject, per language.");
const blocks = z.array(z.record(z.string(), z.unknown())).max(MAX_BLOCKS_PER_LOCALE);
const documentInput = z
  .strictObject({
    schemaVersion: z.literal(1).optional(),
    locales: z.strictObject({ "nl-BE": blocks.optional(), "fr-BE": blocks.optional(), en: blocks.optional() }),
  })
  .describe(
    'The block document: { "locales": { "nl-BE": [block, ...], "fr-BE": [...], "en": [...] } }, each language its own list of blocks in the format describe_email_blocks explains (the format get_template returns). A block may leave out "id": one is generated.',
  );

/** Every block without an `id` gets one, so a model writes content and not ten-character ids. */
function withBlockIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withBlockIds);
  if (!value || typeof value !== "object") return value;
  const o: Record<string, unknown> = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withBlockIds(v)]));
  return typeof o.type === "string" && (BLOCK_TYPES as readonly string[]).includes(o.type) && o.id === undefined ? { id: newBlockId(), ...o } : o;
}

/** The document as the editor would save it, or the editor's validation as a refusal with the place of each problem. */
function checkedDocument(input: z.infer<typeof documentInput> | undefined): BlockDocument | undefined {
  if (!input) return undefined;
  const doc = { schemaVersion: 1, locales: withBlockIds(input.locales) };
  const checked = validateDocument(doc);
  if (!checked.ok) {
    const fields: Record<string, string> = {};
    for (const issue of checked.issues.slice(0, 40)) {
      const at = issue.path.join(".") || "document";
      fields[at] = [fields[at], `${issue.message}${issue.blockId ? ` (block ${issue.blockId})` : ""}`].filter(Boolean).join("; ");
    }
    throw new ValidationError("the block document is not valid; describe_email_blocks gives the format", fields);
  }
  return BlockDocumentSchema.parse(doc);
}

const MAX_LISTED = 40;

/** What a save reports back: per language what is still missing, tokens that do not exist and the compiler's warnings. */
function draftResult(report: DraftReport) {
  const warnings = [...new Map(report.warnings.map((w) => [JSON.stringify(w), w])).values()];
  const complete = report.completeness.every((c) => c.missing.length === 0);
  return {
    id: report.templateId,
    status: "draft",
    languages: report.completeness.map((c) => ({ locale: c.locale, complete: c.missing.length === 0, missing: c.missing.slice(0, MAX_LISTED) })),
    unknownTokens: report.unknownTokens,
    warnings: warnings.slice(0, MAX_LISTED),
    ...(warnings.length > MAX_LISTED ? { warningsCut: `${warnings.length - MAX_LISTED} more warnings are not listed.` } : {}),
    readyToPublish: complete && report.unknownTokens.length === 0,
    editorLink: beamLink.template(report.templateId),
    next:
      "preview_newsletter shows how it reads for a recipient; send_test_to_me mails it to the signed-in staff member; create_campaign_draft with this templateId sets up the campaign. " +
      "A campaign's audience only gets languages that are complete, and publishing needs all three. A staff member publishes or schedules in BEAM.",
  };
}

const HOW_TO_USE = {
  event: '{ "type": "event", "sessionId": <id>, "ctaLabel": "Book your place" }  (events and sessions)',
  product: '{ "type": "product", "productId": <id>, "showPrice": true, "ctaLabel": "View" }',
  webinar: '{ "type": "webinar", "webinarId": <id>, "ctaLabel": "Register" }',
};

export const newsletterTools: readonly McpTool[] = [
  defineTool({
    name: "search_content",
    title: "Find BEAM content for a newsletter",
    description:
      "What BEAM has right now that a newsletter can show as a card: upcoming events and sessions, shop products (packages, memberships, vouchers, items) and webinars. The same library as the editor's 'BEAM content' panel. " +
      "Use it to find the id a 'event', 'product' or 'webinar' block needs, or to see what there is to write about; never invent an id. Returns id, title, start time or price per item, in the language asked. Things that already started are left out.",
    input: z.strictObject({
      q: z.string().trim().max(80).optional().describe("Part of the title."),
      kind: z.enum(["event", "product", "webinar"]).optional().describe("Only this kind of block; all kinds when left out."),
      locale: locale.optional().describe("Language of the titles; the staff member's language when left out."),
      limit: z.number().int().min(1).max(50).optional().describe("Items per group (events, sessions, packages, ...). Default 10."),
    }),
    permissions: ["email.write"],
    access: "read",
    run: async (ctx, input) => {
      const lang = input.locale ?? ctx.locale;
      const found = await listEmailContent(ctx.tx, { locale: lang, q: input.q, kind: input.kind }, ctx.now);
      const perGroup = input.limit ?? 10;
      const shown = new Map<string, number>();
      const cut = new Map<string, number>();
      const items = found.flatMap((item) => {
        const n = (shown.get(item.group) ?? 0) + 1;
        shown.set(item.group, n);
        if (n > perGroup) cut.set(item.group, (cut.get(item.group) ?? 0) + 1);
        return n > perGroup ? [] : [{ block: item.kind, group: item.group, id: item.id, title: item.title, startsAt: item.startsAt, priceCents: item.priceCents }];
      });
      return {
        locale: lang,
        items,
        ...(cut.size ? { cut: [...cut].map(([group, n]) => `${group}: ${n} more found; narrow with 'q' or 'kind', or raise 'limit' (at most 50 per group are searched).`) } : {}),
        howToUse: HOW_TO_USE,
      };
    },
  }),

  defineTool({
    name: "create_newsletter_draft",
    title: "Create a newsletter draft",
    description:
      "Creates a new newsletter (a marketing email template) as a draft: a name, a purpose and, per language, the subject, preheader and block document. Read describe_email_blocks first; get ids for event, product and webinar blocks from search_content. " +
      "BEAM has no fallback language: write every language the audience reads (nl-BE, fr-BE, en). The document is checked like the editor checks it; a document that is not valid is refused with the place of each problem. " +
      "Returns the id, the link to open it in BEAM's editor, per language what is still missing, and accessibility and rendering warnings. The draft is never published or sent by this tool.",
    input: z.strictObject({
      name: z.string().trim().min(1).max(160).describe("The name staff see in BEAM, for example 'Newsletter March 2027'."),
      purpose: z.enum(MARKETING_PURPOSES).describe("The kind of mail: only people who consented to this purpose can receive it."),
      subject: subject.optional(),
      preheader: preheader.optional(),
      document: documentInput.optional(),
    }),
    permissions: ["email.write"],
    access: "write",
    run: async (ctx, input) => {
      const report = await createTemplateDraft(ctx, { name: input.name, purpose: input.purpose, subject: input.subject, preheader: input.preheader, document: checkedDocument(input.document) });
      return { name: input.name, purpose: input.purpose, ...draftResult(report) };
    },
  }),

  defineTool({
    name: "update_newsletter_draft",
    title: "Change a newsletter draft",
    description:
      "Replaces the subject, the preheader or the blocks of a template's draft, per language: a language you send replaces that language (its whole block list), a language you leave out keeps what it has. " +
      "A published template is not touched: the change goes into its draft (created from the published version on the first edit), which a staff member publishes in BEAM. Read the current content with get_template first. " +
      "System mails built in code and archived templates are refused. Returns the same report as create_newsletter_draft.",
    input: z.strictObject({ templateId, subject: subject.optional(), preheader: preheader.optional(), document: documentInput.optional() }),
    permissions: ["email.write"],
    access: "write",
    run: async (ctx, input) => {
      if (!input.subject && !input.preheader && !input.document) throw new ValidationError("nothing to change: give subject, preheader or document", { subject: "one of subject, preheader and document is required" });
      return draftResult(await updateTemplateDraft(ctx, { templateId: input.templateId, subject: input.subject, preheader: input.preheader, document: checkedDocument(input.document) }));
    },
  }),

  defineTool({
    name: "preview_newsletter",
    title: "Preview a newsletter",
    description:
      "How one language of a template reads for a recipient: the draft when there is one, else the published version, rendered for a sample lead, customer or member (dynamic blocks follow that status). " +
      "Returns the subject, the preheader, the plain-text rendering with the legal footer, the size and the warnings, plus the link to the visual preview in BEAM. The HTML is not returned. Changes nothing and sends nothing.",
    input: z.strictObject({
      templateId,
      locale,
      as: z.enum(SAMPLE_PERSONAS).optional().describe("The sample recipient. Default 'lead'."),
      assessmentOutcome: z.string().trim().min(1).max(80).optional().describe("An assessment outcome key, for templates with blocks that depend on one."),
    }),
    permissions: ["email.write"],
    access: "read",
    run: async (ctx, input) => {
      const sample = input.as ?? "lead";
      const preview = await getTemplatePreview(ctx.tx, { templateId: input.templateId, locale: input.locale, sample, assessmentOutcome: input.assessmentOutcome });
      if (!preview) throw new NotFoundError();
      const cut = preview.text.length > CONTENT_BUDGET;
      return {
        templateId: input.templateId,
        locale: input.locale,
        as: sample,
        subject: preview.subject,
        preheader: preview.preheader,
        text: cut ? preview.text.slice(0, CONTENT_BUDGET) : preview.text,
        ...(cut ? { textCut: `The text is cut after ${CONTENT_BUDGET} of ${preview.text.length} characters; the link shows all of it.` } : {}),
        htmlSizeBytes: preview.sizeBytes,
        variant: preview.variant,
        warnings: preview.warnings.slice(0, MAX_LISTED),
        previewLink: beamLink.preview(input.templateId, { locale: input.locale, as: sample, use: "draft" }),
      };
    },
  }),

  defineTool({
    name: "send_test_to_me",
    title: "Send a test mail to myself",
    description:
      "Sends a test mail of a template to the signed-in staff member's own BEAM address, and only there: there is no recipient to choose. It sends the draft when there is one, else the published version, once per language asked, with [TEST] in the subject. " +
      "Use it after preview_newsletter so the staff member can look at the real mail. With 'campaignId' it also ticks 'test sent' on that draft campaign's review. A language without subject or content is refused. This is the only mail the connector can cause; it can never mail a customer.",
    input: z.strictObject({
      templateId,
      locales: z.array(locale).min(1).max(3).describe("The languages to send, one mail each."),
      as: z.enum(SAMPLE_PERSONAS).optional().describe("The sample recipient the mail is rendered for. Default 'lead'."),
      campaignId: z.uuid().optional().describe("The draft campaign that uses this template."),
    }),
    permissions: ["email.write"],
    access: "write",
    openWorld: true,
    run: async (ctx, input) => {
      const locales = [...new Set(input.locales)];
      const sent = await sendTestToSelf(ctx, { templateId: input.templateId, locales, sample: input.as ?? "lead", campaignId: input.campaignId });
      return { sent: sent.messages, version: sent.use === "draft" ? "draft" : "published", locales, to: "the signed-in staff member's own address", note: "It arrives within a minute or two, with [TEST] in the subject." };
    },
  }),
];
