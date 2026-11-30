/**
 * Campaign tools of the Claude connector: a draft campaign (a template aimed at a segment) and
 * the check a person reads before sending. A campaign never leaves `draft` here: scheduling and
 * sending are `campaigns.send` actions a staff member takes in BEAM.
 */
import { z } from "zod";
import { MARKETING_PURPOSES } from "@beam/core/email";
import { NotFoundError, ValidationError, type Ctx } from "@/lib/ctx";
import { createCampaignDraft, getCampaignCheck, getCampaignOverview, updateCampaignDraft, type CampaignCheck } from "@/modules/email/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, reachability, SMALL_AUDIENCE, SMALL_AUDIENCE_NOTE } from "./shared";

const campaignId = z.uuid().describe("A campaign id from list_campaigns or create_campaign_draft.");
const name = z.string().trim().min(1).max(160);
const excludeSegmentIds = z.array(z.uuid()).max(20).describe("Segments whose members do not get the campaign (ids from list_segments).");

const handOver = (id: string) => `Sending or scheduling is done by a staff member in BEAM: ${beamLink.campaign(id, "review")}`;

/** The draft as the staff member finds it, with what to do next. */
async function draftResult(ctx: Ctx, id: string) {
  const campaign = await getCampaignOverview(ctx.tx, id);
  if (!campaign) throw new NotFoundError();
  return {
    id: campaign.id,
    name: campaign.name,
    status: campaign.status,
    purpose: campaign.purpose,
    template: { ...campaign.template, editorLink: beamLink.template(campaign.template.id) },
    segment: campaign.segment,
    excludedSegments: campaign.excludedSegments,
    link: beamLink.campaign(campaign.id),
    next: `check_campaign lists what is still missing. ${handOver(campaign.id)}`,
  };
}

type Finding = { code: string; message: string; fix: string };

