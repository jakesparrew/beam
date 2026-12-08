/**
 * What was said between BEAM and one client, ready for the deep analysis of the assistant module:
 * inbox messages in both directions, the contacts staff logged and their open notes. crm decides
 * what may leave: sensitive conversations and sensitive notes never do, a text with a health word
 * (the screen of rule 3.51, every language) is withheld and only counted, and email addresses,
 * phone numbers and links are masked.
 */
import { screenSensitiveAll } from "@beam/core/crm";
import { LOCALES } from "@beam/core/i18n";
import { inboxMessages, inboxThreads } from "@beam/db/schema";
import { and, desc, eq, inArray, type DbOrTx } from "@/lib/ctx";
import { resolvePersonIds } from "../persons/api";
import { listTimeline } from "../timeline/api";

export type ClientMessage = { on: string; from: "client" | "beam" | "staff_note"; channel: string; subject: string | null; text: string };

const MAX_TEXT = 700;

/** Masks what identifies someone; the meaning of the sentence stays. */
export function maskContacts(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/https?:\/\/\S+/g, "[link]")
    .replace(/\+?\d(?:[\s./-]?\d){7,}/g, "[number]");
}

export async function listClientMessages(db: DbOrTx, personId: string, limit = 40): Promise<{ messages: ClientMessage[]; withheld: number }> {
  const ids = await resolvePersonIds(db as Parameters<typeof resolvePersonIds>[0], personId);
  const [rows, log] = await Promise.all([
    db
      .select({ at: inboxMessages.occurredAt, direction: inboxMessages.direction, body: inboxMessages.body, channel: inboxThreads.channel, subject: inboxThreads.subject, isSensitive: inboxThreads.isSensitive })
      .from(inboxMessages)
      .innerJoin(inboxThreads, eq(inboxThreads.id, inboxMessages.threadId))
      .where(and(inArray(inboxThreads.personId, ids), inArray(inboxMessages.direction, ["in", "out"])))
      .orderBy(desc(inboxMessages.occurredAt))
      .limit(limit),
    listTimeline(db, { personId, categories: ["service"], limit: 100 }),
  ]);
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const all = [
    ...rows.map((r) => ({ at: r.at, from: r.direction === "in" ? ("client" as const) : ("beam" as const), channel: r.channel as string, subject: r.subject, body: r.body, isSensitive: r.isSensitive })),
    ...log.items
      .filter((i) => i.kind === "note.added" || i.kind === "interaction.logged")
      .map((i) => ({ at: i.occurredAt, from: "staff_note" as const, channel: i.kind === "note.added" ? "note" : text(i.data.channel) || "contact", subject: null, body: text(i.kind === "note.added" ? i.data.body : i.data.summary), isSensitive: i.isSensitive })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const open = all.filter((m) => !m.isSensitive && m.body && !screenSensitiveAll(`${m.subject ?? ""}\n${m.body}`, LOCALES).blocked);
  return {
    messages: open.slice(0, limit).map((m) => ({ on: m.at.toISOString().slice(0, 10), from: m.from, channel: m.channel, subject: m.subject ? maskContacts(m.subject) : null, text: maskContacts(m.body).slice(0, MAX_TEXT) })),
    withheld: all.filter((m) => m.body || m.isSensitive).length - open.length,
  };
}
