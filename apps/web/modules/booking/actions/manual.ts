"use server";
/**
 * What the new-booking pop-up reads (`ui/booking-flow.tsx`, also the page `/admin/bookings/new`):
 * clients while typing, one week of sessions with their free places and payment options, and a
 * new client typed in at the desk. The booking itself is `createManualBooking` in `bookings.ts`.
 */
import { z } from "zod";
import { addDays, brusselsDate, brusselsTime, weekStart, zonedTimeToUtc } from "@beam/core/booking";
import { LOCALES, formatDate, type Locale, type LocalizedText } from "@beam/core/i18n";
import { action } from "@/lib/action";
import { NotFoundError, type DbOrTx } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { createPersonWithoutEmail, findOrCreatePersonByEmail, getPerson, searchPersons } from "@/modules/crm/api";
import { getSession, listManualBookingSessions } from "../queries";
import type { BookingClient, BookingOption, BookingWeek } from "../ui/booking-flow";

const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";

async function readClient(db: DbOrTx, personId: string): Promise<BookingClient> {
  const p = await getPerson(db, personId);
  if (!p || p.erasedAt) throw new NotFoundError("person not found");
  return { id: p.id, name: [p.firstName, p.lastName].filter(Boolean).join(" ") || p.email || p.customerNumber, detail: p.email ?? p.phone ?? p.customerNumber };
}

/** The client search of the pop-up (at most 5, so the list never needs to scroll). */
export const findBookingClients = action(
  { name: "booking.find_clients", audience: "staff", permission: "bookings.write", input: z.object({ q: z.string().trim().min(2).max(100) }), audit: false },
  async (ctx, input): Promise<BookingClient[]> => (await searchPersons(ctx.tx, { q: input.q, limit: 5 })).map((p) => ({ id: p.personId, name: p.name, detail: p.email ?? p.customerNumber })),
);

/** A client who is not known yet; a known email address gives the existing client back. */
export const addBookingClient = action(
  {
    name: "booking.add_client",
    audience: "staff",
    permission: "bookings.write",
    input: z.object({
      firstName: z.string().trim().min(1).max(100),
      lastName: z.string().trim().min(1).max(100),
      email: z.string().trim().toLowerCase().pipe(z.email().max(254)).optional(),
      phone: z.string().trim().max(40).optional(),
      locale: z.enum(LOCALES),
    }),
    audit: { entityType: "person", entityId: (_i, o: BookingClient) => o.id, personId: (_i, o: BookingClient) => o.id },
  },
  async (ctx, { email, ...input }): Promise<BookingClient> => {
    ctx.require("persons.write");
    const person = { firstName: input.firstName, lastName: input.lastName, ...(input.phone ? { phone: input.phone } : {}), locale: input.locale, acquisition: { source: "walk_in" as const } };
    const { personId } = email ? await findOrCreatePersonByEmail(ctx.tx, ctx, { ...person, email }) : await createPersonWithoutEmail(ctx.tx, ctx, person);
    return readClient(ctx.tx, personId);
  },
);

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * One week (Monday to Sunday) of sessions: the week of `sessionId` when the pop-up opens from a
 * session, else the week of `date`, else this week, or the next one when nothing is left in it.
 */
export const loadBookingWeek = action(
  {
    name: "booking.load_week",
    audience: "staff",
    permission: "bookings.write",
    input: z.object({ date: Day.optional(), sessionId: z.uuid().optional(), personId: z.uuid().optional() }),
    audit: false,
  },
  async (ctx, input): Promise<BookingWeek> => {
    const locale = await adminLocale();
    const tr = translator(locale);
    const person = input.personId ? await readClient(ctx.tx, input.personId) : null;
    const chosen = input.sessionId ? await getSession(ctx.tx, input.sessionId) : null;
    const today = brusselsDate(ctx.now);

    const load = async (from: string): Promise<BookingWeek["days"]> => {
      const rows = await listManualBookingSessions(ctx.tx, { from: zonedTimeToUtc(from, "00:00"), to: zonedTimeToUtc(addDays(from, 7), "00:00"), ...(person ? { personId: person.id } : {}) });
      const option = (s: (typeof rows)[number]): BookingOption => ({
        id: s.id,
        title: show(s.title, locale),
        time: `${brusselsTime(s.startsAt)} – ${brusselsTime(s.endsAt)}`,
        kind: s.kind,
        isPast: s.endsAt.getTime() <= ctx.now.getTime(),
        left: Math.max(0, s.availableTotal),
        capacity: s.capacity,
        leftLabel: s.status === "closed" ? tr("booking.availability.closed") : s.availableTotal > 0 ? tr("booking.availability.placesLeft", { count: s.availableTotal }) : tr("booking.availability.full"),
        canPayCredit: s.creditKind !== null && s.creditCost > 0,
        canPayOrder: s.productId !== null || s.ticketTypes.length > 0,
        canPayAtDesk: s.payAtDeskAllowed,
        isFree: s.productId === null && s.ticketTypes.length === 0 && (s.creditKind === null || s.creditCost === 0),
        credits: s.creditBalance,
        creditsLabel: s.creditBalance !== null ? tr("booking.manual.credit_balance", { count: s.creditBalance }) : null,
        // R51: staff with `bookings.override` may sell a type outside its sales window (bookSeats checks it).
        ticketTypes: s.ticketTypes.map((t) => ({
          id: t.id,
          label: show(t.name, locale),
          state:
            t.state === "not_yet" || t.state === "not_on_sale"
              ? tr("booking.portalSession.ticket_not_on_sale")
              : t.state === "sold_out"
                ? tr("booking.portalSession.ticket_sold_out")
                : t.left !== null
                  ? tr("booking.portalSession.ticket_left", { count: t.left })
                  : null,
          disabled: t.state !== "on_sale",
        })),
      });
      return Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((date) => ({
        date,
        label: formatDate(date, locale, "full"),
        sessions: rows.filter((s) => brusselsDate(s.startsAt) === date).map(option),
      }));
    };

    let from = weekStart(chosen ? brusselsDate(chosen.startsAt) : (input.date ?? today));
    let days = await load(from);
    if (!chosen && !input.date && !days.some((d) => d.sessions.some((s) => !s.isPast))) {
      from = addDays(from, 7);
      days = await load(from);
    }
    return { from, today, label: tr("booking.list.week_range", { from: formatDate(from, locale), to: formatDate(addDays(from, 6), locale) }), person, days };
  },
);