/** The Review step in words: what keeps the campaign from being sent, what a person should look at, and what to do about each in BEAM. */
function findings(c: CampaignCheck, breakdown: boolean, blurred: boolean): { blockers: Finding[]; warnings: Finding[] } {
  const blockers: Finding[] = [];
  const warnings: Finding[] = [];
  const failed = (key: CampaignCheck["checks"][number]["key"]) => c.checks.find((x) => x.key === key && !x.ok);
  const editor = beamLink.template(c.template.id);
  const audienceStep = beamLink.campaign(c.id, "audience");

  if (!c.segment) blockers.push({ code: "no_segment", message: "No audience is chosen.", fix: `Choose a segment with update_campaign_draft, or on the Audience step: ${audienceStep}` });
  else if (c.segment.isArchived) blockers.push({ code: "segment_archived", message: `The segment '${c.segment.name}' is archived.`, fix: `Choose another segment with update_campaign_draft, or on the Audience step: ${audienceStep}` });

  if (failed("content")) blockers.push({ code: "no_content", message: "The template has no content.", fix: `Write it with update_newsletter_draft, or in the editor: ${editor}` });
  for (const l of c.locales) {
    if (!l.missing.length) continue;
    const readers = breakdown && l.recipients > 0;
    // Scheduling publishes the draft, and publishing needs every language; a published version only has to cover its readers.
    if (readers || c.template.hasDraft) {
      blockers.push({
        code: "missing_translation",
        message: `${l.locale} is incomplete (${l.missing.slice(0, 12).join(", ")}).${readers ? ` ${l.recipients} recipients read it.` : c.template.hasDraft ? " Scheduling publishes the draft, and publishing needs all three languages." : ""}`,
        fix: `Complete ${l.locale} with update_newsletter_draft, or in the editor: ${editor}`,
      });
    }
  }
  if (failed("locales") && !blockers.some((b) => b.code === "missing_translation")) {
    blockers.push({ code: "missing_translation", message: "A language this audience reads is incomplete.", fix: `Complete every language with update_newsletter_draft, or in the editor: ${editor}` });
  }
  if (c.publishProblem?.code === "unknown_token") {
    blockers.push({
      code: "unknown_token",
      message: `The draft uses tokens BEAM does not know: ${Object.keys(c.publishProblem.fields).map((k) => k.replace(/^token:/, "")).join(", ")}.`,
      fix: `Use the tokens describe_email_blocks lists; correct them with update_newsletter_draft or in the editor: ${editor}`,
    });
  }
  if (failed("footer") || c.publishProblem?.code === "footer_incomplete") {
    blockers.push({ code: "footer_incomplete", message: "The legal footer cannot be built: company details are missing in BEAM's settings.", fix: "An owner completes the company details in BEAM's settings." });
  }
  if (failed("test_send")) {
    blockers.push({
      code: "test_not_sent",
      message: "No test mail was sent since the content last changed.",
      fix: `send_test_to_me with this campaignId, or 'Send test' on the Review step: ${beamLink.campaign(c.id, "review")}`,
    });
  }

  const e = c.estimate;
  if (e && blurred) warnings.push({ code: "small_audience", message: SMALL_AUDIENCE_NOTE, fix: `A staff member checks the audience on the Audience step: ${audienceStep}` });
  else if (e && e.reachable === 0) {
    blockers.push({
      code: "no_reachable_recipients",
      message: `None of the ${e.total} people in the audience can be emailed for '${c.purpose}' mail.`,
      fix: "Choose another segment. People are only emailed when they agreed to this purpose and are not suppressed; estimate_audience shows the reasons.",
    });
  } else if (e && e.reachable < e.total) {
    const reasons = breakdown ? `: ${Object.entries(e.blockedByReason).map(([reason, n]) => `${n} ${reason}`).join(", ")}` : "";
    warnings.push({
      code: "consent_purpose",
      message: `${e.total - e.reachable} of ${e.total} people in the audience will not get it${reasons}. Only people who agreed to '${c.purpose}' mail are emailed.`,
      fix: "Nothing to fix: BEAM leaves them out. Check that the purpose fits the content; the purpose decides whose consent counts.",
    });
  }
  if (c.template.hasDraft) {
    warnings.push({
      code: "unpublished_template",
      message: c.template.isPublished ? "The template has changes that are not published." : "The template is a draft that was never published.",
      fix: `Scheduling the campaign in BEAM publishes it. A staff member reads it first: ${editor}`,
    });
  }
  if (c.lastError) warnings.push({ code: "last_attempt_failed", message: `The last attempt to schedule failed: ${c.lastError}`, fix: `A staff member schedules again on the campaign page: ${beamLink.campaign(c.id)}` });
  return { blockers, warnings };
}

