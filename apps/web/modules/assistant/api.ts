/**
 * assistant's door for other modules. `getPersonAssistantPanel` feeds the "Assistant" panel on
 * the staff person page: the person's conversations with the analyst's summary, interests, the
 * quotes behind them and the score. `getPersonInsightPanel` feeds the top of that page: the counted
 * figures behind the charts, the signals and the saved deep analysis.
 */
import { assistantConversations } from "@beam/db/schema";
import { desc, inArray, type DbOrTx } from "@/lib/ctx";
import { resolvePersonIds } from "@/modules/crm/api";
import type { ActivityData } from "./server/activity";
import { latestAdvice, type ProfileAdvice } from "./server/advise";
import { loadBehaviour, type BehaviourFacts } from "./server/behaviour";
import { deepState, getReports, type DeepReport, type DeepState } from "./server/deep-analysis";
import { loadInsights, type ProfileInsights } from "./server/insights";

export type { ActivityData, DeepReport, DeepState, ProfileInsights };

export type InsightPanel = {
  insights: ProfileInsights;
  signals: BehaviourFacts["signals"];
  /** The deep analysis to show; before the first one, the short advice the agent writes after a visit or chat. */
  advice: { actionId: string; at: Date; advice: ProfileAdvice & { report?: DeepReport } } | null;
  history: { actionId: string; at: Date }[];
  state: DeepState;
  startedAt: Date | null;
};

/** The insights of the staff person page; the report parts only for who may read the assistant. */
export async function getPersonInsightPanel(db: DbOrTx, personId: string, opts: { withReport: boolean; reportId?: string }): Promise<InsightPanel> {
  const [insights, facts, reports, run] = await Promise.all([
    loadInsights(db, personId),
    loadBehaviour(db, personId),
    opts.withReport ? getReports(db, personId, opts.reportId) : { report: null, history: [] },
    opts.withReport ? deepState(db, personId) : { state: "idle" as const, startedAt: null },
  ]);
  const advice = reports.report ?? (opts.withReport ? await latestAdvice(db, personId) : null);
  return { insights, signals: facts?.signals ?? [], advice, history: reports.history, ...run };
}

export type PersonAssistantPanel = {
  conversations: {
    id: string;
    role: "guide" | "coach";
    status: "open" | "handoff" | "closed";
    startedAt: Date;
    lastMessageAt: Date;
    messageCount: number;
    score: number | null;
    scoreReason: string | null;
    summary: string | null;
    intent: string | null;
    interests: string[];
    objections: string[];
    quotes: Record<string, string>;
    tags: string[];
  }[];
  bestScore: number | null;
};

export async function getPersonAssistantPanel(db: DbOrTx, personId: string): Promise<PersonAssistantPanel> {
  const ids = await resolvePersonIds(db as Parameters<typeof resolvePersonIds>[0], personId);
  const rows = await db.select().from(assistantConversations).where(inArray(assistantConversations.personId, ids)).orderBy(desc(assistantConversations.lastMessageAt)).limit(20);
  const conversations = rows.map((c) => ({
    id: c.id,
    role: c.role,
    status: c.status,
    startedAt: c.createdAt,
    lastMessageAt: c.lastMessageAt,
    messageCount: c.messageCount,
    score: c.score,
    scoreReason: c.scoreReason,
    summary: c.analysis?.summary ?? null,
    intent: c.analysis?.intent ?? null,
    interests: c.analysis?.interests ?? [],
    objections: c.analysis?.objections ?? [],
    quotes: c.analysis?.quotes ?? {},
    tags: c.analysis?.tags ?? [],
  }));
  const scores = conversations.map((c) => c.score).filter((s): s is number => s != null);
  return { conversations, bestScore: scores.length ? Math.max(...scores) : null };
}
