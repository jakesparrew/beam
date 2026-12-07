/**
 * The records behind `createForm`, `saveDraft` and `createDraft` (forms spec section 4, rules P9,
 * P12), as functions of a `Ctx`: the server actions and platform's Claude connector write a form
 * through the same code. Nothing here publishes. The caller checks `forms.write`.
 */
import { z } from "zod";
import { forms, formVersions } from "@beam/db/schema";
import {
  defaultSettings,
  FORM_KINDS,
  FormDefinition as FormDefinitionSchema,
  FormScoring as FormScoringSchema,
  validateForPublish,
  type FormDefinition,
  type FormKind,
  type FormScoring,
  type PublishIssue,
} from "@beam/core/forms";
import { LOCALES, LocalizedTextSchema, type Locale, type LocalizedText } from "@beam/core/i18n";
import { and, ConflictError, eq, NotFoundError, ValidationError, type Ctx, type DbOrTx } from "@/lib/ctx";
import { translator } from "@/lib/i18n";
import { copyToDraft, findDraft, insertDraftVersion, parseVersion, updateDraftVersion } from "./versions";

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RESERVED_SLUGS = ["result", "import"];

export const Slug = z
  .string()
  .trim()
  .max(64, "too_long")
  .regex(SLUG_RE, "invalid_slug")
  .refine((s) => !RESERVED_SLUGS.includes(s), "reserved_slug");
export const Locales = z.array(z.enum(LOCALES)).min(1).max(3).transform((l) => [...new Set(l)] as Locale[]);
export const Name = LocalizedTextSchema;

export const staffUserId = (ctx: Ctx): string | null => (ctx.actor.kind === "staff" ? ctx.actor.userId : null);

export async function lockForm(tx: DbOrTx, formId: string) {
  const [form] = await tx.select().from(forms).where(eq(forms.id, formId)).for("update");
  if (!form) throw new NotFoundError("form_not_found");
  return form;
}

export async function assertSlugFree(tx: DbOrTx, slug: string, field = "slug"): Promise<void> {
  const [taken] = await tx.select({ id: forms.id }).from(forms).where(eq(forms.slug, slug));
  if (taken) throw new ValidationError("slug_taken", { [field]: "slug_taken" });
}

/** The starting content of a new form (`template`), with texts from the catalogue in each locale. */
function starterContent(kind: FormKind, template: "blank" | "lead" | "assessment", name: LocalizedText, locales: Locale[]): { definition: FormDefinition; scoring: FormScoring } {
  const L = (key: string): LocalizedText => Object.fromEntries(locales.map((l) => [l, translator(l)(`forms.builder.starter.${key}`)]));
  const settings = defaultSettings(kind, L("submit"));
  const thankYou = { key: "thank_you", kind: "thank_you" as const, title: L("thanks_title"), body: L("thanks_body"), showScore: false, showDimensions: [], ctas: [] };
  const base: FormDefinition = { title: { ...name }, settings, sections: [{ key: "s1", fieldKeys: [] }], fields: {}, logic: [], endings: [thankYou] };
  if (template === "blank") return { definition: { ...base, settings: { ...settings, sendResultEmail: false } }, scoring: { dimensions: [], outcomes: [] } };
  base.fields = {
    email: { key: "email", type: "email", label: L("email"), required: true, sensitive: false, mapsTo: "person.email" },
    first_name: { key: "first_name", type: "short_text", label: L("first_name"), required: false, sensitive: false, mapsTo: "person.first_name" },
  };
  base.sections[0]!.fieldKeys = ["email", "first_name"];
  if (template === "lead") {
    base.fields.newsletter = { key: "newsletter", type: "consent", purpose: "newsletter", label: L("newsletter_label"), wording: L("newsletter_wording"), required: false, sensitive: false };
    base.sections[0]!.fieldKeys.push("newsletter");
    return { definition: { ...base, settings: { ...settings, sendResultEmail: false } }, scoring: { dimensions: [], outcomes: [] } };
  }
  base.fields.q1 = { key: "q1", type: "rating", scale: 5, label: L("question"), required: true, sensitive: false, weights: { score: 1 } };
  base.sections.push({ key: "s2", title: L("questions"), fieldKeys: ["q1"] });
  base.endings = [
    {
      key: "result",
      kind: "result",
      title: L("result_title"),
      body: L("result_body"),
      showScore: true,
      showDimensions: ["score"],
      ctas: [],
      email: { subject: L("email_subject"), intro: L("email_intro") },
    },
  ];
  const scoring: FormScoring = {
    dimensions: [
      {
        key: "score",
        label: L("dimension"),
        kind: "sum",
        ranges: [
          { key: "low", from: 0, to: 3, label: L("range_low") },
          { key: "high", from: 3, to: 5, label: L("range_high") },
        ],
      },
    ],
    outcomes: [],
  };
  return { definition: { ...base, settings: { ...settings, sendResultEmail: true } }, scoring };
}