export const campaignTools: readonly McpTool[] = [
  defineTool({
    name: "create_campaign_draft",
    title: "Create a campaign draft",
    description:
      "Sets up a campaign as a draft: a name, a purpose, the newsletter template to send and the segment that gets it, minus excluded segments. The template must be a marketing template of the same purpose (create_newsletter_draft makes one); without 'templateId' an empty template is created for the campaign. " +
      "Returns the campaign with its template, audience and the link to open it in BEAM. The campaign stays a draft: this tool cannot schedule or send it, and no tool can.",
    input: z.strictObject({
      name: name.describe("The name staff see in BEAM, for example 'March newsletter'."),
      purpose: z.enum(MARKETING_PURPOSES).describe("The kind of mail: only people who consented to this purpose are emailed."),
      templateId: z.uuid().optional().describe("A marketing template of this purpose (from create_newsletter_draft or list_templates)."),
      segmentId: z.uuid().optional().describe("The audience (id from list_segments or create_segment). Can be set later with update_campaign_draft."),
      excludeSegmentIds: excludeSegmentIds.optional(),
    }),
    permissions: ["email.write"],
    access: "write",
    run: async (ctx, input) => draftResult(ctx, (await createCampaignDraft(ctx, input)).campaignId),
  }),

  defineTool({
    name: "update_campaign_draft",
    title: "Change a campaign draft",
    description:
      "Changes a campaign that is still a draft: its name, template, purpose, segment or excluded segments; what is left out stays as it is. A new template must have the campaign's purpose, so change both together to change the purpose. " +
      "Refused for a campaign that is scheduled, sending, sent, stopped or cancelled: a staff member manages those in BEAM. It cannot schedule or send. Returns the campaign as it is now.",
    input: z.strictObject({
      campaignId,
      name: name.optional(),
      purpose: z.enum(MARKETING_PURPOSES).optional(),
      templateId: z.uuid().optional().describe("A marketing template with the campaign's purpose."),
      segmentId: z.uuid().nullable().optional().describe("The audience; null removes it."),
      excludeSegmentIds: excludeSegmentIds.optional().describe("Replaces the excluded segments; an empty list removes them."),
    }),
    permissions: ["email.write"],
    access: "write",
    run: async (ctx, input) => {
      const { campaignId: id, ...changes } = input;
      if (!Object.values(changes).some((v) => v !== undefined)) throw new ValidationError("nothing to change: give name, purpose, templateId, segmentId or excludeSegmentIds", { name: "at least one field to change" });
      await updateCampaignDraft(ctx, input);
      return draftResult(ctx, id);
    },
  }),

  defineTool({
    name: "check_campaign",
    title: "Check a campaign before hand-over",
    description:
      "What a staff member sees on a draft campaign's Review step, before sending: the audience estimate (how many can be emailed for the campaign's purpose, by language and by reason not), whether the template is complete in each language, and every blocker and warning with what to do about it " +
      "(no segment, missing translation, unknown tokens, no test mail yet, nobody reachable, people without consent for the purpose, an unpublished template). Call it after setting up a campaign and again after fixing something. " +
      "Counts only, never recipients. It changes nothing; sending or scheduling is always done by a staff member in BEAM, and the result ends with the link.",
    input: z.strictObject({ campaignId }),
    permissions: ["email.write"],
    access: "read",
    run: async (ctx, input) => {
      const c = await getCampaignCheck(ctx.tx, input.campaignId);
      if (!c) throw new NotFoundError();
      const about = { campaign: { id: c.id, name: c.name, status: c.status, purpose: c.purpose, link: beamLink.campaign(c.id) } };
      if (c.status !== "draft") return { ...about, note: `This campaign is ${c.status}: there is nothing left to prepare. get_campaign shows its progress and report.`, next: `A staff member manages it in BEAM: ${beamLink.campaign(c.id)}` };
      // What a rule or an exclusion shapes is blurred when small; a static list of staff keeps its totals, like get_segment.
      const blur = c.segment?.kind === "dynamic" || c.excludedSegments.length > 0;
      const breakdown = !!c.estimate && c.estimate.total >= SMALL_AUDIENCE;
      const { purpose: _purpose, ...estimate } = c.estimate ? reachability(c.purpose, c.estimate, { blur }) : { purpose: c.purpose };
      const { blockers, warnings } = findings(c, breakdown, blur && !breakdown);
      return {
        ...about,
        template: { id: c.template.id, name: c.template.name, status: c.template.status, hasUnpublishedDraft: c.template.hasDraft, editorLink: beamLink.template(c.template.id) },
        audience: { segment: c.segment && { id: c.segment.id, name: c.segment.name, kind: c.segment.kind }, excludedSegments: c.excludedSegments, ...estimate },
        languages: c.locales.map((l) => ({ locale: l.locale, complete: l.missing.length === 0, missing: l.missing.slice(0, 40), ...(breakdown ? { recipients: l.recipients } : {}) })),
        blockers,
        warnings,
        readyForStaff: blockers.length === 0,
        next: handOver(c.id),
      };
    },
  }),
];
