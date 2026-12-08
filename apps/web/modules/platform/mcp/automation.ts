/**
 * Automation tools of the Claude connector: which automated journeys exist, what triggers them,
 * their steps and the templates their email steps send, and a new journey or a change as a draft.
 * Nothing here publishes, activates, pauses or ends one, and the version that runs is never
 * written. A step that calls another company's address is for staff only.
 */
import { z } from "zod";
import { AUTOMATION_PURPOSES, AutomationDefinition, MAX_STEPS, SLUG_RE } from "@beam/core/automation";
import { NotFoundError } from "@/lib/ctx";
import { createAutomationDraft, getAutomationOverview, getAutomationVocabulary, listAutomationSummaries, updateAutomationDraft, type AutomationDraftReport } from "@/modules/automation/api";
import { getTemplateRefs } from "@/modules/email/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, CONTENT_BUDGET, fit, NONE, page, paged, SMALL_AUDIENCE, withoutPersonIds } from "./shared";

const STATUSES = ["draft", "active", "paused", "archived"] as const;

/**
 * An automation's audience is defined by its trigger, a rule: under `SMALL_AUDIENCE` enrolments
 * ever made its counts would describe single people, so none are given.
 * ponytail: counts enrolments, not people; a person who re-entered counts twice.
 */
const SMALL_NOTE = `Fewer than ${SMALL_AUDIENCE} people ever entered this automation (possibly none): BEAM gives no counts for it here, so that an answer never describes one person; a staff member sees them in BEAM.`;

/** A webhook step keeps its host: the path and query of the URL may hold a secret. */
function withoutWebhookSecrets(definition: unknown): unknown {
  const d = definition as { steps?: Record<string, unknown>[] } | null;
  if (!d?.steps) return definition;
  const host = (url: unknown) => {
    try {
      return new URL(String(url)).host;
    } catch {
      return "(hidden)";
    }
  };
  return { ...d, steps: d.steps.map((s) => (s.type === "webhook" ? { ...s, url: host(s.url) } : s)) };
}

const MAX_ISSUES = 40;
const definitionInput = z.record(z.string(), z.unknown()).describe("The whole journey: trigger, audience, exit rules and steps, in the format describe_automation_steps explains.");
const meta = {
  name: z.string().trim().min(1).max(160).describe("The name staff see."),
  description: z.string().trim().max(2000).optional().describe("What the journey is for, for staff."),
  groupKey: z.string().trim().min(1).max(60).describe("A group key from describe_automation_steps."),
  isMarketing: z.boolean().describe("True for anything that promotes; then only people who agreed to 'purpose' get its emails."),
  purpose: z.enum(AUTOMATION_PURPOSES).optional().describe("Required when isMarketing is true."),
};

const saved = (r: AutomationDraftReport) => ({
  id: r.id,
  state: "draft",
  openPoints: r.issues.slice(0, MAX_ISSUES),
  ...(r.issues.length > MAX_ISSUES ? { openPointsCut: `${r.issues.length - MAX_ISSUES} more are not listed.` } : {}),
  readyForReview: !r.issues.some((i) => i.severity === "error"),
  link: beamLink.automation(r.id),
  next: "Give the staff member the link. They check the steps and switch the journey on in BEAM; nobody enters it and no email leaves because of this draft.",
});

