"use server";
/**
 * Segment actions (crm spec 4.1; rules 3.38 to 3.41), crm-P5. Segments are edited with
 * `email.write` (decision 24). Saving and archiving are the records of `./save.ts`.
 */
import { z } from "zod";
import { segmentMembers, segments } from "@beam/db/schema";
import { SegmentRuleSchema, validateSegmentRule } from "@beam/core/crm";
import { action } from "@/lib/action";
import { and, ConflictError, eq, inArray, NotFoundError, sql, ValidationError } from "@/lib/ctx";
import { rowsOf } from "@/lib/sensitive";
import { searchPersons } from "../persons/api";
import { countAudience, writeMembershipEvents } from "./api";
import { findPersonIdsByCustomerNumbers, previewSegment } from "./queries";
import { archiveSegmentRecord, SaveSegmentInput, saveSegmentRecord } from "./save";
import { uuidArray } from "./sql";

export const saveSegment = action(
  { name: "crm.save_segment", audience: "staff", permission: "email.write", input: SaveSegmentInput, audit: false },
  (ctx, input): Promise<{ id: string; count: number | null }> => saveSegmentRecord(ctx, input),
);

export const archiveSegment = action(
  { name: "crm.archive_segment", audience: "staff", permission: "email.write", input: z.object({ id: z.uuid() }), audit: false },
  (ctx, input): Promise<Record<string, never>> => archiveSegmentRecord(ctx, input),
);

export const setStaticMembers = action(
  {
    name: "crm.set_static_members",
    audience: "staff",
    permission: "email.write",
    input: z.object({ segmentId: z.uuid(), add: z.array(z.uuid()).max(5000), remove: z.array(z.uuid()).max(5000) }),
    audit: false,
  },
  async (ctx, input): Promise<{ added: number; removed: number }> => {
    const [row] = await ctx.tx.select().from(segments).where(eq(segments.id, input.segmentId)).for("update");
    if (!row) throw new NotFoundError("segment_not_found");
    if (row.kind !== "static") throw new ConflictError("segment_not_static");
    if (row.isArchived) throw new ConflictError("segment_archived");
    const removeIds = [...new Set(input.remove)];
    const addIds = [...new Set(input.add)].filter((pid) => !removeIds.includes(pid));
    let added: string[] = [];
    if (addIds.length) {
      added = rowsOf<{ person_id: string }>(
        await ctx.tx.execute(sql`
          insert into segment_members (segment_id, person_id, source, computed_at)
          select ${input.segmentId}::uuid, p.id, 'manual', ${ctx.now.toISOString()}::timestamptz
          from persons p where p.id = any(${uuidArray(addIds)}) and p.erased_at is null and p.merged_into_person_id is null
          on conflict (segment_id, person_id) do nothing
          returning person_id`),
      ).map((r) => r.person_id);
    }
    let removed: string[] = [];
    if (removeIds.length) {
      removed = (
        await ctx.tx
          .delete(segmentMembers)
          .where(and(eq(segmentMembers.segmentId, input.segmentId), inArray(segmentMembers.personId, removeIds)))
          .returning({ personId: segmentMembers.personId })
      ).map((r) => r.personId);
    }
    await writeMembershipEvents(ctx.tx, ctx, input.segmentId, "enter", added);
    await writeMembershipEvents(ctx.tx, ctx, input.segmentId, "leave", removed);
    const count = await countAudience(ctx.tx, input.segmentId);
    await ctx.tx.update(segments).set({ lastCount: count, lastCountedAt: ctx.now }).where(eq(segments.id, input.segmentId));
    await ctx.audit({ action: "segment.members", entityType: "segment", entityId: input.segmentId, newValue: { added: added.length, removed: removed.length } });
    return { added: added.length, removed: removed.length };
  },
);

export const refreshSegmentNow = action(
  { name: "crm.refresh_segment", audience: "staff", permission: "email.write", input: z.object({ segmentId: z.uuid() }), audit: false },
  async (ctx, input): Promise<{ jobId: string }> => {
    const [row] = await ctx.tx.select({ id: segments.id }).from(segments).where(eq(segments.id, input.segmentId));
    if (!row) throw new NotFoundError("segment_not_found");
    const job = await ctx.enqueue({
      kind: "segments.refresh_one",
      payload: { segmentId: input.segmentId, reason: "manual" },
      key: `segment:${input.segmentId}:refresh:manual:${ctx.requestId}`,
    });
    return { jobId: job.id };
  },
);

/** The builder's live count and sample (debounced by the client); SQL only for technical admins. */
export const previewSegmentRule = action(
  {
    name: "crm.preview_segment",
    audience: "staff",
    permission: "persons.read",
    input: z.object({ definition: SegmentRuleSchema, excludeIds: z.array(z.uuid()).max(20) }),
    audit: false,
  },
  async (ctx, input) => {
    const checked = validateSegmentRule(input.definition);
    if (!checked.ok) throw new ValidationError("invalid_segment_rule", checked.issues);
    const showSql = ctx.actor.kind === "staff" && ctx.actor.roleKey === "technical_admin";
    return previewSegment(ctx.tx, { definition: checked.rule, excludeIds: input.excludeIds, showSql, now: ctx.now });
  },
);

/** Static member pickers: a name or number search, or a pasted list of customer numbers. */
export const findSegmentPersons = action(
  {
    name: "crm.find_segment_persons",
    audience: "staff",
    permission: "email.write",
    input: z.object({ q: z.string().trim().max(100).optional(), customerNumbers: z.array(z.string().max(30)).max(5000).optional() }),
    audit: false,
  },
  async (ctx, input): Promise<{ persons: Array<{ id: string; customerNumber: string; name: string }>; ids: string[]; unknown: string[] }> => {
    if (input.customerNumbers?.length) {
      const { ids, unknown } = await findPersonIdsByCustomerNumbers(ctx.tx, input.customerNumbers);
      return { persons: [], ids, unknown };
    }
    if (!input.q) return { persons: [], ids: [], unknown: [] };
    const rows = await searchPersons(ctx.tx, { q: input.q, limit: 10 });
    return { persons: rows.map((r) => ({ id: r.personId, customerNumber: r.customerNumber, name: r.name })), ids: [], unknown: [] };
  },
);