export const CreateFormInput = z
  .object({ slug: Slug, kind: z.enum(FORM_KINDS), name: Name, locales: Locales, template: z.enum(["blank", "lead", "assessment"]).optional() })
  .strict();

/** P12 `(none) -> draft`: a new draft form with version 1, from `content` or else a template. */
export async function createFormRecord(ctx: Ctx, i: z.infer<typeof CreateFormInput>, content?: { definition: FormDefinition; scoring: FormScoring }): Promise<{ formId: string; versionId: string }> {
  await assertSlugFree(ctx.tx, i.slug);
  const userId = staffUserId(ctx);
  const [form] = await ctx.tx
    .insert(forms)
    .values({ slug: i.slug, kind: i.kind, name: i.name, status: "draft", createdByUserId: userId })
    .onConflictDoNothing({ target: forms.slug })
    .returning({ id: forms.id });
  if (!form) throw new ValidationError("slug_taken", { slug: "slug_taken" });
  const v = await insertDraftVersion(ctx.tx, { formId: form.id, version: 1, ...(content ?? starterContent(i.kind, i.template ?? "blank", i.name, i.locales)), locales: i.locales, createdByUserId: userId });
  await ctx.audit({ action: "forms.created", entityType: "form", entityId: form.id, newValue: { slug: i.slug, kind: i.kind, locales: i.locales, template: i.template ?? "blank", definitionHash: v.definitionHash } });
  return { formId: form.id, versionId: v.versionId };
}

export const SaveDraftInput = z
  .object({
    formId: z.uuid(),
    versionId: z.uuid(),
    definition: FormDefinitionSchema,
    scoring: FormScoringSchema,
    locales: Locales,
    changeNote: z.string().trim().max(500).nullable().optional(),
    expectedHash: z.string().min(1),
  })
  .strict();

/** Saves the draft (autosave). `conflict` when another editor saved since `expectedHash`. */
export async function saveDraftRecord(ctx: Ctx, i: z.infer<typeof SaveDraftInput>): Promise<{ definitionHash: string; issues: PublishIssue[] }> {
  const [form] = await ctx.tx.select().from(forms).where(eq(forms.id, i.formId));
  if (!form) throw new NotFoundError("form_not_found");
  const [row] = await ctx.tx.select({ id: formVersions.id, publishedAt: formVersions.publishedAt }).from(formVersions).where(and(eq(formVersions.id, i.versionId), eq(formVersions.formId, i.formId)));
  if (!row) throw new NotFoundError("version_not_found");
  if (row.publishedAt) throw new ConflictError("version_published");
  const r = await updateDraftVersion(ctx.tx, {
    versionId: i.versionId,
    definition: i.definition,
    scoring: i.scoring,
    locales: i.locales,
    expectedHash: i.expectedHash,
    ...(i.changeNote !== undefined ? { changeNote: i.changeNote } : {}),
  });
  await ctx.tx.update(forms).set({ updatedAt: ctx.now }).where(eq(forms.id, i.formId));
  if (r.definitionHash !== i.expectedHash) {
    await ctx.audit({ action: "forms.draft_saved", entityType: "form_version", entityId: i.versionId, oldValue: { definitionHash: i.expectedHash }, newValue: { definitionHash: r.definitionHash } });
  }
  return { definitionHash: r.definitionHash, issues: validateForPublish(form.kind, i.definition, i.scoring, i.locales) };
}

