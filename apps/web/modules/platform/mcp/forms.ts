/**
 * Form tools of the Claude connector: which forms exist, what they ask and how often they were
 * started and completed, and new forms or changes as a draft version. Never an answer or who gave
 * it. Publishing and archiving stay with a staff member in BEAM.
 */
import { z } from "zod";
import { FORM_KINDS, FORM_LIMITS, FormDefinition, FormScoring } from "@beam/core/forms";
import { LOCALES, LocalizedTextSchema } from "@beam/core/i18n";
import { NotFoundError } from "@/lib/ctx";
import { createFormDraft, getFormContent, listFormSummaries, updateFormDraft, type FormDraftReport } from "@/modules/forms/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, MAX_CONTENT, NONE, page, paged, ruleCount, SMALL_AUDIENCE } from "./shared";

const STATUSES = ["draft", "published", "archived"] as const;
const MAX_ISSUES = 40;

const definition = z.record(z.string(), z.unknown()).describe("The whole form: title, settings, sections, fields, logic and endings, in the format describe_form_fields explains.");
const scoring = z.record(z.string(), z.unknown()).describe("Scores and outcomes of an assessment, in the format describe_form_fields explains. Leave it out for a form without a result.");
const locales = z.array(z.enum(LOCALES)).min(1).max(3).describe("The languages the form is offered in; every text is needed in each of them.");

const saved = (r: FormDraftReport) => ({
  id: r.formId,
  state: "draft",
  contentHash: r.contentHash,
  openPoints: r.issues.slice(0, MAX_ISSUES),
  ...(r.issues.length > MAX_ISSUES ? { openPointsCut: `${r.issues.length - MAX_ISSUES} more are not listed.` } : {}),
  readyToGoLive: !r.issues.some((i) => i.level === "error"),
  editorLink: beamLink.form(r.formId),
  next: "Give the staff member the link. They try the form and put it live in BEAM; nobody else can open it before that.",
});

