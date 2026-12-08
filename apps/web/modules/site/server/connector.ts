/**
 * What platform's Claude connector does with website pages (`../api.ts`), as the staff actor of
 * `ctx`. It writes drafts only. Publishing, scheduling, unpublishing, archiving and the menus stay
 * with a staff member, and so do the texts with legal weight: legal pages, and testimonials, whose
 * author must have agreed.
 */
import { randomUUID } from "node:crypto";
import { LOCALES, type Locale, type LocalizedText } from "@beam/core/i18n";
import { BLOCK_TYPES, BlocksByLocale, slugifySegment, type Block, type PageKind, type PageSeo, type PublishIssue, type VersionContent } from "@beam/core/site";
import { ConflictError, NotFoundError, ValidationError, type Ctx } from "@/lib/ctx";
import { createPageRecord, saveDraftRecord } from "./drafts";
import { findDraft, getVersionRow, lockPage, versionContent } from "./versions";

/** The kinds a connector may create: no legal page, and none of the kinds that exist once (home, overviews, contact). */
export type DraftPageKind = Extract<PageKind, "standard" | "offer" | "pricing" | "event" | "post" | "landing">;

type PerLocale<T> = Partial<Record<Locale, T | undefined>>;

export type PagePatch = {
  title?: LocalizedText | undefined;
  paths?: PerLocale<string> | undefined;
  /** A language given replaces that language's whole list. Blocks may leave out `id`. */
  blocks?: PerLocale<unknown[]> | undefined;
  seo?: PerLocale<PageSeo> | undefined;
  excerpt?: LocalizedText | undefined;
  coverMediaId?: string | null | undefined;
  changeSummary?: string | undefined;
};

export type PageDraftReport = { pageId: string; versionId: string; locales: Locale[]; issues: PublishIssue[] };

const defined = <T>(values: PerLocale<T> | undefined): Partial<Record<Locale, T>> => Object.fromEntries(Object.entries(values ?? {}).filter(([, v]) => v !== undefined));

/** The lists as the editor would save them (missing ids generated), or a refusal with the place of each problem. */
function parsedBlocks(blocks: PerLocale<unknown[]>): BlocksByLocale {
  const withId = (b: unknown) => {
    const block = b as { id?: unknown; type?: unknown } | null;
    return block && typeof block === "object" && block.id === undefined && (BLOCK_TYPES as readonly unknown[]).includes(block.type) ? { id: randomUUID(), ...block } : b;
  };
  const parsed = BlocksByLocale.safeParse(Object.fromEntries(Object.entries(defined(blocks)).map(([locale, list]) => [locale, list.map(withId)])));
  if (parsed.success) return parsed.data;
  throw new ValidationError("invalid_blocks", Object.fromEntries(parsed.error.issues.slice(0, 40).map((i) => [i.path.join(".") || "blocks", i.message])));
}

/** Only a person can confirm that someone agreed to be quoted: a testimonial stays as it is or goes. */
function assertNoNewTestimonial(before: VersionContent, blocks: BlocksByLocale): void {
  const quotes = (lists: BlocksByLocale) =>
    Object.values(lists).flatMap((list: Block[] | undefined) => (list ?? []).flatMap((b) => (b.type === "testimonial" ? [JSON.stringify([b.quote, b.authorName, b.authorDetail ?? ""])] : [])));
  const known = new Set(quotes(before.blocks));
  if (quotes(blocks).some((q) => !known.has(q))) throw new ValidationError("testimonial_needs_person", { blocks: "testimonial" });
}

/**
 * The editor's save for what is given; everything else keeps what the draft (without one: the live
 * version) says. Refuses legal and archived pages, and a draft that is scheduled to go live: that
 * change would reach visitors without anyone looking at it.
 */
export async function patchPageDraft(ctx: Ctx, pageId: string, patch: PagePatch): Promise<PageDraftReport> {
  const page = await lockPage(ctx.tx, pageId);
  if (page.kind === "legal") throw new ConflictError("legal_page");
  const draft = await findDraft(ctx.tx, page.id);
  if (draft?.scheduledPublishAt) throw new ConflictError("draft_scheduled");
  const base = draft ?? (page.currentVersionId ? await getVersionRow(ctx.tx, page.currentVersionId) : null);
  if (!base) throw new NotFoundError("version_not_found");
  const before = versionContent(base);
  const given = patch.blocks ? parsedBlocks(patch.blocks) : {};
  assertNoNewTestimonial(before, given);
  const title = { ...before.title, ...patch.title };
  const blocks = { ...before.blocks, ...given };
  const locales = LOCALES.filter((l) => before.locales.includes(l) || !!title[l]?.trim() || !!blocks[l]?.length);
  const paths = { ...before.paths, ...defined(patch.paths) };
  // A language added here gets the address the editor would suggest.
  for (const l of locales) paths[l] ??= slugifySegment(title[l] ?? "") || page.slug;
  const saved = await saveDraftRecord(ctx, {
    pageId: page.id,
    ...(draft ? { versionId: draft.id } : {}),
    title,
    paths,
    blocks,
    seo: { ...before.seo, ...defined(patch.seo) },
    excerpt: patch.excerpt ? { ...before.excerpt, ...patch.excerpt } : before.excerpt,
    coverMediaId: patch.coverMediaId === undefined ? before.coverMediaId : patch.coverMediaId,
    locales,
    isMaterialChange: before.isMaterialChange ?? false,
    changeSummary: patch.changeSummary ?? draft?.changeSummary ?? null,
  });
  return { pageId: page.id, versionId: saved.versionId, locales, issues: saved.issues };
}

export type NewPageInput = PagePatch & { kind: DraftPageKind; title: LocalizedText; slug?: string | undefined; sessionId?: string | undefined };

/** A new page that is on no menu and at no address until a staff member publishes it. */
export async function createPageDraft(ctx: Ctx, input: NewPageInput): Promise<PageDraftReport> {
  const { kind, slug, sessionId, ...patch } = input;
  const locales = LOCALES.filter((l) => !!input.title[l]?.trim());
  if (!locales.length) throw new ValidationError("title_missing", { title: "required" });
  const ownSlug = slug ?? slugifySegment(input.title.en ?? input.title[locales[0]!]!).slice(0, 80).replace(/-+$/, "");
  const { pageId } = await createPageRecord(ctx, { kind, slug: ownSlug, title: input.title, locales, ...(sessionId ? { sessionId } : {}) });
  return patchPageDraft(ctx, pageId, patch);
}
