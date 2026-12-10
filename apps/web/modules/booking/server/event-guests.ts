/**
 * Events: what staff do with the guests as a group. `messageGuests` sends one service mail
 * (`crm.staff_mail`, the same mail as "Send an email" on a client) to everyone holding a seat,
 * once per person: the key holds the text, so a double click or a retry sends nothing twice.
 */
import { createHash } from "node:crypto";
import { bookings, persons } from "@beam/db/schema";
import { isLocale } from "@beam/core/i18n";
import { ValidationError, and, eq, inArray, isNotNull, type Ctx } from "@/lib/ctx";
import { sendTransactional } from "@/modules/email/api";
import { lockSession } from "./book";

/** The statuses that hold a seat. */
const SEATED = ["confirmed", "attended", "no_show"] as const;
export const MAX_MESSAGE_RECIPIENTS = 1000;

export async function messageGuests(ctx: Ctx, input: { sessionId: string; subject: string; body: string }): Promise<{ sent: number }> {
  const session = await lockSession(ctx.tx, input.sessionId);
  if (session.kind !== "event") throw new ValidationError("validation", { sessionId: "not_an_event" });
  const guests = await ctx.tx
    .selectDistinctOn([bookings.personId], { personId: bookings.personId, locale: persons.locale })
    .from(bookings)
    .innerJoin(persons, eq(persons.id, bookings.personId))
    .where(and(eq(bookings.sessionId, session.id), inArray(bookings.status, [...SEATED]), isNotNull(persons.email)))
    .limit(MAX_MESSAGE_RECIPIENTS);
  const text = createHash("sha256").update(`${input.subject}\n${input.body}`).digest("hex").slice(0, 16);
  for (const g of guests) {
    await sendTransactional(ctx, {
      template: "crm.staff_mail",
      personId: g.personId,
      locale: isLocale(g.locale) ? g.locale : "nl-BE",
      data: { subject: input.subject, body: input.body },
      key: `event_message:${session.id}:${text}:${g.personId}`,
    });
  }
  return { sent: guests.length };
}
