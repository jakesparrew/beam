/**
 * automation's cross-module door (automation spec 4.7, 02-data-model section 6.9). automation-P2
 * implements every function; automation-P6 gives `PersonAutomationsPanel` its full panel (staff
 * controls, preview drawer, timeline with outcome filters), replacing automation-P4's interim one.
 */
import type { DbOrTx, Tx } from "@beam/db";
import {
  automationEnrolments,
  automationRuns,
  automations,
  automationVersions,
  vPersonAutomationTimeline,
} from "@beam/db/schema";
import type { AutomationPurpose, AutomationTimelineItem, Definition, EnrolResult, PersonEnrolmentSummary } from "@beam/core/automation";
import { and, desc, enqueueJob, eq, gt, inArray, lt, sql, type Actor, type Ctx } from "@/lib/ctx";
import type { AutomationStats, AutomationStatus } from "./queries";
import { evaluatorLagSeconds } from "./engine/cursor";
import { enrol, IN_USE_STATUSES, loadAutomations } from "./engine/enrol";
import { exitPersonEnrolments as exitAll } from "./engine/exits";

export type { AutomationRunOutcome, AutomationTimelineItem, EnrolResult, PersonEnrolmentSummary } from "@beam/core/automation";
export { endEnrolment } from "./engine/exits";

const SYSTEM: Actor = { kind: "system", jobId: "" };

/** Called only by crm.addSuppression in the transaction that inserts the suppression (D8): enqueues `automation.exit_for_suppression`. */
export async function requestSuppressionExit(tx: Tx, input: { suppressionId: string }): Promise<{ jobId: string | null }> {
  const { id } = await enqueueJob(tx, {
    kind: "automation.exit_for_suppression",
    payload: { suppressionId: input.suppressionId },
    key: `supp:${input.suppressionId}`,
    lane: "fast",
  });
  return { jobId: id };
}

/** Called by crm merge (loser, 'merged') and by this module's privacy erase ('erased'). */
export function exitPersonEnrolments(
  tx: Tx,
  input: { personId: string; reason: "erased" | "merged" | "manual" | "restricted" | "objected"; onlyMarketing?: boolean; actor: Actor },
): Promise<{ exited: number }> {
  return exitAll(tx, input);
}

/** Ops' restriction and objection transaction (ops rules 65, 66): ends marketing journeys only. */
export function exitAllForPerson(tx: Tx, ctx: Ctx, personId: string, reason: "restricted" | "objected"): Promise<{ exited: number }> {
  return exitAll(tx, { personId, reason, onlyMarketing: true, actor: ctx.actor });
}

/** Enrol from another module (forms R2 outcomes, site, crm R3): source `api`, every entry rule applies. */
export async function enrolPersonBySlug(
  tx: Tx,
  input: { slug: string; personId: string; anchorAt?: Date; subjectKey?: string; context?: Record<string, string | number | boolean | null> },
): Promise<EnrolResult> {
  const [automation] = await loadAutomations(tx, { slugs: [input.slug] });
  if (!automation) return { status: "skipped", outcome: "inactive" };
  return enrol(tx, {
    automation,
    personId: input.personId,
    source: "api",
    actor: SYSTEM,
    now: new Date(),
    anchorAt: input.anchorAt ?? null,
    ...(input.subjectKey !== undefined ? { subjectKey: input.subjectKey } : {}),
    ...(input.context ? { vars: input.context } : {}),
  });
}

/** The current-version and draft definitions of every draft, active or paused automation. */
async function inUseDefinitions(db: DbOrTx): Promise<unknown[]> {
  const rows = await db
    .select({ draft: automations.draftDefinition, current: automationVersions.definition })
    .from(automations)
    .leftJoin(automationVersions, eq(automationVersions.id, automations.currentVersionId))
    .where(inArray(automations.status, [...IN_USE_STATUSES]));
  return rows.flatMap((r) => [r.current, r.draft].filter((d) => d !== null && d !== undefined));
}

