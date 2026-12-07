/**
 * Website tools of the Claude connector: the pages with what is live and what waits as a draft,
 * new pages and changes as a draft, and the booking links. Publishing, taking a page offline, the
 * menus, redirects and legal pages stay with a staff member in BEAM.
 */
import { z } from "zod";
import { LOCALES, LocalizedTextSchema, type Locale } from "@beam/core/i18n";
import { BLOCK_TYPES, BlockSchema, MAX_BLOCKS, paragraphDoc, SeoSchema } from "@beam/core/site";
import { NotFoundError } from "@/lib/ctx";
import { createPageDraft, getSitePage, listBookingLinks, listSitePages, updatePageDraft, type PageDraftReport } from "@/modules/site/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, CONTENT_BUDGET, fit, NONE, page, paged, perLocale } from "./shared";

const KINDS = ["standard", "offer", "pricing", "event", "post", "landing"] as const;
const MAX_ISSUES = 40;

const content = {
  title: LocalizedTextSchema.optional().describe("The page title per language. A language with a title is part of the page."),
  paths: perLocale(z.string().trim().max(200)).optional().describe("The address per language below the language prefix, for example { \"nl-BE\": \"rust\" }. Left out, it is made from the title."),
  blocks: perLocale(z.array(z.record(z.string(), z.unknown())).max(MAX_BLOCKS))
    .optional()
    .describe("The blocks per language, in the format describe_page_blocks explains. A language given replaces that language's whole list; a block may leave out 'id'."),
  seo: perLocale(SeoSchema).optional().describe("Title and description for search engines, per language."),
  excerpt: LocalizedTextSchema.optional().describe("The short text of a news post or an event in lists, per language."),
  coverMediaId: z.uuid().optional().describe("A 'mediaId' from list_images."),
  changeSummary: z.string().trim().max(500).optional().describe("One line for the staff member who reviews: what changed and why."),
};

const saved = (r: PageDraftReport) => ({
  id: r.pageId,
  state: "draft",
  languages: r.locales,
  // What the editor's checklist says: a draft may have these, publishing may not.
  openPoints: r.issues.slice(0, MAX_ISSUES),
  ...(r.issues.length > MAX_ISSUES ? { openPointsCut: `${r.issues.length - MAX_ISSUES} more are not listed.` } : {}),
  readyToGoLive: r.issues.length === 0,
  editorLink: beamLink.page(r.pageId),
  next: "Give the staff member the link. They look at the preview and put the page live in BEAM; visitors see nothing of this draft before that.",
});

