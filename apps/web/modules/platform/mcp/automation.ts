/**
 * Automation tools of the Claude connector, read only: which automated journeys exist, what
 * triggers them, their steps and the templates their email steps send, so the emails an
 * automation needs can be prepared. Nothing here creates, changes, activates or pauses one.
 */
import { z } from "zod";
import { NotFoundError } from "@/lib/ctx";
import { getAutomationOverview, listAutomationSummaries } from "@/modules/automation/api";
import { getTemplateRefs } from "@/modules/email/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, page, paged, withoutPersonIds } from "./shared";

const STATUSES = ["draft", "active", "paused", "archived"] as const;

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

export const automationTools: readonly McpTool[] = [
  defineTool({
    name: "list_automations",
    title: "List automations",
    description:
      "The automated journeys of BEAM (welcome series, reminders, win-back, ...): id, name, status (draft, active, paused, archived), whether it is marketing and for which purpose, its group, its kind of trigger and how many people are in it now. " +
      "Filter by status or search by name. Use get_automation for the trigger, steps and templates of one. Read only: automations are built and switched on by a staff member in BEAM.",
    input: z.strictObject({
      status: z.enum(STATUSES).optional(),
      q: z.string().trim().max(100).optional().describe("Part of the name or slug."),
      page,
    }),
    permissions: ["automations.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const list = paged(await listAutomationSummaries(ctx.tx, { status: input.status, q: input.q }), input.page);
      return { total: list.total, page: list.page, pageSize: list.pageSize, automations: list.items };
    },
  }),

  defineTool({
    name: "get_automation",
    title: "Get an automation",
    description:
      "One automation: status, trigger, audience, exit rules and steps (the published definition that runs, else the draft), the email steps with the template each one sends (id, name, status; read or change its content with get_template and update_newsletter_draft), and counts of enrolments and of mails sent in the last 7 days. " +
      "Use it to answer what a journey does or to prepare the emails it needs. Counts only, never who is enrolled. Read only: it cannot change, activate or pause an automation.",
    input: z.strictObject({ automationId: z.uuid().describe("An automation id from list_automations.") }),
    permissions: ["automations.write", "reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const automation = await getAutomationOverview(ctx.tx, input.automationId);
      if (!automation) throw new NotFoundError();
      const templates = new Map((await getTemplateRefs(ctx.tx, automation.emailSteps.map((s) => s.template))).map((t) => [t.slug, t]));
      return {
        ...automation,
        definition: withoutPersonIds(withoutWebhookSecrets(automation.definition)),
        emailSteps: automation.emailSteps.map((s) => {
          const t = templates.get(s.template);
          return { ...s, templateInBeam: t ? { id: t.id, name: t.name, kind: t.kind, status: t.status, isSystem: t.isSystem } : null };
        }),
        link: beamLink.automation(automation.id),
        note: "Templates that are system mails built in code cannot be changed through this connector. Changing or switching on an automation is done by a staff member in BEAM.",
      };
    },
  }),
];
