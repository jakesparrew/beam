/**
 * Saving and archiving a segment (crm spec 4.1; rules 3.38 to 3.41), crm-P5: the records behind
 * the `saveSegment` and `archiveSegment` actions (a `"use server"` file exports only actions).
 * platform's Claude connector reaches the same records through `crm/api.ts`, as the staff actor
 * of its context. Saving validates the rule against the allow-lists, refuses `in_segment` cycles
 * and unknown references, and refreshes inline when at most 20,000 persons exist (else it
 * enqueues `segments.refresh_one`). Archiving refuses a segment that a campaign, an automation
 * or another segment still uses (cross-module D61).
 */
import { z } from "zod";
import type { DbOrTx } from "@beam/db";
import { segments } from "@beam/db/schema";
import { hasSegmentCycle, referencedSegmentIds, SegmentRuleSchema, validateSegmentRule, type SegmentRule } from "@beam/core/crm";
import { NotImplementedError } from "@beam/core/errors";
import { ConflictError, eq, NotFoundError, sql, ValidationError, type Ctx } from "@/lib/ctx";
import { rowsOf } from "@/lib/sensitive";
import { isSegmentInUse as automationUsesSegment } from "@/modules/automation/api";
import { isSegmentInUse as emailUsesSegment } from "@/modules/email/api";
import { refreshSegmentInTx } from "./api";
import { uuidArray } from "./sql";

/** Above this many persons a save enqueues the refresh instead of running it inline. */
const INLINE_REFRESH_MAX_PERSONS = 20_000;

export const SaveSegmentInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(1000).optional(),
  kind: z.enum(["dynamic", "static"]),
  definition: SegmentRuleSchema,
  excludeSegmentIds: z.array(z.uuid()).max(20),
});
/** `definition` is checked again by `checkSegmentDefinition`, so a caller may pass it unparsed. */
export type SaveSegmentInput = Omit<z.infer<typeof SaveSegmentInput>, "definition"> & { definition: unknown };

/**
 * Validation of the rule, the references and the exclusions; throws `ValidationError` with rule
 * paths. `id` is the segment being saved (cycle and self-exclusion checks), absent for a new or
 * unsaved rule. Returns the parsed rule.
 */
export async function checkSegmentDefinition(tx: DbOrTx, id: string | undefined, definition: unknown, excludeIds: readonly string[]): Promise<SegmentRule> {
  const checked = validateSegmentRule(definition);
  if (!checked.ok) throw new ValidationError("invalid_segment_rule", checked.issues);
  const refs = referencedSegmentIds(checked.rule);
  const named = [...new Set([...refs, ...excludeIds])];
  const fields: Record<string, string> = {};
  if (id && excludeIds.includes(id)) fields.excludeSegmentIds = "self_exclusion";
  if (named.length) {
    const rows = rowsOf<{ id: string; is_archived: boolean }>(await tx.execute(sql`select id, is_archived from segments where id = any(${uuidArray(named)})`));
    const known = new Map(rows.map((r) => [r.id, r.is_archived]));
    for (const ref of refs) if (!known.has(ref)) fields[`definition.in_segment.${ref}`] = "unknown_segment";
    for (const ex of excludeIds) if (!known.has(ex) && ex !== id) fields.excludeSegmentIds = "unknown_segment";
  }
  if (Object.keys(fields).length) throw new ValidationError("invalid_segment_reference", fields);
  if (id && refs.length) {
    const all = await tx.select({ id: segments.id, definition: segments.definition }).from(segments);
    const graph = Object.fromEntries(all.filter((s) => s.id !== id).map((s) => [s.id, referencedSegmentIds(s.definition as SegmentRule)]));
    if (hasSegmentCycle(id, refs, graph)) throw new ValidationError("segment_cycle", { definition: "segment_cycle" });
  }
  return checked.rule;
}

async function activePersonCount(ctx: Ctx): Promise<number> {
  const [row] = rowsOf<{ n: number | string }>(
    await ctx.tx.execute(sql`select count(*)::int as n from persons where erased_at is null and merged_into_person_id is null`),
  );
  return Number(row?.n ?? 0);
}

/** `count` is null when the refresh was queued instead of run inline. */
export async function saveSegmentRecord(ctx: Ctx, input: SaveSegmentInput): Promise<{ id: string; count: number | null }> {
  const excludeIds = [...new Set(input.excludeSegmentIds)];
  const definition = await checkSegmentDefinition(ctx.tx, input.id, input.definition, excludeIds);
  const values = {
    name: input.name,
    description: input.description?.trim() || null,
    kind: input.kind,
    definition: definition as Record<string, unknown>,
    excludeSegmentIds: excludeIds,
  };
  let id = input.id;
  let old: Record<string, unknown> | null = null;
  if (id) {
    const [row] = await ctx.tx.select().from(segments).where(eq(segments.id, id)).for("update");
    if (!row) throw new NotFoundError("segment_not_found");
    if (row.isArchived) throw new ConflictError("segment_archived");
    old = { name: row.name, description: row.description, kind: row.kind, definition: row.definition, excludeSegmentIds: row.excludeSegmentIds };
    await ctx.tx.update(segments).set(values).where(eq(segments.id, id));
  } else {
    const createdBy = ctx.actor.kind === "staff" ? ctx.actor.userId : null;
    const [row] = await ctx.tx.insert(segments).values({ ...values, createdByUserId: createdBy }).returning({ id: segments.id });
    id = row!.id;
  }
  await ctx.audit({ action: "segment.save", entityType: "segment", entityId: id, oldValue: old, newValue: values });

  if (input.kind === "dynamic" && (await activePersonCount(ctx)) > INLINE_REFRESH_MAX_PERSONS) {
    await ctx.enqueue({ kind: "segments.refresh_one", payload: { segmentId: id, reason: "save" }, key: `segment:${id}:refresh:save:${ctx.requestId}` });
    return { id, count: null };
  }
  const result = await refreshSegmentInTx(ctx.tx, ctx, id, "save");
  return { id, count: result.count };
}

/** email-P6 and automation stubs that are not implemented yet count as "not in use" (crm-P5 spec). */
async function inUse(check: () => Promise<boolean>): Promise<boolean> {
  try {
    return await check();
  } catch (error) {
    if (error instanceof NotImplementedError) return false;
    throw error;
  }
}

export async function archiveSegmentRecord(ctx: Ctx, input: { id: string }): Promise<Record<string, never>> {
  const [row] = await ctx.tx.select().from(segments).where(eq(segments.id, input.id)).for("update");
  if (!row) throw new NotFoundError("segment_not_found");
  if (row.isArchived) return {};
  if ((await inUse(() => automationUsesSegment(ctx.tx, input.id))) || (await inUse(() => emailUsesSegment(ctx.tx, input.id)))) {
    throw new ConflictError("segment_in_use");
  }
  const others = await ctx.tx.select({ id: segments.id, definition: segments.definition, excludes: segments.excludeSegmentIds }).from(segments).where(eq(segments.isArchived, false));
  const usedBySegment = others.some((s) => s.id !== input.id && (s.excludes.includes(input.id) || referencedSegmentIds(s.definition as SegmentRule).includes(input.id)));
  if (usedBySegment) throw new ConflictError("segment_in_use");
  await ctx.tx.update(segments).set({ isArchived: true }).where(eq(segments.id, input.id));
  await ctx.audit({ action: "segment.archive", entityType: "segment", entityId: input.id, oldValue: { isArchived: false }, newValue: { isArchived: true } });
  return {};
}