/** Walks a definition (parsed or a draft with issues) and calls `visit` for every object. */
function walk(value: unknown, visit: (obj: Record<string, unknown>) => boolean): boolean {
  if (Array.isArray(value)) return value.some((v) => walk(v, visit));
  if (value === null || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return visit(obj) || Object.values(obj).some((v) => walk(v, visit));
}

/** Called by email before archiving a template (email rule 15). */
export async function isTemplateInUse(tx: DbOrTx, templateSlug: string): Promise<boolean> {
  return (await inUseDefinitions(tx)).some((def) => walk(def, (o) => o.type === "email" && o.template === templateSlug));
}

/** Called by crm's archiveSegment guard: trigger, audience, exclusions or an `in_segment` condition. */
export async function isSegmentInUse(db: DbOrTx, segmentId: string): Promise<boolean> {
  return (await inUseDefinitions(db)).some((def) =>
    walk(
      def,
      (o) =>
        o.segment_enter === segmentId ||
        o.segment_id === segmentId ||
        o.in_segment === segmentId ||
        (Array.isArray(o.exclude_segment_ids) && o.exclude_segment_ids.includes(segmentId)),
    ),
  );
}

export async function listPersonEnrolments(db: DbOrTx, personId: string): Promise<PersonEnrolmentSummary[]> {
  return db
    .select({
      enrolmentId: automationEnrolments.id,
      automationSlug: automations.slug,
      automationName: automations.name,
      status: automationEnrolments.status,
      enteredAt: automationEnrolments.enteredAt,
      endedAt: automationEnrolments.endedAt,
      endReason: automationEnrolments.endReason,
      nextStepKey: automationEnrolments.nextStepKey,
      nextStepAt: automationEnrolments.nextStepAt,
    })
    .from(automationEnrolments)
    .innerJoin(automations, eq(automations.id, automationEnrolments.automationId))
    .where(eq(automationEnrolments.personId, personId))
    .orderBy(desc(automationEnrolments.enteredAt), desc(automationEnrolments.id));
}

/** Merged into the crm person timeline, newest first (default 100, at most 500). */
export async function getTimelineItems(db: DbOrTx, personId: string, opts: { before?: Date; limit?: number } = {}): Promise<AutomationTimelineItem[]> {
  const v = vPersonAutomationTimeline;
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  return db
    .select({
      id: v.id,
      occurredAt: v.occurredAt,
      automationSlug: v.automationSlug,
      automationName: v.automationName,
      stepKey: v.stepKey,
      outcome: v.outcome,
      reason: v.reason,
      endReason: v.endReason,
      emailMessageId: v.emailMessageId,
      emailStatus: v.emailStatus,
      taskId: v.taskId,
    })
    .from(v)
    .where(and(eq(v.personId, personId), opts.before ? lt(v.occurredAt, opts.before) : undefined))
    .orderBy(desc(v.occurredAt), desc(v.id))
    .limit(limit);
}

export async function hasActiveEnrolment(db: DbOrTx, personId: string, slug: string): Promise<boolean> {
  const [row] = await db
    .select({ id: automationEnrolments.id })
    .from(automationEnrolments)
    .innerJoin(automations, eq(automations.id, automationEnrolments.automationId))
    .where(and(eq(automationEnrolments.personId, personId), eq(automations.slug, slug), eq(automationEnrolments.status, "active")))
    .limit(1);
  return !!row;
}

/** Stuck: an active enrolment of an active automation more than 30 minutes past `next_step_at` (A-45). */
export const STUCK_AFTER_MS = 30 * 60_000;

/** Read by ops.daily_digest and the System page (A-45). */
export async function countAutomationIssues(
  db: DbOrTx,
  since: Date,
): Promise<{ failed: number; skippedTranslation: number; stuck: number; evaluatorLagSeconds: number }> {
  const now = new Date();
  const [runs] = await db
    .select({
      failed: sql<number>`count(*) filter (where ${automationRuns.outcome} = 'failed')`.mapWith(Number),
      skippedTranslation: sql<number>`count(*) filter (where ${automationRuns.outcome} = 'skipped_translation')`.mapWith(Number),
    })
    .from(automationRuns)
    .where(and(gt(automationRuns.occurredAt, since), inArray(automationRuns.outcome, ["failed", "skipped_translation"])));
  const [stuck] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(automationEnrolments)
    .innerJoin(automations, eq(automations.id, automationEnrolments.automationId))
    .where(
      and(
        eq(automationEnrolments.status, "active"),
        eq(automations.status, "active"),
        lt(automationEnrolments.nextStepAt, new Date(now.getTime() - STUCK_AFTER_MS)),
      ),
    );
  const lag = await evaluatorLagSeconds(db, now);
  return {
    failed: runs?.failed ?? 0,
    skippedTranslation: runs?.skippedTranslation ?? 0,
    stuck: Number(stuck?.n ?? 0),
    evaluatorLagSeconds: lag,
  };
}

/*
 * Reads for platform's Claude connector: what an automation is and does, with counts of its
 * enrolments, never who is in it. `./queries` is loaded on use: it imports email's api, which
 * imports this one.
 */

export type AutomationSummary = {
  id: string;
  slug: string;
  name: string;
  status: AutomationStatus;
  isMarketing: boolean;
  purpose: AutomationPurpose | null;
  group: string;
  category: string;
  currentVersion: number | null;
  activeEnrolments: number;
  /** Enrolments ever made: active, completed and exited. */
  enrolments: number;
};

/** Every automation (archived ones included), in the list screen's order. */
export async function listAutomationSummaries(db: DbOrTx, input: { status?: AutomationStatus | undefined; q?: string | undefined } = {}): Promise<AutomationSummary[]> {
  const { listAutomations } = await import("./queries");
  const rows = await listAutomations(db, { ...(input.status ? { status: input.status } : {}), ...(input.q ? { q: input.q } : {}) });
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    status: r.status,
    isMarketing: r.isMarketing,
    purpose: r.purpose,
    group: r.groupName,
    category: r.category,
    currentVersion: r.currentVersion,
    activeEnrolments: r.activeCount,
    enrolments: r.activeCount + r.completedCount + r.exitedCount,
  }));
}