export const automationTools: readonly McpTool[] = [
  defineTool({
    name: "list_automations",
    title: "List automations",
    description:
      "The automated journeys of BEAM (welcome series, reminders, win-back, ...): id, name, status (draft, active, paused, archived), whether it is marketing and for which purpose, its group, its kind of trigger and how many people are in it now " +
      `(not given while fewer than ${SMALL_AUDIENCE} people ever entered it). ` +
      "Filter by status or search by name. Use get_automation for the trigger, steps and templates of one.",
    input: z.strictObject({
      status: z.enum(STATUSES).optional(),
      q: z.string().trim().max(100).optional().describe("Part of the name or slug."),
      page,
    }),
    permissions: ["automations.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const list = paged(await listAutomationSummaries(ctx.tx, { status: input.status, q: input.q }), input.page);
      return {
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        automations: list.items.map(({ enrolments, activeEnrolments, ...a }) => ({ ...a, ...(enrolments < SMALL_AUDIENCE ? { activeEnrolments: null, smallAudience: true } : { activeEnrolments }) })),
      };
    },
  }),

  defineTool({
    name: "get_automation",
    title: "Get an automation",
    description:
      "One automation: status, trigger, audience, exit rules and steps (the version that runs, else the draft; 'version' asks for one of them), the email steps with the template each one sends (id, name, status; read or change its content with get_template and update_newsletter_draft), and counts of enrolments and of mails sent in the last 7 days. " +
      `Use it to answer what a journey does or to prepare the emails it needs. Counts only, never who is enrolled, and none while fewer than ${SMALL_AUDIENCE} people ever entered it. Before update_automation_draft read the version 'draft': a change replaces all of it.`,
    input: z.strictObject({
      automationId: z.uuid().describe("An automation id from list_automations."),
      version: z.enum(["live", "draft"]).optional().describe("live = the version that runs (default), draft = the working copy when it differs."),
    }),
    permissions: ["automations.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const automation = await getAutomationOverview(ctx.tx, input.automationId, input.version === "draft" ? "draft" : "published");
      if (!automation) throw new NotFoundError();
      const templates = new Map((await getTemplateRefs(ctx.tx, automation.emailSteps.map((s) => s.template))).map((t) => [t.slug, t]));
      const s = automation.stats;
      const definition = withoutPersonIds(withoutWebhookSecrets(automation.definition)) as { steps?: unknown[] } | null;
      // Forty steps of long Slack texts would not fit one result: the first steps that do.
      const steps = definition?.steps ?? [];
      const shown = fit(steps, CONTENT_BUDGET);
      return {
        ...automation,
        stats: s.activeCount + s.completedCount + s.exitedCount < SMALL_AUDIENCE ? { smallAudience: true, lastRunAt: s.lastRunAt, note: SMALL_NOTE } : s,
        definition: shown.length < steps.length ? { ...definition, steps: shown } : definition,
        ...(shown.length < steps.length ? { stepsCut: `Only the first ${shown.length} of ${steps.length} steps fit one result; the automation in BEAM shows all of them.` } : {}),
        emailSteps: automation.emailSteps.map((s) => {
          const t = templates.get(s.template);
          return { ...s, templateInBeam: t ? { id: t.id, name: t.name, kind: t.kind, status: t.status, isSystem: t.isSystem } : null };
        }),
        link: beamLink.automation(automation.id),
        note: "Templates that are system mails built in code cannot be changed through this connector. Switching an automation on or off is done by a staff member in BEAM.",
      };
    },
  }),

  defineTool({
    name: "describe_automation_steps",
    title: "Describe the automation format",
    description:
      "The format of an automated journey: the JSON Schema of trigger, audience, exit rules, conditions and steps, and what they may name: the groups, the events with their data fields, the tags and the staff roles of this BEAM. Read it before create_automation_draft or update_automation_draft.",
    input: NONE,
    permissions: ["automations.write"],
    access: "read",
    run: async (ctx) => ({
      maxSteps: MAX_STEPS,
      rules: [
        "Steps run from top to bottom. 'at' says when: minutes after the person entered ('enrolment'), around the moment the journey is about ('anchor') or after the step before ('previous').",
        "An 'email' step names a template by its slug. Make the email first with create_newsletter_draft, or take a slug from list_templates; the journey can only go live once its templates have.",
        "A 'condition' step jumps forward to a later step's key, or to 'end'.",
        "'exit_on' names the events that end the journey for a person, for example a booking in a win-back journey. Always think of one.",
        "Use 'manual' as the trigger when staff choose who enters.",
        "A 'webhook' step, and a rule about one person, can only be set by a staff member in BEAM. An automation that has one cannot be changed here.",
      ],
      ...(await getAutomationVocabulary(ctx.tx)),
      definitionSchema: z.toJSONSchema(AutomationDefinition, { reused: "ref", io: "input" }),
    }),
  }),

  defineTool({
    name: "create_automation_draft",
    title: "Create an automation as a draft",
    description:
      "Creates an automated journey (welcome series, reminder, win-back, ...) as a draft: name, group, purpose, trigger and steps. It is switched off: nobody enters it and nothing is mailed until a staff member reviews it and switches it on in BEAM. " +
      "Returns the id, the link and what is still open, for example a template that does not exist.",
    input: z.strictObject({
      ...meta,
      slug: z.string().trim().min(2).max(80).regex(SLUG_RE).describe("A short fixed name: small letters, digits and -."),
      definition: definitionInput,
    }),
    permissions: ["automations.write"],
    access: "write",
    run: async (ctx, input) => saved(await createAutomationDraft(ctx, input)),
  }),

  defineTool({
    name: "update_automation_draft",
    title: "Change an automation as a draft",
    description:
      "Replaces the working copy of an automation. On one that is switched on, people keep going through the version that runs until a staff member publishes the change in BEAM. " +
      "Read it first with get_automation (version 'draft') and send the whole definition back. The name, group and purpose can only be changed while it was never published: after that they would change at once.",
    input: z.strictObject({
      automationId: z.uuid().describe("An automation id from list_automations."),
      definition: definitionInput.optional(),
      name: meta.name.optional(),
      description: meta.description,
      groupKey: meta.groupKey.optional(),
      isMarketing: meta.isMarketing.optional(),
      purpose: meta.purpose,
    }),
    permissions: ["automations.write"],
    access: "write",
    run: async (ctx, input) => saved(await updateAutomationDraft(ctx, input)),
  }),
];
