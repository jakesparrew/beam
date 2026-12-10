/**
 * Guests of an event finding each other (07-events-webinars.md section 4.6, BEAM to confirm). Off
 * unless the event has networking on and the guest ticks it themself for that event. Other guests
 * who ticked it see first name, last initial and the card; email or phone only once both said yes.
 * Never for children's seats. Staff can hide a card from every list.
 */
import type { DbOrTx } from "@beam/db";
import { bookings, personCards, personConnections, persons, sessions } from "@beam/db/schema";
import { URL_SEGMENT, pick } from "@beam/core/i18n";
import { NotFoundError, ValidationError, and, eq, inArray, isNotNull, isNull, ne, or, type Ctx } from "@/lib/ctx";
import { translator } from "@/lib/i18n";
import { sendTransactional } from "@/modules/email/api";

const SEATED = ["confirmed", "attended"] as const;
const appUrl = (path: string) => `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;

export type CardInput = { headline: string; lookingFor: string; topics: string[]; sharesEmail: boolean; sharesPhone: boolean };

/** The person's own adult seat at a networking event, or null. */
async function seatAt(db: DbOrTx, personId: string, sessionId: string) {
  const [row] = await db
    .select({ id: bookings.id, optedIn: bookings.networkingOptedInAt, enabled: sessions.networkingEnabled, title: sessions.title, topics: sessions.networkingTopics })
    .from(bookings)
    .innerJoin(sessions, eq(sessions.id, bookings.sessionId))
    .where(and(eq(bookings.sessionId, sessionId), eq(bookings.personId, personId), inArray(bookings.status, [...SEATED]), isNull(bookings.ageGroup), eq(sessions.kind, "event")));
  return row && row.enabled ? row : null;
}

/** Ticks or unticks "meet the other guests" for one event and saves the card (one per person). */
export async function saveCard(ctx: Ctx, personId: string, input: { sessionId: string; optIn: boolean; card: CardInput }): Promise<void> {
  const seat = await seatAt(ctx.tx, personId, input.sessionId);
  if (!seat) throw new ValidationError("networking_off");
  const card = { headline: input.card.headline.slice(0, 140), lookingFor: input.card.lookingFor.slice(0, 200), topics: input.card.topics.slice(0, 12), sharesEmail: input.card.sharesEmail, sharesPhone: input.card.sharesPhone };
  if (input.optIn) await ctx.tx.insert(personCards).values({ personId, ...card }).onConflictDoUpdate({ target: personCards.personId, set: { ...card, updatedAt: ctx.now } });
  await ctx.tx.update(bookings).set({ networkingOptedInAt: input.optIn ? (seat.optedIn ?? ctx.now) : null, updatedAt: ctx.now }).where(eq(bookings.id, seat.id));
}

export type GuestToMeet = {
  personId: string;
  name: string;
  headline: string;
  lookingFor: string;
  topics: string[];
  connection: { id: string; status: "requested" | "accepted" | "declined"; askedByMe: boolean } | null;
  contact: { email: string | null; phone: string | null } | null;
};

/** What `personId` sees at this event: their card, and the other guests who ticked the box (only when they did too). */
export async function getNetworking(db: DbOrTx, personId: string, sessionId: string): Promise<{ optedIn: boolean; topics: string[]; card: CardInput | null; guests: GuestToMeet[] } | null> {
  const seat = await seatAt(db, personId, sessionId);
  if (!seat) return null;
  const [mine] = await db.select().from(personCards).where(eq(personCards.personId, personId));
  const card = mine ? { headline: mine.headline, lookingFor: mine.lookingFor, topics: mine.topics, sharesEmail: mine.sharesEmail, sharesPhone: mine.sharesPhone } : null;
  if (!seat.optedIn || mine?.hiddenAt) return { optedIn: !!seat.optedIn, topics: seat.topics, card, guests: [] };
  const rows = await db
    .selectDistinctOn([persons.id], { personId: persons.id, firstName: persons.firstName, lastName: persons.lastName, email: persons.email, phone: persons.phone, card: personCards })
    .from(bookings)
    .innerJoin(persons, eq(persons.id, bookings.personId))
    .innerJoin(personCards, eq(personCards.personId, bookings.personId))
    .where(and(eq(bookings.sessionId, sessionId), ne(bookings.personId, personId), inArray(bookings.status, [...SEATED]), isNull(bookings.ageGroup), isNotNull(bookings.networkingOptedInAt), isNull(personCards.hiddenAt)));
  const links = rows.length
    ? await db
        .select()
        .from(personConnections)
        .where(
          or(
            and(eq(personConnections.requesterPersonId, personId), inArray(personConnections.recipientPersonId, rows.map((r) => r.personId))),
            and(eq(personConnections.recipientPersonId, personId), inArray(personConnections.requesterPersonId, rows.map((r) => r.personId))),
          ),
        )
    : [];
  const guests = rows.map((r): GuestToMeet => {
    const link = links.find((l) => l.requesterPersonId === r.personId || l.recipientPersonId === r.personId);
    const accepted = link?.status === "accepted";
    return {
      personId: r.personId,
      name: `${r.firstName ?? ""} ${(r.lastName ?? "").trim().charAt(0)}${r.lastName?.trim() ? "." : ""}`.trim(),
      headline: r.card.headline,
      lookingFor: r.card.lookingFor,
      topics: r.card.topics,
      // A declined request shows to the one who asked as still waiting.
      connection: link ? { id: link.id, status: link.status === "declined" && link.requesterPersonId === personId ? "requested" : link.status, askedByMe: link.requesterPersonId === personId } : null,
      contact: accepted ? { email: r.card.sharesEmail ? r.email : null, phone: r.card.sharesPhone ? r.phone : null } : null,
    };
  });
  return { optedIn: true, topics: seat.topics, card, guests: guests.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** A note to `personId` about a connection, with a link to their seat at the event. */
async function tell(ctx: Ctx, personId: string, sessionId: string, kind: "requested" | "accepted", fromName: string, key: string): Promise<void> {
  const [p] = await ctx.tx.select({ locale: persons.locale, firstName: persons.firstName }).from(persons).where(eq(persons.id, personId));
  const [seat] = await ctx.tx.select({ id: bookings.id, title: sessions.title }).from(bookings).innerJoin(sessions, eq(sessions.id, bookings.sessionId)).where(and(eq(bookings.sessionId, sessionId), eq(bookings.personId, personId), inArray(bookings.status, [...SEATED])));
  if (!p || !seat) return;
  const t = translator(p.locale);
  const vars = { name: p.firstName?.trim() || "", from: fromName, title: pick(seat.title, p.locale), url: appUrl(`/${URL_SEGMENT[p.locale]}/account/bookings/${seat.id}`) };
  await sendTransactional(ctx, { template: "crm.staff_mail", personId, locale: p.locale, data: { subject: t(`booking.networking.mail_${kind}_subject`, vars), body: t(`booking.networking.mail_${kind}_body`, vars) }, key });
}

const shortName = async (ctx: Ctx, personId: string) => {
  const [p] = await ctx.tx.select({ firstName: persons.firstName, lastName: persons.lastName }).from(persons).where(eq(persons.id, personId));
  return `${p?.firstName ?? ""} ${(p?.lastName ?? "").trim().charAt(0)}.`.trim();
};

/** "I'd like to connect": both ticked the box for this event and neither card is hidden. One row per pair. */
export async function requestConnection(ctx: Ctx, personId: string, input: { sessionId: string; otherPersonId: string }): Promise<{ connectionId: string | null }> {
  const view = await getNetworking(ctx.tx, personId, input.sessionId);
  const other = view?.guests.find((g) => g.personId === input.otherPersonId);
  if (!other) throw new NotFoundError("person_not_found");
  if (other.connection) return { connectionId: other.connection.id };
  const [row] = await ctx.tx.insert(personConnections).values({ requesterPersonId: personId, recipientPersonId: input.otherPersonId, sessionId: input.sessionId }).onConflictDoNothing().returning({ id: personConnections.id });
  if (!row) return { connectionId: null };
  const data = { session_id: input.sessionId, connection_id: row.id, other_person_id: personId };
  await ctx.recordEvent({ kind: "connection.requested", personId: input.otherPersonId, data, ref: { type: "person_connection", id: row.id }, dedupeKey: `connection:${row.id}:requested` });
  await tell(ctx, input.otherPersonId, input.sessionId, "requested", await shortName(ctx, personId), `connection:${row.id}:requested`);
  return { connectionId: row.id };
}

/** The one who was asked says yes or no; a yes shows both contact details (as each card shares them). */
export async function answerConnection(ctx: Ctx, personId: string, input: { connectionId: string; accept: boolean }): Promise<void> {
  const [c] = await ctx.tx.select().from(personConnections).where(and(eq(personConnections.id, input.connectionId), eq(personConnections.recipientPersonId, personId)));
  if (!c) throw new NotFoundError("connection_not_found");
  if (c.status !== "requested") return;
  await ctx.tx.update(personConnections).set({ status: input.accept ? "accepted" : "declined", respondedAt: ctx.now, updatedAt: ctx.now }).where(eq(personConnections.id, c.id));
  if (!input.accept) return;
  for (const [who, other] of [[c.requesterPersonId, personId], [personId, c.requesterPersonId]] as const) {
    await ctx.recordEvent({ kind: "connection.accepted", personId: who, data: { session_id: c.sessionId, connection_id: c.id, other_person_id: other }, ref: { type: "person_connection", id: c.id }, dedupeKey: `connection:${c.id}:accepted:${who}` });
  }
  await tell(ctx, c.requesterPersonId, c.sessionId, "accepted", await shortName(ctx, personId), `connection:${c.id}:accepted`);
}

/** Staff: take a card off every list (or put it back). */
export async function setCardHidden(ctx: Ctx, personId: string, hidden: boolean): Promise<void> {
  await ctx.tx.update(personCards).set({ hiddenAt: hidden ? ctx.now : null, updatedAt: ctx.now }).where(eq(personCards.personId, personId));
}

/** Staff list on the event: who ticked the box, with their card. */
export async function listNetworkers(db: DbOrTx, sessionId: string) {
  return db
    .selectDistinctOn([persons.id], { personId: persons.id, firstName: persons.firstName, lastName: persons.lastName, headline: personCards.headline, hiddenAt: personCards.hiddenAt })
    .from(bookings)
    .innerJoin(persons, eq(persons.id, bookings.personId))
    .innerJoin(personCards, eq(personCards.personId, bookings.personId))
    .where(and(eq(bookings.sessionId, sessionId), inArray(bookings.status, [...SEATED]), isNotNull(bookings.networkingOptedInAt)));
}

