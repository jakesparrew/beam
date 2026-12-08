/**
 * The mails of one booking (R59, R60): every mail carries the booking in its key
 * (`booking:<id>:<what>...`), so staff can see what was sent, which reminders are still planned, and
 * send the confirmation or the reminder again (owner, December 2026). A second press within the same
 * minute finds the key and sends nothing.
 */
import type { DbOrTx } from "@beam/db";
import { bookings, emailMessages, persons, sessions } from "@beam/db/schema";
import type { BookingRules } from "@beam/core/booking";
import { URL_SEGMENT, formatDateTime, pick, type Locale, type LocalizedText } from "@beam/core/i18n";
import { ConflictError, NotFoundError, asc, eq, sql, type Ctx } from "@/lib/ctx";
import { getSetting } from "@/lib/settings";
import { sendTransactional } from "@/modules/email/api";
import { sendConfirmationEmail } from "./book";
import { qrAttachment, renderCheckinQr } from "./qr";

export type BookingMailKind = "confirmation" | "reminder" | "cancellation" | "other";
export type BookingMail = { id: string; kind: BookingMailKind; at: Date; status: (typeof emailMessages.$inferSelect)["status"]; subject: string | null };

const KIND: Record<string, BookingMailKind> = { confirmed: "confirmation", reminder: "reminder", cancelled: "cancellation" };
const appUrl = (path: string) => `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;

/** Everything mailed about this booking, oldest first. */
export async function listBookingMails(db: DbOrTx, bookingId: string): Promise<BookingMail[]> {
  const [row] = await db.select({ personId: bookings.personId }).from(bookings).where(eq(bookings.id, bookingId));
  if (!row) return [];
  const prefix = `booking:${bookingId}:`;
  const rows = await db
    .select({ id: emailMessages.id, key: emailMessages.idempotencyKey, sentAt: emailMessages.sentAt, queuedAt: emailMessages.queuedAt, status: emailMessages.status, subject: emailMessages.subject })
    .from(emailMessages)
    // By person first (indexed); the key then picks this booking's mails.
    .where(sql`${emailMessages.personId} = ${row.personId} and starts_with(${emailMessages.idempotencyKey}, ${prefix})`)
    .orderBy(asc(emailMessages.queuedAt), asc(emailMessages.id));
  return rows.map((m) => ({ id: m.id, kind: KIND[m.key.slice(prefix.length).split(":")[0]!] ?? "other", at: m.sentAt ?? m.queuedAt, status: m.status, subject: m.subject }));
}

/** The reminders `bookings.send_reminders` will still send (R60): same offsets, same late-entry rule. */
export function plannedReminders(booking: { status: string; createdAt: Date }, session: { kind: string; startsAt: Date; status: string }, rules: Pick<BookingRules, "reminder_hours_before">, now: Date): Date[] {
  if (booking.status !== "confirmed" || session.status === "cancelled" || (session.kind !== "day" && session.kind !== "night")) return [];
  return [...new Set(rules.reminder_hours_before[session.kind])]
    .map((h) => new Date(session.startsAt.getTime() - h * 3_600_000))
    .filter((at) => at > now && booking.createdAt < at)
    .sort((a, b) => a.getTime() - b.getTime());
}

/** One `booking.booking_reminder` under `key`, with the check-in QR; marks the booking as reminded. */
export async function sendReminder(ctx: Ctx, row: { booking: typeof bookings.$inferSelect; title: LocalizedText; startsAt: Date; locale: Locale }, kind: "day" | "night", key: string): Promise<void> {
  const fileId = await renderCheckinQr(ctx, row.booking);
  await sendTransactional(ctx, {
    template: "booking.booking_reminder",
    personId: row.booking.personId,
    locale: row.locale,
    data: {
      title: pick(row.title, row.locale, "session title"),
      date: formatDateTime(row.startsAt, row.locale, "full"),
      url: appUrl(`/${URL_SEGMENT[row.locale]}/account/bookings/${row.booking.id}`),
      kind,
    },
    key,
    attachments: [qrAttachment(fileId)],
  });
  // Derived marker, not a state change: no version bump.
  await ctx.tx.update(bookings).set({ reminderSentAt: ctx.now }).where(eq(bookings.id, row.booking.id));
}

/** Staff send the confirmation or the reminder now; only for a coming visit that still stands. */
export async function sendBookingMailNow(ctx: Ctx, input: { bookingId: string; mail: "confirmation" | "reminder" }): Promise<void> {
  const [row] = await ctx.tx
    .select({ booking: bookings, session: sessions, email: persons.email, locale: persons.locale })
    .from(bookings)
    .innerJoin(sessions, eq(sessions.id, bookings.sessionId))
    .innerJoin(persons, eq(persons.id, bookings.personId))
    .where(eq(bookings.id, input.bookingId));
  if (!row) throw new NotFoundError("booking_not_found");
  if (!canMail(row.booking, row.session, input.mail, ctx.now)) throw new ConflictError("mail_not_possible");
  if (!row.email) throw new ConflictError("no_recipient");
  const minute = ctx.now.toISOString().slice(0, 16);
  if (input.mail === "confirmation") await sendConfirmationEmail(ctx, row.booking, row.session, { payAtDesk: row.booking.status === "reserved", key: `booking:${row.booking.id}:confirmed:again:${minute}` });
  else await sendReminder(ctx, { booking: row.booking, title: row.session.title, startsAt: row.session.startsAt, locale: row.locale }, row.session.kind as "day" | "night", `booking:${row.booking.id}:reminder:now:${minute}`);
}

/** Which mail staff may send now; events have no reminder of their own (automation's sequence sends it). */
export function canMail(booking: { status: string; isPayAtDesk: boolean }, session: { kind: string; startsAt: Date; status: string }, mail: "confirmation" | "reminder", now: Date): boolean {
  if (session.status === "cancelled" || session.startsAt <= now) return false;
  if (mail === "confirmation") return booking.status === "confirmed" || (booking.status === "reserved" && booking.isPayAtDesk);
  return booking.status === "confirmed" && session.kind !== "event";
}

/** What the booking card shows: the sent mails, the planned reminders and which mails can go out now. */
export async function getBookingCommunication(
  db: DbOrTx,
  input: { booking: typeof bookings.$inferSelect; session: typeof sessions.$inferSelect; email: string | null; now: Date },
): Promise<{ sent: BookingMail[]; planned: Date[]; canConfirm: boolean; canRemind: boolean }> {
  const rules: BookingRules = await getSetting(db, "booking_rules");
  return {
    sent: await listBookingMails(db, input.booking.id),
    planned: input.email ? plannedReminders(input.booking, input.session, rules, input.now) : [],
    canConfirm: !!input.email && canMail(input.booking, input.session, "confirmation", input.now),
    canRemind: !!input.email && canMail(input.booking, input.session, "reminder", input.now),
  };
}
