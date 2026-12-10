/**
 * "Can't come? Pass your ticket on" (plan 4.2): an event seat moves to another person, found or
 * created by email. The seat gets a new check-in code and QR (the old ticket stops working), and the
 * old holder's answers and networking opt-in are cleared. Both timelines get `booking.transferred`
 * (`direction` in or out), the new holder gets the confirmation mail with the QR, the old holder a
 * short note. Only a confirmed, paid or free seat of an event (not a webinar) that has not started
 * and has no guests of its own; credit-paid seats stay with their holder (credits are not shared this way).
 */
import { bookings, persons } from "@beam/db/schema";
import { newCheckinCode } from "@beam/core/booking";
import { pick } from "@beam/core/i18n";
import { NotFoundError, ValidationError, and, eq, inArray, sql, type Ctx } from "@/lib/ctx";
import { translator } from "@/lib/i18n";
import { findOrCreatePersonByEmail } from "@/modules/crm/api";
import { sendTransactional } from "@/modules/email/api";
import { LIVE_STATUSES, lockSession, sendConfirmationEmail } from "./book";
import { recordBookingFact } from "./facts";

export type TransferInput = { bookingId: string; email: string; firstName: string; lastName: string; by: "customer" | "staff"; holderPersonId?: string };

export async function transferSeat(ctx: Ctx, input: TransferInput): Promise<{ bookingId: string; personId: string }> {
  const tx = ctx.tx;
  const [found] = await tx.select({ sessionId: bookings.sessionId, personId: bookings.personId }).from(bookings).where(eq(bookings.id, input.bookingId));
  if (!found || (input.holderPersonId && found.personId !== input.holderPersonId)) throw new NotFoundError("booking_not_found");
  const session = await lockSession(tx, found.sessionId);
  const [seat] = await tx.select().from(bookings).where(eq(bookings.id, input.bookingId));
  const [guest] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.guestOfBookingId, input.bookingId), inArray(bookings.status, [...LIVE_STATUSES])))
    .limit(1);
  const allowed =
    seat &&
    session.kind === "event" &&
    session.eventCategory !== "webinar" &&
    seat.status === "confirmed" &&
    (seat.paidWith === "order" || seat.paidWith === "free") &&
    session.startsAt.getTime() > ctx.now.getTime() &&
    !guest;
  if (!allowed) throw new ValidationError("transfer_not_allowed");

  const [old] = await tx.select({ locale: persons.locale, firstName: persons.firstName }).from(persons).where(eq(persons.id, seat.personId));
  const { personId } = await findOrCreatePersonByEmail(tx, ctx, { email: input.email, firstName: input.firstName, lastName: input.lastName, locale: old?.locale ?? ctx.locale });
  if (personId === seat.personId) throw new ValidationError("transfer_same_person", { email: "same" });
  const [taken] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.sessionId, session.id), eq(bookings.personId, personId), inArray(bookings.status, [...LIVE_STATUSES])))
    .limit(1);
  if (taken) throw new ValidationError("already_booked", { email: "already_booked" });

  const [moved] = await tx
    .update(bookings)
    .set({ personId, checkinCode: newCheckinCode(), qrFileId: null, registrationAnswers: {}, networkingOptedInAt: null, version: sql`${bookings.version} + 1`, updatedAt: ctx.now })
    .where(eq(bookings.id, seat.id))
    .returning();
  const factSession = { kind: session.kind, eventCategory: session.eventCategory, startsAt: session.startsAt, partnerCompanyId: session.partnerCompanyId };
  const transfer = { from: seat.personId, to: personId };
  await recordBookingFact(ctx, "booking.transferred", moved!, { session: factSession, by: input.by, transfer, direction: "in" });
  await recordBookingFact(ctx, "booking.transferred", moved!, { session: factSession, by: input.by, transfer, direction: "out", subjectPersonId: seat.personId, dedupeVersion: `${moved!.version}:out` });
  await sendConfirmationEmail(ctx, moved!, session, { key: `booking:${seat.id}:transferred:${moved!.version}` });
  const locale = old?.locale ?? ctx.locale;
  const t = translator(locale);
  const title = pick(session.title, locale);
  await sendTransactional(ctx, {
    template: "crm.staff_mail",
    personId: seat.personId,
    locale,
    data: { subject: t("booking.transfer.mail_subject", { title }), body: t("booking.transfer.mail_body", { name: old?.firstName?.trim() || "", title, to: `${input.firstName} ${input.lastName}`.trim() }) },
    key: `booking:${seat.id}:transferred_out:${moved!.version}`,
  });
  return { bookingId: seat.id, personId };
}