/** P9: a new draft copied from a version (default: the current one); `conflict` when a draft exists. */
export async function createDraftRecord(ctx: Ctx, i: { formId: string; fromVersionId?: string | undefined }): Promise<{ versionId: string }> {
  await lockForm(ctx.tx, i.formId);
  const r = await copyToDraft(ctx.tx, { formId: i.formId, ...(i.fromVersionId ? { fromVersionId: i.fromVersionId } : {}), createdByUserId: staffUserId(ctx) });
  await ctx.audit({ action: "forms.draft_created", entityType: "form_version", entityId: r.versionId, newValue: { version: r.version, fromVersionId: i.fromVersionId ?? null } });
  return { versionId: r.versionId };
}

// ---------------------------------------------------------------------------
// Drafts written through platform's Claude connector (`api.ts`)
// ---------------------------------------------------------------------------

export type FormContentInput = { definition?: unknown; scoring?: unknown };
export type FormDraftReport = { formId: string; versionId: string; contentHash: string; issues: PublishIssue[] };

function checked<T>(schema: z.ZodType<T>, raw: unknown, name: string): T {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new ValidationError("form_invalid", Object.fromEntries(parsed.error.issues.slice(0, 40).map((issue) => [[name, ...issue.path].join("."), issue.message])));
}

async function draftReport(ctx: Ctx, kind: FormKind, formId: string): Promise<FormDraftReport> {
  const draft = (await findDraft(ctx.tx, formId))!;
  const c = parseVersion(draft);
  return { formId, versionId: draft.id, contentHash: draft.definitionHash, issues: validateForPublish(kind, c.definition, c.scoring, c.locales) };
}

/** A new form in status `draft`: it has no public address until a staff member publishes it. */
export async function createFormDraft(ctx: Ctx, input: z.input<typeof CreateFormInput> & FormContentInput): Promise<FormDraftReport> {
  const { definition, scoring, ...meta } = input;
  const i = checked(CreateFormInput, meta, "form");
  const content = definition === undefined ? undefined : { definition: checked(FormDefinitionSchema, definition, "definition"), scoring: checked(FormScoringSchema, scoring ?? {}, "scoring") };
  const { formId } = await createFormRecord(ctx, i, content);
  return draftReport(ctx, i.kind, formId);
}

/**
 * Changes the working version; a published form gets one copied from the version that is live,
 * which stays as it is. `basedOn` is the content hash the writer read (the draft's, or the
 * published version's while there is no draft), so edits made since are never overwritten.
 */
export async function updateFormDraft(ctx: Ctx, input: FormContentInput & { formId: string; basedOn: string; locales?: Locale[] | undefined }): Promise<FormDraftReport> {
  const form = await lockForm(ctx.tx, input.formId);
  if (form.status === "archived") throw new ConflictError("form_archived");
  if (!(await findDraft(ctx.tx, form.id))) await createDraftRecord(ctx, { formId: form.id });
  const draft = (await findDraft(ctx.tx, form.id))!;
  if (draft.definitionHash !== input.basedOn) throw new ConflictError("form_changed");
  const now = parseVersion(draft);
  await saveDraftRecord(ctx, {
    formId: form.id,
    versionId: draft.id,
    definition: input.definition === undefined ? now.definition : checked(FormDefinitionSchema, input.definition, "definition"),
    scoring: input.scoring === undefined ? now.scoring : checked(FormScoringSchema, input.scoring, "scoring"),
    locales: input.locales ?? now.locales,
    expectedHash: draft.definitionHash,
  });
  return draftReport(ctx, form.kind, form.id);
}
