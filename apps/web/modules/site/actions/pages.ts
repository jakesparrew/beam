"use server";
/**
 * site server actions, pages and versions (site spec section 4, rules 3-16, 54-55; site-P3):
 * createPage, saveDraft, createDraftFromVersion, discardDraft, publishVersion,
 * cancelScheduledPublish, unpublishPage, archivePage, restoreArchivedPage. Editing needs
 * `site.edit`; publishing, scheduling, unpublishing, archiving and restoring need `site.publish`
 * (rule 8). Changes that reach the public site revalidate its cache tags after the commit.
 */
import { z } from "zod";
import { pageEditRequests, pageVersions } from "@beam/db/schema";
import { LinkSchema } from "@beam/core/site";
import { action, type ActionResult } from "@/lib/action";
import { and, ConflictError, eq, NotFoundError, type Ctx } from "@/lib/ctx";
import { pageTags, revalidateSite } from "../server/cache";
import { CreatePageInput, createPageRecord, SaveDraftInput, saveDraftRecord } from "../server/drafts";
import { archivePageTx, cancelScheduleTx, publishVersionTx, restoreArchivedPageTx, scheduleVersionTx, unpublishPageTx } from "../server/publish";
import { findDraft, getVersionOrThrow, insertDraft, lockPage, versionContent } from "../server/versions";

const uuid = z.string().uuid();

const userId = (ctx: Ctx): string | null => (ctx.actor.kind === "staff" ? ctx.actor.userId : null);

/** Runs `impl` and, when it succeeded, revalidates the tags `tagsOf(data)` returns (after the commit). */
function revalidating<I, O>(impl: (raw: unknown) => Promise<ActionResult<O>>, tagsOf: (data: O, raw: I) => string[]) {
  return async (raw: I): Promise<ActionResult<O>> => {
    const result = await impl(raw);
    if (result.ok) revalidateSite(tagsOf(result.data, raw));
    return result;
  };
}

// ---------------------------------------------------------------------------------------------
// createPage
// ---------------------------------------------------------------------------------------------

export const createPage = action({ name: "site.page.create", audience: "staff", permission: "site.edit", input: CreatePageInput }, createPageRecord);

// ---------------------------------------------------------------------------------------------
// saveDraft (rules 3, 14, 15)
// ---------------------------------------------------------------------------------------------

export const saveDraft = action({ name: "site.page.save_draft", audience: "staff", permission: "site.edit", input: SaveDraftInput }, saveDraftRecord);

// ---------------------------------------------------------------------------------------------
// createDraftFromVersion (rule 4: restore version n), discardDraft (rules 14, 55)
// ---------------------------------------------------------------------------------------------

/** Deletes a draft row; refused while a Claude proposal is based on it. */
async function deleteDraft(ctx: Ctx, versionId: string): Promise<void> {
  const tx = ctx.tx;
  const [child] = await tx.select({ id: pageVersions.id }).from(pageVersions).where(eq(pageVersions.basedOnVersionId, versionId)).limit(1);
  if (child) throw new ConflictError("draft_is_proposal_base");
  await tx.update(pageEditRequests).set({ baseVersionId: null }).where(eq(pageEditRequests.baseVersionId, versionId));
  await tx.delete(pageVersions).where(and(eq(pageVersions.id, versionId), eq(pageVersions.state, "draft")));
}

export const createDraftFromVersion = action(
  {
    name: "site.page.restore",
    audience: "staff",
    permission: "site.edit",
    input: z.object({ pageId: uuid, fromVersionId: uuid, replaceExisting: z.boolean() }),
  },
  async (ctx, input): Promise<{ versionId: string }> => {
    const tx = ctx.tx;
    const page = await lockPage(tx, input.pageId);
    if (page.status === "archived") throw new ConflictError("page_archived");
    const from = await getVersionOrThrow(tx, input.fromVersionId);
    if (from.pageId !== page.id) throw new NotFoundError("version_not_found");
    const existing = await findDraft(tx, page.id);
    if (existing) {
      if (!input.replaceExisting) throw new ConflictError("draft_exists");
      await deleteDraft(ctx, existing.id);
    }
    const draft = await insertDraft(tx, {
      pageId: page.id,
      content: { ...versionContent(from), changeSummary: null },
      basedOnVersionId: from.id,
      userId: userId(ctx),
    });
    await ctx.audit({ action: "site.page.restore", entityType: "page", entityId: page.id, oldValue: existing ? { draftVersionId: existing.id } : null, newValue: { versionId: draft.id, fromVersionId: from.id, fromVersion: from.version } });
    return { versionId: draft.id };
  },
);