export type AutomationOverview = Omit<AutomationSummary, "group" | "category" | "currentVersion" | "activeEnrolments" | "enrolments"> & {
  description: string | null;
  priority: number;
  group: { key: string; name: string; isExclusive: boolean };
  /** The published version that runs; null for an automation that was never published. */
  version: { number: number; publishedAt: Date; changeNote: string | null } | null;
  /** True when the editor holds changes that are not published. */
  hasUnpublishedDraft: boolean;
  /** `definition` is the published one, else the draft when it parses. */
  definitionSource: "published" | "draft" | null;
  definition: Definition | null;
  /** The email steps of `definition` with the template slug each sends. */
  emailSteps: { stepKey: string; template: string; sendAs: "marketing" | null }[];
  stats: AutomationStats;
};

export async function getAutomationOverview(db: DbOrTx, automationId: string): Promise<AutomationOverview | null> {
  const { getAutomation } = await import("./queries");
  const d = await getAutomation(db, { id: automationId });
  if (!d) return null;
  const a = d.automation;
  const published = d.currentVersion?.definition ?? null;
  const definition = published ?? d.draftDefinition;
  return {
    id: a.id,
    slug: a.slug,
    name: a.name,
    description: a.description,
    status: a.status,
    isMarketing: a.isMarketing,
    purpose: a.purpose,
    priority: a.priority,
    group: { key: d.group.key, name: d.group.name, isExclusive: d.group.isExclusive },
    version: d.currentVersion ? { number: d.currentVersion.version, publishedAt: d.currentVersion.publishedAt, changeNote: d.currentVersion.changeNote } : null,
    hasUnpublishedDraft: d.draftDiffers,
    definitionSource: published ? "published" : definition ? "draft" : null,
    definition,
    emailSteps: (definition?.steps ?? []).flatMap((s) => (s.type === "email" ? [{ stepKey: s.key, template: s.template, sendAs: s.send_as ?? null }] : [])),
    stats: d.stats,
  };
}

/*
 * The person page's "Automations" panel (spec 4.7 and 5, A-36 to A-41) is
 * `PersonAutomationsPanel` of `./ui/person-automations-panel`, imported by that page directly.
 * It is not re-exported here, not even through a dynamic import: Next.js collects every client
 * component reachable from a page's server modules (dynamic imports included) into that page's
 * browser bundle, and this api is reached from public pages (email, crm, ops), so the panel's
 * client dialogs ended up in the public site's first-load JavaScript (site rule 51).
 */
