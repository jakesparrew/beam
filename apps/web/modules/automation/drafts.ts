/**
 * The records behind `createAutomation` and `saveDraft` (A-1, A-3, A-4) with the helpers every
 * definition and status action shares, as functions of a `Ctx`: the server actions and platform's
 * Claude connector write a working copy through the same code. Nothing here publishes a version or
 * changes a status. The caller checks `automations.write`.
 */
import { z } from "zod";
import { automationGroups, automations, automationVersions } from "@beam/db/schema";
import { AUTOMATION_PURPOSES, parseDefinition, SLUG_RE, type AutomationPurpose, type Definition, type DefinitionIssue } from "@beam/core/automation";
import { ConflictError, eq, NotFoundError, ValidationError, type Ctx, type Tx } from "@/lib/ctx";
import { definitionHash, draftIssues } from "./queries";

const Purpose = z.enum(AUTOMATION_PURPOSES);
const Slug = z.string().trim().min(2).max(80).regex(SLUG_RE, "slug");
export const Name = z.string().trim().min(1).max(160);
export const Description = z.string().trim().max(2000);
const GroupKey = z.string().trim().min(1).max(60);
export const Priority = z.number().int().min(0).max(1000);

export type AutomationRow = typeof automations.$inferSelect;

/** The working copy a new automation starts with: a manual trigger and one email step at +0 (spec 5). */
function starterDefinition(): Record<string, unknown> {
  return {
    schema_version: 1,
    trigger: { manual: true },
    anchor: "enrolment",
    re_entry: "never",
    exit_on: [],
    steps: [{ key: "email_1", type: "email", template: "", at: { from: "enrolment", minutes: 0 } }],
  };
}

export async function lockAutomation(tx: Tx, id: string): Promise<AutomationRow> {
  const [row] = await tx.select().from(automations).where(eq(automations.id, id)).for("update");
  if (!row) throw new NotFoundError("automation_not_found");
  return row;
}

export async function groupByKey(tx: Tx, key: string): Promise<typeof automationGroups.$inferSelect> {
  const [g] = await tx.select().from(automationGroups).where(eq(automationGroups.key, key));
  if (!g) throw new ValidationError("group_unknown", { groupKey: "group_unknown" });
  return g;
}

export const hashOrNull = (def: unknown) => (def === null || def === undefined ? null : definitionHash(def));

/** One audit row per staff action, entity type `automation` (spec 7). */
export async function auditAutomation(ctx: Ctx, actionName: string, id: string, oldValue: unknown, newValue: unknown): Promise<void> {
  await ctx.audit({ action: actionName, entityType: "automation", entityId: id, oldValue, newValue });
}

export const CreateAutomationInput = z
  .object({
    slug: Slug,
    name: Name,
    description: Description.optional(),
    groupKey: GroupKey,
    isMarketing: z.boolean(),
    purpose: Purpose.optional(),
    priority: Priority.optional(),
    duplicateOfId: z.uuid().optional(),
  })
  .refine((i) => !i.isMarketing || i.purpose !== undefined, { path: ["purpose"], message: "purpose_required" });

export async function createAutomationRecord(ctx: Ctx, input: z.infer<typeof CreateAutomationInput>): Promise<{ id: string }> {
  const tx = ctx.tx;
  const group = await groupByKey(tx, input.groupKey);
  let draft: unknown = starterDefinition();
  let gates: { requiresDpia: string | null; requiresFlag: string | null } = { requiresDpia: null, requiresFlag: null };
  if (input.duplicateOfId) {
    const [src] = await tx
      .select({ draft: automations.draftDefinition, current: automationVersions.definition, requiresDpia: automations.requiresDpia, requiresFlag: automations.requiresFlag })
      .from(automations)
      .leftJoin(automationVersions, eq(automationVersions.id, automations.currentVersionId))
      .where(eq(automations.id, input.duplicateOfId));
    if (!src) throw new NotFoundError("automation_not_found");
    draft = src.draft ?? src.current ?? draft;
    // A-5: the duplicate copies the seed-only gates, so duplicating never removes a DPIA or flag gate.
    gates = { requiresDpia: src.requiresDpia, requiresFlag: src.requiresFlag };
  }
  const userId = ctx.actor.kind === "staff" ? ctx.actor.userId : null;
  const [row] = await tx
    .insert(automations)
    .values({
      slug: input.slug,
      name: input.name,
      description: input.description ?? null,
      groupId: group.id,
      priority: input.priority ?? 100,
      status: "draft",
      isMarketing: input.isMarketing,
      purpose: input.purpose ?? null,
      draftDefinition: draft,
      draftUpdatedAt: ctx.now,
      draftUpdatedByUserId: userId,
      requiresDpia: gates.requiresDpia,
      requiresFlag: gates.requiresFlag,
      createdByUserId: userId,
    })
    .onConflictDoNothing({ target: automations.slug })
    .returning({ id: automations.id });
  if (!row) throw new ConflictError("slug_taken");
  await auditAutomation(ctx, "automation.create", row.id, null, {
    slug: input.slug,
    group: input.groupKey,
    isMarketing: input.isMarketing,
    purpose: input.purpose ?? null,
    duplicateOfId: input.duplicateOfId ?? null,
    draftHash: hashOrNull(draft),
  });
  return { id: row.id };
}

