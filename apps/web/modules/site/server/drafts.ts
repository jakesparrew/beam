/**
 * The records behind `createPage` and `saveDraft` (site rules 3, 14, 15), as functions of a `Ctx`:
 * the server actions and platform's Claude connector (`./connector.ts`) write a page draft through
 * the same code. Nothing here publishes. The caller checks `site.edit`.
 */
import { z } from "zod";
import { pages, sessions } from "@beam/db/schema";
import { LOCALES, LocalizedTextSchema, type Locale } from "@beam/core/i18n";
import { BlocksByLocale, LEGAL_KEYS, PAGE_KINDS, PathsSchema, SeoByLocale, SINGLETON_KINDS, slugifySegment, type PageKind, type PublishIssue, type VersionContent } from "@beam/core/site";
import { and, ConflictError, eq, ne, ValidationError, type Ctx } from "@/lib/ctx";
import { checkContent } from "./refs";
import { contentDigest, findDraft, insertDraft, lockPage, updateDraftContent, versionContent } from "./versions";

const Locales = z.array(z.enum(LOCALES)).min(1).max(3);
const uuid = z.string().uuid();
/** Edge case 29: a body over 1 MB is refused. */
const MAX_BODY_BYTES = 1_048_576;

const userId = (ctx: Ctx): string | null => (ctx.actor.kind === "staff" ? ctx.actor.userId : null);

export const CreatePageInput = z.object({
  kind: z.enum(PAGE_KINDS as [PageKind, ...PageKind[]]),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80),
  title: LocalizedTextSchema,
  locales: Locales,
  legalKey: z.enum(LEGAL_KEYS as [string, ...string[]]).optional(),
  sessionId: uuid.optional(),
});

/** Paths suggested for a new page: `''` for home, otherwise the slugified title (or slug) per locale. */
function suggestedPaths(kind: PageKind, slug: string, title: Partial<Record<Locale, string>>, locales: readonly Locale[]): Partial<Record<Locale, string>> {
  const out: Partial<Record<Locale, string>> = {};
  for (const l of locales) out[l] = kind === "home" ? "" : slugifySegment(title[l] ?? "") || slug;
  return out;
}

export async function createPageRecord(ctx: Ctx, input: z.infer<typeof CreatePageInput>): Promise<{ pageId: string; versionId: string }> {
  const tx = ctx.tx;
  if ((input.kind === "legal") !== !!input.legalKey) throw new ValidationError("validation", { legalKey: input.kind === "legal" ? "required" : "not_allowed" });
  if (input.sessionId && input.kind !== "event") throw new ValidationError("validation", { sessionId: "not_allowed" });
  if (input.sessionId) {
    const [s] = await tx.select({ kind: sessions.kind }).from(sessions).where(eq(sessions.id, input.sessionId));
    if (s?.kind !== "event") throw new ValidationError("validation", { sessionId: "not_an_event" });
  }
  const [taken] = await tx.select({ id: pages.id }).from(pages).where(eq(pages.slug, input.slug));
  if (taken) throw new ValidationError("slug_taken", { slug: "taken" });
  const live = and(ne(pages.status, "archived"));
  if (SINGLETON_KINDS.includes(input.kind)) {
    const [other] = await tx.select({ slug: pages.slug }).from(pages).where(and(live, eq(pages.kind, input.kind)));
    if (other) throw new ConflictError(`kind_taken:${other.slug}`);
  }
  if (input.legalKey) {
    const [other] = await tx.select({ slug: pages.slug }).from(pages).where(and(live, eq(pages.legalKey, input.legalKey as never)));
    if (other) throw new ConflictError(`legal_key_taken:${other.slug}`);
  }
  if (input.sessionId) {
    const [other] = await tx.select({ slug: pages.slug }).from(pages).where(and(live, eq(pages.sessionId, input.sessionId)));
    if (other) throw new ConflictError(`session_taken:${other.slug}`);
  }
  const [page] = await tx
    .insert(pages)
    .values({ kind: input.kind, slug: input.slug, legalKey: (input.legalKey ?? null) as never, sessionId: input.sessionId ?? null, createdByUserId: userId(ctx) })
    .returning();
  const locales = LOCALES.filter((l) => input.locales.includes(l));
  const draft = await insertDraft(tx, {
    pageId: page!.id,
    content: { title: input.title, paths: suggestedPaths(input.kind, input.slug, input.title, locales), blocks: {}, seo: {}, locales },
    basedOnVersionId: null,
    userId: userId(ctx),
  });
  await ctx.audit({ action: "site.page.create", entityType: "page", entityId: page!.id, newValue: { kind: input.kind, slug: input.slug, locales, versionId: draft.id } });
  return { pageId: page!.id, versionId: draft.id };
}

export const SaveDraftInput = z.object({
  pageId: uuid,
  versionId: uuid.optional(),
  expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
  title: LocalizedTextSchema,
  paths: PathsSchema,
  blocks: BlocksByLocale,
  seo: SeoByLocale,
  excerpt: LocalizedTextSchema.nullish(),
  coverMediaId: uuid.nullish(),
  locales: Locales,
  isMaterialChange: z.boolean(),
  changeSummary: z.string().max(500).nullish(),
});

export async function saveDraftRecord(ctx: Ctx, input: z.infer<typeof SaveDraftInput>): Promise<{ versionId: string; updatedAt: string; issues: PublishIssue[] }> {
  if (JSON.stringify(input).length > MAX_BODY_BYTES) throw new ValidationError("body_too_large", { blocks: "too_large" });
  const tx = ctx.tx;
  const page = await lockPage(tx, input.pageId);
  if (page.status === "archived") throw new ConflictError("page_archived");
  const content: VersionContent & { changeSummary: string | null } = {
    title: input.title,
    paths: input.paths,
    blocks: input.blocks,
    seo: input.seo,
    excerpt: input.excerpt ?? null,
    coverMediaId: input.coverMediaId ?? null,
    locales: LOCALES.filter((l) => input.locales.includes(l)),
    isMaterialChange: input.isMaterialChange,
    changeSummary: input.changeSummary ?? null,
  };
  const draft = await findDraft(tx, page.id);
  let saved;
  let oldValue: { versionId: string; sha256: string } | null = null;
  if (input.versionId) {
    if (!draft || draft.id !== input.versionId) throw new ConflictError("draft_changed");
    if (input.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== draft.updatedAt.getTime()) throw new ConflictError("draft_changed");
    oldValue = { versionId: draft.id, sha256: contentDigest({ ...versionContent(draft), changeSummary: draft.changeSummary }) };
    saved = await updateDraftContent(tx, draft, content);
  } else {
    if (draft) throw new ConflictError("draft_exists");
    saved = await insertDraft(tx, { pageId: page.id, content, basedOnVersionId: page.currentVersionId, userId: userId(ctx) });
  }
  await tx.update(pages).set({ updatedAt: ctx.now }).where(eq(pages.id, page.id));
  await ctx.audit({
    action: "site.page.save_draft",
    entityType: "page",
    entityId: page.id,
    oldValue,
    newValue: { versionId: saved.id, sha256: contentDigest(content) },
  });
  const issues = await checkContent(tx, page, content);
  return { versionId: saved.id, updatedAt: saved.updatedAt.toISOString(), issues };
}