export const websiteTools: readonly McpTool[] = [
  defineTool({
    name: "list_pages",
    title: "List website pages",
    description: "The pages of BEAM's website: id, kind, title, address, whether it is live, the languages that are missing, and whether changes wait as a draft. Search by title or address. Use get_page for the content of one.",
    input: z.strictObject({ q: z.string().trim().max(100).optional().describe("Part of the title or the address."), page }),
    permissions: ["site.edit"],
    access: "read",
    run: async (ctx, input) => {
      const list = paged(await listSitePages(ctx.tx, { q: input.q, locale: ctx.locale }), input.page);
      return {
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        pages: list.items.map((p) => ({ id: p.pageId, kind: p.kind, title: p.title, path: p.address, status: p.status, isLive: p.isLive, missingLanguages: p.missingLocales, hasDraft: p.hasChanges, goesLiveAt: p.scheduledAt, changedAt: p.changedAt })),
      };
    },
  }),

  defineTool({
    name: "get_page",
    title: "Get a website page",
    description:
      "One page in one language: title, address, blocks, search engine texts and excerpt, of the version visitors see ('live') or of the draft. Also what still stands in the way of putting the draft live. describe_page_blocks explains the blocks. " +
      "A long page is cut to fit one result and says where; read on with 'fromBlock' before you write that language back.",
    input: z.strictObject({
      pageId: z.uuid().describe("A page id from list_pages."),
      locale: z.enum(LOCALES).describe("The language to read."),
      version: z.enum(["draft", "live"]).optional().describe("Default: the draft when there is one, else the live version."),
      fromBlock: z.number().int().min(0).max(MAX_BLOCKS).optional().describe("Skip this many blocks, to read on after a cut."),
    }),
    permissions: ["site.edit"],
    access: "read",
    run: async (ctx, input) => {
      const found = await getSitePage(ctx.tx, input.pageId);
      const v = input.version ? found?.[input.version] : found?.base;
      if (!found || !v) throw new NotFoundError();
      const from = input.fromBlock ?? 0;
      const all = v.blocks[input.locale] ?? [];
      const blocks = fit(all.slice(from), CONTENT_BUDGET);
      return {
        id: found.page.pageId,
        kind: found.page.kind,
        status: found.page.status,
        hasDraft: !!found.draft,
        version: v === found.live ? "live" : v.state,
        languages: v.locales,
        locale: input.locale,
        title: v.title[input.locale] ?? null,
        path: v.paths[input.locale] ?? null,
        seo: v.seo[input.locale] ?? null,
        excerpt: v.excerpt?.[input.locale] ?? null,
        coverMediaId: v.coverMediaId,
        blocks,
        ...(from + blocks.length < all.length ? { truncated: `Blocks ${from} to ${from + blocks.length - 1} of ${all.length}. Call again with fromBlock ${from + blocks.length}.` } : {}),
        openPoints: found.issues.slice(0, MAX_ISSUES),
        editorLink: beamLink.page(found.page.pageId),
      };
    },
  }),

  defineTool({
    name: "describe_page_blocks",
    title: "Describe the website block format",
    description: "The format of a website page's blocks: the JSON Schema of every block type and the rules around them. Read it before create_page_draft or update_page_draft. It is not the format of newsletters.",
    input: NONE,
    permissions: ["site.edit"],
    access: "read",
    // eslint-disable-next-line @typescript-eslint/require-await -- pure, the registry's `run` is async
    run: async () => ({
      blockTypes: BLOCK_TYPES,
      maxBlocksPerLanguage: MAX_BLOCKS,
      rules: [
        "Each language has its own list of blocks. The site has no fallback language: write nl-BE, fr-BE and en.",
        "A block may leave out 'id'; keep the ids of blocks you read with get_page.",
        "'mediaId' comes from list_images, 'pageId' from list_pages, a form's slug from list_forms, a session, product or webinar id from search_content, list_sessions or list_products. Never invent one.",
        "Running text ('doc') is a small JSON document, not Markdown or HTML; see 'exampleDoc'. Headings inside it have level 2, 3 or 4.",
        "A 'testimonial' can be kept or left out, not written or changed: a staff member confirms that the person agreed. Legal pages cannot be changed here.",
        "An 'event' page is the public page of an unpublished or published event; pass that event's id as 'sessionId' to create_page_draft.",
      ],
      exampleDoc: paragraphDoc("One paragraph of text."),
      jsonSchema: z.toJSONSchema(BlockSchema, { reused: "ref", io: "input" }),
    }),
  }),

  defineTool({
    name: "create_page_draft",
    title: "Create a website page as a draft",
    description:
      "Creates a new page of the website as a draft: title, blocks, search engine texts, per language. Read describe_page_blocks first. The page has no public address and is in no menu until a staff member puts it live. " +
      "Returns the id, the link to BEAM's editor and what is still open before it can go live.",
    input: z.strictObject({
      kind: z.enum(KINDS).describe("standard = an information page, offer = what BEAM offers, post = a news item, landing = a page for a campaign, pricing = prices, event = the page of one event."),
      ...content,
      title: LocalizedTextSchema.describe("The page title per language; every language named here is part of the page."),
      sessionId: z.uuid().optional().describe("Only for kind 'event': the event's id from list_sessions or create_event_draft."),
    }),
    permissions: ["site.edit"],
    access: "write",
    run: async (ctx, input) => saved(await createPageDraft(ctx, input)),
  }),

  defineTool({
    name: "update_page_draft",
    title: "Change a website page as a draft",
    description:
      "Changes what you give of a page and keeps the rest, in its draft. On a page that is live the draft starts from what visitors see, and they keep seeing that until a staff member puts the draft live. " +
      "'blocks' replaces the whole list of each language you give: read that language with get_page first and send every block back. Refused for legal pages, archived pages and a draft that already has a date to go live.",
    input: z.strictObject({ pageId: z.uuid().describe("A page id from list_pages."), ...content }),
    permissions: ["site.edit"],
    access: "write",
    run: async (ctx, { pageId, ...patch }) => saved(await updatePageDraft(ctx, pageId, patch)),
  }),

  defineTool({
    name: "get_booking_links",
    title: "Get booking links",
    description:
      "The addresses behind a 'Book' button, in the language asked: one per channel (Google profile, Instagram, Facebook, newsletter), so BEAM counts where a booking came from. " +
      "Give 'campaign' a short name to count one campaign apart, for example 'spring-2027'. A link only opens the booking page; it books nothing and nothing is stored.",
    input: z.strictObject({
      locale: z.enum(LOCALES).optional().describe("Language of the booking page; the staff member's language when left out."),
      campaign: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,59}$/).optional().describe("Small letters, digits, - and _."),
    }),
    permissions: ["email.write", "site.edit"],
    access: "read",
    run: async (ctx, input) => {
      const locale: Locale = input.locale ?? ctx.locale;
      return { locale, links: await listBookingLinks({ locale, campaign: input.campaign }) };
    },
  }),
];