export const discardDraft = action(
  { name: "site.page.discard_draft", audience: "staff", permission: "site.edit", input: z.object({ versionId: uuid }) },
  async (ctx, input): Promise<{ ok: true }> => {
    const first = await getVersionOrThrow(ctx.tx, input.versionId);
    await lockPage(ctx.tx, first.pageId);
    const version = await getVersionOrThrow(ctx.tx, input.versionId);
    if (version.state !== "draft" || version.publishedAt) throw new ConflictError(`version_${version.state}`);
    await deleteDraft(ctx, version.id);
    await ctx.audit({
      action: "site.page.discard_draft",
      entityType: "page",
      entityId: version.pageId,
      oldValue: { versionId: version.id, version: version.version, scheduledPublishAt: version.scheduledPublishAt },
    });
    return { ok: true };
  },
);

// ---------------------------------------------------------------------------------------------
// publishVersion, cancelScheduledPublish (rules 5-8, 11, 13)
// ---------------------------------------------------------------------------------------------

export type PublishOutput = { publishedAt: string; pageId: string } | { scheduledAt: string; pageId: string };

const publishImpl = action(
  {
    name: "site.page.publish",
    audience: "staff",
    permission: "site.publish",
    input: z.object({ versionId: uuid, scheduleAt: z.string().datetime({ offset: true }).optional() }),
  },
  async (ctx, input): Promise<PublishOutput> => {
    if (input.scheduleAt) {
      const { scheduledAt, pageId } = await scheduleVersionTx(ctx.tx, ctx, input.versionId, new Date(input.scheduleAt));
      return { scheduledAt: scheduledAt.toISOString(), pageId };
    }
    const { publishedAt } = await publishVersionTx(ctx.tx, ctx, input.versionId, {});
    const version = await getVersionOrThrow(ctx.tx, input.versionId);
    return { publishedAt: publishedAt.toISOString(), pageId: version.pageId };
  },
);

/** Publishes now or schedules (`scheduleAt`); refused with `validation` and `fields.issues` (JSON) when a check fails. */
export const publishVersion = revalidating<{ versionId: string; scheduleAt?: string }, PublishOutput>(
  publishImpl,
  (data) => ("publishedAt" in data ? pageTags(data.pageId) : [`site:page:${data.pageId}`]),
);

export const cancelScheduledPublish = action(
  { name: "site.page.unschedule", audience: "staff", permission: "site.publish", input: z.object({ versionId: uuid }) },
  async (ctx, input): Promise<{ ok: true }> => {
    await cancelScheduleTx(ctx.tx, ctx, input.versionId);
    return { ok: true };
  },
);

// ---------------------------------------------------------------------------------------------
// unpublishPage, archivePage, restoreArchivedPage (rules 12, 54, 55)
// ---------------------------------------------------------------------------------------------

const RetireInput = z.object({ pageId: uuid, redirectTo: LinkSchema.optional() });

export const unpublishPage = revalidating<z.input<typeof RetireInput>, { ok: true }>(
  action({ name: "site.page.unpublish", audience: "staff", permission: "site.publish", input: RetireInput }, async (ctx, input): Promise<{ ok: true }> => {
    await unpublishPageTx(ctx.tx, ctx, input.pageId, input.redirectTo);
    return { ok: true };
  }),
  (_d, raw) => pageTags(raw.pageId),
);

export const archivePage = revalidating<z.input<typeof RetireInput>, { ok: true }>(
  action({ name: "site.page.archive", audience: "staff", permission: "site.publish", input: RetireInput }, async (ctx, input): Promise<{ ok: true }> => {
    await archivePageTx(ctx.tx, ctx, input.pageId, input.redirectTo);
    return { ok: true };
  }),
  (_d, raw) => pageTags(raw.pageId),
);

export const restoreArchivedPage = revalidating<{ pageId: string }, { ok: true }>(
  action({ name: "site.page.restore_archived", audience: "staff", permission: "site.publish", input: z.object({ pageId: uuid }) }, async (ctx, input): Promise<{ ok: true }> => {
    await restoreArchivedPageTx(ctx.tx, ctx, input.pageId);
    return { ok: true };
  }),
  (_d, raw) => pageTags(raw.pageId),
);