export const SaveDraftInput = z.object({
  automationId: z.uuid(),
  definition: z.unknown(),
  name: Name.optional(),
  description: Description.nullable().optional(),
  groupKey: GroupKey.optional(),
  priority: Priority.optional(),
  isMarketing: z.boolean().optional(),
  purpose: Purpose.nullable().optional(),
});

type DraftWrite = Omit<z.infer<typeof SaveDraftInput>, "definition"> & { definition: unknown };

/** The shared path of `saveDraft` and `saveBuilderGraph`: lock, write the working copy, collect its issues, audit. */
export async function writeDraft(ctx: Ctx, input: DraftWrite): Promise<{ issues: DefinitionIssue[] }> {
  const tx = ctx.tx;
  const a = await lockAutomation(tx, input.automationId);
  if (a.status === "archived") throw new ConflictError("automation_archived");
  const group = input.groupKey ? await groupByKey(tx, input.groupKey) : null;
  const isMarketing = input.isMarketing ?? a.isMarketing;
  const purpose = input.purpose === undefined ? a.purpose : input.purpose;
  if (isMarketing && purpose === null) throw new ValidationError("purpose_required", { purpose: "purpose_required" });
  const definition = input.definition === undefined ? a.draftDefinition : input.definition;
  const patch = {
    name: input.name ?? a.name,
    description: input.description === undefined ? a.description : input.description,
    groupId: group?.id ?? a.groupId,
    priority: input.priority ?? a.priority,
    isMarketing,
    purpose,
    draftDefinition: definition ?? null,
    draftUpdatedAt: ctx.now,
    draftUpdatedByUserId: ctx.actor.kind === "staff" ? ctx.actor.userId : null,
    updatedAt: ctx.now,
  };
  await tx.update(automations).set(patch).where(eq(automations.id, a.id));
  const { issues } = await draftIssues(tx, { id: a.id, slug: a.slug, isMarketing, purpose, groupId: patch.groupId }, definition);
  await auditAutomation(
    ctx,
    "automation.update_draft",
    a.id,
    { name: a.name, groupId: a.groupId, priority: a.priority, isMarketing: a.isMarketing, purpose: a.purpose, draftHash: hashOrNull(a.draftDefinition) },
    { name: patch.name, groupId: patch.groupId, priority: patch.priority, isMarketing, purpose, draftHash: hashOrNull(definition), issues: issues.length },
  );
  return { issues };
}

// ---------------------------------------------------------------------------
// Drafts written through platform's Claude connector (`api.ts`)
// ---------------------------------------------------------------------------

/** A webhook step (it sends customer data to another company) or a rule about one person: staff set those in BEAM, and reads leave them out. */
const isStaffOnly = (definition: unknown): boolean => {
  const json = JSON.stringify(definition ?? null);
  return /"type":"webhook"/.test(json) || /"[^"]*person_?id[^"]*":/i.test(json);
};

function checkedDefinition(raw: unknown): Definition {
  const parsed = parseDefinition(raw);
  if (!parsed.ok) throw new ValidationError("definition_invalid", Object.fromEntries(parsed.issues.slice(0, 40).map((i) => [i.path || "definition", i.message])));
  if (isStaffOnly(parsed.value)) throw new ValidationError("automation_staff_only", { definition: "webhook_or_person" });
  return parsed.value;
}

export type AutomationDraftMeta = { name?: string | undefined; description?: string | undefined; groupKey?: string | undefined; isMarketing?: boolean | undefined; purpose?: AutomationPurpose | undefined };
export type AutomationDraftReport = { id: string; issues: DefinitionIssue[] };

/** A new automation in status `draft` whose working copy is `definition`: it has no version, so nothing can run. */
export async function createAutomationDraft(ctx: Ctx, input: AutomationDraftMeta & { name: string; slug: string; groupKey: string; isMarketing: boolean; definition: unknown }): Promise<AutomationDraftReport> {
  const { definition, ...meta } = input;
  const checked = checkedDefinition(definition);
  const { id } = await createAutomationRecord(ctx, CreateAutomationInput.parse(meta));
  return { id, ...(await writeDraft(ctx, { automationId: id, definition: checked })) };
}

/**
 * Changes the working copy. The published version that runs stays as it is until a staff member
 * publishes. The name, group and marketing purpose are not part of a version: on an automation
 * that was ever published a change would work at once, so there only `definition` is accepted.
 */
export async function updateAutomationDraft(ctx: Ctx, input: AutomationDraftMeta & { automationId: string; definition?: unknown }): Promise<AutomationDraftReport> {
  const { automationId, definition, ...meta } = input;
  const a = await lockAutomation(ctx.tx, automationId);
  const changesMeta = Object.values(meta).some((v) => v !== undefined);
  if (changesMeta && (a.status !== "draft" || a.currentVersionId)) throw new ConflictError("automation_live_meta");
  const [current] = a.currentVersionId ? await ctx.tx.select({ definition: automationVersions.definition }).from(automationVersions).where(eq(automationVersions.id, a.currentVersionId)) : [];
  if (definition !== undefined && isStaffOnly(a.draftDefinition ?? current?.definition)) throw new ConflictError("automation_staff_only");
  const { issues } = await writeDraft(ctx, SaveDraftInput.parse({ automationId, definition: definition === undefined ? undefined : checkedDefinition(definition), ...meta }));
  return { id: automationId, issues };
}