export const formTools: readonly McpTool[] = [
  defineTool({
    name: "list_forms",
    title: "List forms",
    description:
      "The forms of BEAM (contact, lead, registration, intake, assessment): id, slug, name, kind, status, languages, whether a draft waits, and how often it was started and completed in the last 30 days " +
      `(not given under ${SMALL_AUDIENCE}). Use get_form for the questions of one. Never returns answers.`,
    input: z.strictObject({ status: z.enum(STATUSES).optional(), q: z.string().trim().max(100).optional().describe("Part of the name or slug."), page }),
    permissions: ["forms.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const list = paged(await listFormSummaries(ctx.tx, { ...(input.status ? { status: input.status } : {}), ...(input.q ? { q: input.q } : {}) }), input.page);
      return {
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        forms: list.items.map((f) => ({
          id: f.id,
          slug: f.slug,
          name: f.name,
          kind: f.kind,
          status: f.status,
          languages: f.locales,
          hasDraft: f.hasDraft,
          last30Days: { started: ruleCount(f.started30d), completed: ruleCount(f.completed30d) },
        })),
      };
    },
  }),

  defineTool({
    name: "get_form",
    title: "Get a form",
    description:
      "One form with what it asks: settings, sections, fields, logic, endings and scoring, of the draft or of the version that is live, with the totals of the last 7 days " +
      `(not given under ${SMALL_AUDIENCE}). 'contentHash' is what update_form_draft needs to change it. Never returns answers.`,
    input: z.strictObject({
      formId: z.uuid().describe("A form id from list_forms."),
      version: z.enum(["draft", "live"]).optional().describe("Default: the draft when there is one, else the live version. Changes always build on the draft."),
    }),
    permissions: ["forms.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const found = await getFormContent(ctx.tx, input.formId, input.version === "live" ? "published" : "draft");
      if (!found) throw new NotFoundError();
      const { form, content: c } = found;
      const f = form.funnel7d;
      const tooLarge = !!c && JSON.stringify([c.definition, c.scoring]).length > MAX_CONTENT;
      return {
        id: form.id,
        slug: form.slug,
        name: form.name,
        kind: form.kind,
        status: form.status,
        hasDraft: !!form.draft,
        version: c ? (c.publishedAt ? "live" : "draft") : null,
        languages: c?.locales ?? [],
        last7Days: { views: ruleCount(f.views), started: ruleCount(f.started), completed: ruleCount(f.completed) },
        ...(c && !tooLarge ? { contentHash: c.definitionHash, definition: c.definition, scoring: c.scoring } : {}),
        ...(c && tooLarge
          ? {
              outline: c.definition.sections.map((s) => ({ section: s.key, questions: s.fieldKeys.slice(0, 60).map((k) => ({ key: k, type: c.definition.fields[k]?.type, label: c.definition.fields[k]?.label[ctx.locale]?.slice(0, 120) })) })),
              note: "This form is too large to read or change here in full: only its questions are listed. A staff member changes it in BEAM.",
            }
          : {}),
        editorLink: beamLink.form(form.id),
      };
    },
  }),

  defineTool({
    name: "describe_form_fields",
    title: "Describe the form format",
    description: "The format of a form: the JSON Schema of the definition (fields, sections, logic, endings, settings) and of the scoring, with the rules around them. Read it before create_form_draft or update_form_draft.",
    input: NONE,
    permissions: ["forms.write"],
    access: "read",
    // eslint-disable-next-line @typescript-eslint/require-await -- pure, the registry's `run` is async
    run: async () => ({
      kinds: FORM_KINDS,
      limits: FORM_LIMITS,
      rules: [
        "Start with create_form_draft and a 'template' (lead or assessment), read it back with get_form and change that: it has the settings and the thank-you page a form needs.",
        "'fields' is an object from key to field, and each field repeats its own 'key'. 'sections' put the keys in order; a section is one step on screen.",
        "Every text is an object per language. A form needs every text in every language it is offered in.",
        "Ask only what BEAM needs. A question about health or other sensitive matters is marked 'sensitive': true with its 'sensitiveKind'; such a form can only go live once its privacy assessment is approved.",
        "Permission to send news is a field of type 'consent' that is not required, never a plain yes or no.",
        "'mapsTo' puts an answer on the customer's record (name, phone, language); use it for those questions only.",
        "Tags and links in endings and outcomes must exist in BEAM; never invent an id.",
      ],
      definitionSchema: z.toJSONSchema(FormDefinition, { reused: "ref", io: "input" }),
      scoringSchema: z.toJSONSchema(FormScoring, { reused: "ref", io: "input" }),
    }),
  }),

  defineTool({
    name: "create_form_draft",
    title: "Create a form as a draft",
    description:
      "Creates a new form as a draft, from a ready-made start ('template': blank, lead with email and first name, or assessment with a score) or from a whole 'definition'. Nobody can open it until a staff member puts it live. " +
      "Returns the id, the contentHash for update_form_draft, the link to BEAM's editor and what is still open.",
    input: z.strictObject({
      name: LocalizedTextSchema.describe("The name per language."),
      slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
        .max(64)
        .describe("The last part of the form's address: small letters, digits and -."),
      kind: z.enum(FORM_KINDS),
      locales,
      template: z.enum(["blank", "lead", "assessment"]).optional().describe("The start when no definition is given. Default blank."),
      definition: definition.optional(),
      scoring: scoring.optional(),
    }),
    permissions: ["forms.write"],
    access: "write",
    run: async (ctx, input) => saved(await createFormDraft(ctx, input)),
  }),

  defineTool({
    name: "update_form_draft",
    title: "Change a form as a draft",
    description:
      "Replaces the definition, the scoring or the languages of a form's draft. On a form that is live the draft starts from that version, and people keep filling in the live one until a staff member puts the draft live. " +
      "Read the form with get_form first, change that, and send the whole definition back with its 'contentHash': a form somebody else changed meanwhile is refused instead of overwritten.",
    input: z.strictObject({
      formId: z.uuid().describe("A form id from list_forms."),
      contentHash: z.string().min(1).max(200).describe("From the get_form, create_form_draft or update_form_draft result this change builds on."),
      definition: definition.optional(),
      scoring: scoring.optional(),
      locales: locales.optional(),
    }),
    permissions: ["forms.write"],
    access: "write",
    run: async (ctx, { contentHash, ...input }) => saved(await updateFormDraft(ctx, { ...input, basedOn: contentHash })),
  }),
];
