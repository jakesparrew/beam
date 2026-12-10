/**
 * Owner requirement 5: the registrations of an event or WebinarGeek webinar, for the staff CSV
 * export that is imported into WebinarGeek (`/admin/sessions/[id]/registrations.csv`), and what a
 * booked person gets in the portal (`getEventAccess`). Live seats only (confirmed, attended,
 * no-show). No sensitive data.
 */
import type { DbOrTx } from "@beam/db";
import { bookings, files, persons, sessions } from "@beam/db/schema";
import type { LocalizedText } from "@beam/core/i18n";
import { and, asc, eq, inArray, isNull } from "@/lib/ctx";
import { MAX_TTL_SECONDS, signFileUrl } from "@/lib/files";

/** CSV columns; `firstname`, `surname` and `email` are the ones WebinarGeek's import maps. */
export const EVENT_REGISTRATION_COLUMNS = ["firstname", "surname", "email", "language", "status", "paid_with", "booked_at", "webinargeek_registered", "answers"] as const;

export async function listEventRegistrations(db: DbOrTx, sessionId: string): Promise<unknown[][]> {
  const rows = await db
    .select({
      firstName: persons.firstName,
      lastName: persons.lastName,
      email: persons.email,
      locale: persons.locale,
      status: bookings.status,
      paidWith: bookings.paidWith,
      createdAt: bookings.createdAt,
      watchUrl: bookings.webinarGeekWatchUrl,
      answers: bookings.registrationAnswers,
    })
    .from(bookings)
    .innerJoin(persons, eq(persons.id, bookings.personId))
    .where(and(eq(bookings.sessionId, sessionId), inArray(bookings.status, ["confirmed", "attended", "no_show"])))
    .orderBy(asc(bookings.createdAt), asc(bookings.id));
  const [s] = await db.select({ questions: sessions.registrationQuestions }).from(sessions).where(eq(sessions.id, sessionId));
  const answered = (a: Record<string, string>) => (s?.questions ?? []).filter((q) => a[q.key]).map((q) => `${q.label["nl-BE"].replace(/[?:.\s]+$/, "")}: ${a[q.key]}`).join(" | ");
  return rows.map((r) => [r.firstName ?? "", r.lastName ?? "", r.email ?? "", r.locale, r.status, r.paidWith, r.createdAt.toISOString(), r.watchUrl !== null ? "yes" : "no", answered(r.answers)]);
}

/**
 * The seat behind `/join/<code>`: where its webinar is watched (the personal link of WebinarGeek,
 * else the webinar's own). Null for an unknown code and for a session that is not a WebinarGeek webinar.
 */
export async function getWebinarJoin(db: DbOrTx, code: string): Promise<{ state: "open" | "cancelled"; url: string | null; title: LocalizedText; startsAt: Date } | null> {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(code)) return null;
  const [row] = await db
    .select({ status: bookings.status, watchUrl: bookings.webinarGeekWatchUrl, webinarUrl: sessions.webinarGeekUrl, title: sessions.title, startsAt: sessions.startsAt })
    .from(bookings)
    .innerJoin(sessions, eq(sessions.id, bookings.sessionId))
    .where(and(eq(bookings.checkinCode, code), eq(sessions.eventCategory, "webinar"), isNull(sessions.webinarId)));
  if (!row) return null;
  const open = ["confirmed", "attended", "no_show"].includes(row.status);
  return { state: open ? "open" : "cancelled", url: open ? row.watchUrl || row.webinarUrl || null : null, title: row.title, startsAt: row.startsAt };
}

/**
 * Owner requirement 5, portal booking page: the WebinarGeek link of a live seat (the personal
 * watch link once registered through the API, else the webinar's link) and the materials once staff
 * released them, each as a signed download link (7 days). Empty for other sessions and ended seats.
 */
export async function getEventAccess(db: DbOrTx, bookingId: string): Promise<{ joinUrl: string | null; materials: Array<{ name: string; url: string }> }> {
  const none = { joinUrl: null, materials: [] };
  const [row] = await db
    .select({
      status: bookings.status,
      watchUrl: bookings.webinarGeekWatchUrl,
      webinarUrl: sessions.webinarGeekUrl,
      fileIds: sessions.materialFileIds,
      releasedAt: sessions.materialsReleasedAt,
    })
    .from(bookings)
    .innerJoin(sessions, eq(sessions.id, bookings.sessionId))
    .where(eq(bookings.id, bookingId));
  if (!row || !["confirmed", "attended", "no_show"].includes(row.status)) return none;
  const joinUrl = row.watchUrl || row.webinarUrl || null;
  if (!row.releasedAt || row.fileIds.length === 0) return { joinUrl, materials: [] };
  const found = await db.select({ id: files.id, name: files.name }).from(files).where(inArray(files.id, row.fileIds));
  const materials = row.fileIds.flatMap((id) => found.filter((f) => f.id === id)).map((f) => ({ name: f.name, url: signFileUrl(f.id, MAX_TTL_SECONDS) }));
  return { joinUrl, materials };
}
