/**
 * The booking engine (booking spec R8-R19, R54-R56, R59, R61-R63): `bookSeats` books an owner
 * and guests on one session from any channel, paid with credits, an order, a shared package
 * (`guest`) or free, in the caller's transaction under the session row lock. Used by the
 * portal and staff actions, the waitlist claim (booking-P5) and the api.
 */
import { randomUUID } from "node:crypto";
import type { DbOrTx, Tx } from "@beam/db";
import { bookings, capacityHolds, orderLines, orders, persons, products, sessions, ticketTypes, vSessionAvailability, waitlistEntries } from "@beam/db/schema";
import {
  AlreadyBookedError,
  CHILD_PRODUCT_SKUS,
  BookingConflictError,
  NeedsReviewError,
  SessionFullError,
  bookingTransition,
  childrenAllowed,
  checkRegistrationAnswers,
  computeAvailability,
  deriveIpSalt,
  duplicateSignals,
  hashIp,
  normaliseEmail,
  transition as waitlistTransition,
  type AgeGroup,
  type Availability,
  type AvailabilityRow,
  type AvailabilityViewer,
  type BookingRules,
  type DupCandidate,
  type PaidWith,
  type RegistrationAnswers,
} from "@beam/core/booking";
import type { Utm } from "@beam/core/commerce";
import { URL_SEGMENT, formatDateTime, missingLocales, pick, type Locale } from "@beam/core/i18n";
import { NotFoundError, ValidationError, actorHasPermission, and, createCtx, eq, gt, inArray, ne, or, sql, writeDurably, type Ctx } from "@/lib/ctx";
import { getSetting } from "@/lib/settings";
import { createOrder } from "@/modules/commerce/api";
import { InsufficientCreditsError, SharingNotAllowedError, checkCredits, consumeCredits, getGuestUsesLeft, getMembershipForPerson } from "@/modules/credits/api";
import { createPersonWithoutEmail, findOrCreatePersonByEmail, getPersonStatus } from "@/modules/crm/api";
import { sendTransactional } from "@/modules/email/api";
import { getPageUrl } from "@/modules/site/api";
import { ensureHealthAndContact, type EmergencyContactInput } from "./declarations";
import { recordBookingFact } from "./facts";
import { confirmPackageSeat, linkOrderLines } from "./order-hooks";
import { qrAttachment, renderCheckinQr } from "./qr";
import { ensureTermsAccepted } from "./terms";

export type { Availability };
export type SessionRow = typeof sessions.$inferSelect;
export type BookingRow = typeof bookings.$inferSelect;

/**
 * A guest seat; `ageGroup` makes it a child seat (paid by order as the child or youth product).
 * `personId`: an existing person (the same companion on the next session of the booking).
 */
export type GuestSeatInput = { firstName: string; lastName: string; email?: string; sharesBed?: boolean; payWith: "guest" | "order" | "free"; ageGroup?: AgeGroup; personId?: string };

export type BookSeatsInput = {
  sessionId: string;
  /** The owner and attendee of the first row (the payer unless `grantOwnerPersonId`). */
  personId: string;
  payWith: PaidWith;
  /** `payWith: 'guest'` for oneself: the owner of the shared grant (R55). */
  grantOwnerPersonId?: string;
  ticketTypeId?: string;
  guests?: GuestSeatInput[];
  promoCode?: string;
  useEuroCredit?: boolean;
  acceptTerms?: boolean;
  emergencyContact?: EmergencyContactInput;
  clientKey: string;
  source: "portal" | "admin" | "site" | "waitlist";
  by: "customer" | "staff";
  /** Staff: fill this capacity hold (R11). */
  holdId?: string;
  /** Staff with `bookings.override`: book past capacity (R12). */
  overCapacity?: boolean;
  /** Staff: pay at the desk on arrival (R63). */
  payAtDesk?: boolean;
  /** Staff reason (required for free and over-capacity bookings). */
  reason?: string;
  /** Default true. */
  sendEmail?: boolean;
  locale?: Locale;
  /**
   * A site guest who is not signed in (found or created by email): public prices, no euro credit,
   * no credits of their own, and a `site` order the browser pays through the viewer cookie.
   */
  guest?: boolean;
  /**
   * Owner's review 3: buy this package in the same order and pay the owner's seat with one of its
   * credits once the order is paid (`payWith: 'credit'`; the seat stays `reserved` until then).
   */
  buyPackageProductId?: string;
  /** Owner decision: the same party on these sessions too, in the same order (seats held, confirmed and released together). */
  moreSessionIds?: string[];
  /** Owner decision: booking extras (`item` products marked `is_booking_extra`) as extra order lines. */
  extras?: Array<{ productId: string; quantity: number }>;
  /** The booking flow's code field: a `promoCode` that gives no discount refuses the booking with the reason. */
  requirePromo?: boolean;
  /** The visit's `utm_*` values, stored on the order. */
  utm?: Utm;
  /** An event's registration questions, answered once for the booking (on the owner's seat). */
  answers?: RegistrationAnswers;
};

export type BookResult =
  | { kind: "confirmed"; bookingIds: string[] }
  | { kind: "checkout"; bookingIds: string[]; orderId: string; redirectTo: string };

/** Live booking statuses that hold a seat (the partial unique index, R14). */
export const LIVE_STATUSES = ["reserved", "confirmed"] as const;
/** Provisional reservation before `createOrder` returns the order's expiry (R18). */
export const PROVISIONAL_RESERVATION_MS = 30 * 60_000;

const appUrl = (path: string) => `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;

// ---------------------------------------------------------------------------
// Shared helpers (order hooks, api)
// ---------------------------------------------------------------------------

/** R10: `select ... from sessions where id = $1 for update`. */
export async function lockSession(tx: DbOrTx, sessionId: string): Promise<SessionRow> {
  const [row] = await tx.select().from(sessions).where(eq(sessions.id, sessionId)).for("update");
  if (!row) throw new NotFoundError("session_not_found");
  return row;
}

/** One `v_session_availability` row with the session fields `computeAvailability` needs. */
export async function readAvailabilityRow(db: DbOrTx, session: Pick<SessionRow, "id" | "isMemberOnly" | "webinarId">): Promise<AvailabilityRow> {
  const [v] = await db.select().from(vSessionAvailability).where(eq(vSessionAvailability.sessionId, session.id));
  if (!v) throw new NotFoundError("session_not_found");
  const n = (x: unknown) => Number(x ?? 0);
  return {
    ...v,
    capacity: n(v.capacity),
    held: n(v.held),
    booked: n(v.booked),
    leadBooked: n(v.leadBooked),
    liveOffers: n(v.liveOffers),
    liveLeadOffers: n(v.liveLeadOffers),
    availableTotal: n(v.availableTotal),
    leadReservedRemaining: n(v.leadReservedRemaining),
    availableGeneral: n(v.availableGeneral),
    waiting: n(v.waiting),
    isMemberOnly: session.isMemberOnly,
    webinarId: session.webinarId,
  };
}

/** R15, R20: crm status only matters on lead magnets; membership only on member-only sessions. */
export async function viewerFor(db: DbOrTx, session: Pick<SessionRow, "isMemberOnly" | "isLeadMagnet">, personId: string | null): Promise<AvailabilityViewer> {
  if (!personId) return { status: "anonymous", isMember: false };
  const isMember = session.isMemberOnly ? (await getMembershipForPerson(db, personId)).isMember : false;
  const status = session.isLeadMagnet ? (await getPersonStatus(db, personId)).status : isMember ? "member" : "customer";
  return { status, isMember };
}

/**
 * booking-P7 (R20-R27): the phase-aware availability of one session for one person (or the
 * public with `personId = null`): the crm status at this moment (`getPersonStatus(...).status`,
 * staff override respected) decides the lead, customer or public pools and queue; a customer in
 * the lead window with no general seat left gets `opensAt = lead_window_end_at`, a lead in
 * `customer_release` gets `opensAt = opens_for_public_at` (R22, R24). The view computes the pools
 * with the database clock, so `at` only moves the horizon and cut-off checks.
 */
export async function availabilityFor(db: DbOrTx, sessionId: string, personId: string | null, at: Date = new Date()): Promise<Availability> {
  const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  if (!session) throw new NotFoundError("session_not_found");
  const rules: BookingRules = await getSetting(db, "booking_rules");
  const row = await readAvailabilityRow(db, session);
  return computeAvailability(row, await viewerFor(db, session, personId), at, rules);
}

/**
 * R48 for a direct lead-seat booking: the duplicate signals of the person against the session's
 * other waitlist entries and live bookings (same normalised email, phone, name and birth date, or
 * the same IP hash within 24 h in the `lead` queue).
 */
async function leadSeatSignals(tx: DbOrTx, ctx: Ctx, sessionId: string, personId: string, entryId: string): Promise<{ signals: string[]; emailNormalised: string | null; joinIpHash: string | null }> {
  const [me] = await tx
    .select({ email: persons.email, phone: persons.phone, lastName: persons.lastName, birthOn: persons.birthOn })
    .from(persons)
    .where(eq(persons.id, personId));
  if (!me) throw new NotFoundError("person_not_found");
  const emailNormalised = me.email ? normaliseEmail(me.email) : null;
  const joinIpHash = ctx.ip ? hashIp(ctx.ip, deriveIpSalt(process.env.AUTH_SECRET ?? "")) : null;
  const entries = await tx
    .select({
      id: waitlistEntries.id,
      personId: waitlistEntries.personId,
      emailNormalised: waitlistEntries.emailNormalised,
      joinIpHash: waitlistEntries.joinIpHash,
      joinedAt: waitlistEntries.joinedAt,
      queue: waitlistEntries.queue,
      phone: persons.phone,
      lastName: persons.lastName,
      birthOn: persons.birthOn,
    })
    .from(waitlistEntries)
    .innerJoin(persons, eq(persons.id, waitlistEntries.personId))
    .where(and(eq(waitlistEntries.sessionId, sessionId), ne(waitlistEntries.personId, personId)));
  const live = await tx
    .select({ id: bookings.id, personId: bookings.personId, createdAt: bookings.createdAt, email: persons.email, phone: persons.phone, lastName: persons.lastName, birthOn: persons.birthOn })
    .from(bookings)
    .innerJoin(persons, eq(persons.id, bookings.personId))
    .where(and(eq(bookings.sessionId, sessionId), inArray(bookings.status, [...LIVE_STATUSES]), ne(bookings.personId, personId)));
  const others: DupCandidate[] = [
    ...entries.map((e) => ({ ...e, birthOn: e.birthOn ?? null })),
    ...live.map((b) => ({
      id: b.id,
      personId: b.personId,
      emailNormalised: b.email ? normaliseEmail(b.email) : null,
      phone: b.phone,
      lastName: b.lastName,
      birthOn: b.birthOn ?? null,
      joinIpHash: null,
      joinedAt: b.createdAt,
      queue: null,
    })),
  ];
  const candidate: DupCandidate = { id: entryId, personId, emailNormalised, phone: me.phone, lastName: me.lastName, birthOn: me.birthOn ?? null, joinIpHash, joinedAt: ctx.now, queue: "lead" };
  return { signals: duplicateSignals(candidate, others), emailNormalised, joinIpHash };
}

/**
 * R48: a suspicious direct lead-seat booking is refused with `needs_review` and the person is put
 * on the `lead` queue, flagged, instead. The refusal rolls the booking transaction back, so the
 * entry and its `waitlist.joined` / `waitlist.flagged` facts are written durably (after the
 * rollback, on the app database). An existing entry of the person is left as it is.
 */
async function flagLeadSeatAttempt(
  ctx: Ctx,
  session: SessionRow,
  personId: string,
  found: { entryId: string; signals: string[]; emailNormalised: string | null; joinIpHash: string | null },
): Promise<void> {
  await writeDurably(ctx, async (db) => {
    const [entry] = await db
      .insert(waitlistEntries)
      .values({
        id: found.entryId,
        sessionId: session.id,
        personId,
        queue: "lead",
        state: "waiting",
        joinedAt: ctx.now,
        isFlaggedDuplicate: true,
        flagReason: found.signals.join(","),
        emailNormalised: found.emailNormalised,
        joinIpHash: found.joinIpHash,
      })
      .onConflictDoNothing()
      .returning();
    if (!entry) return;
    const factCtx = createCtx({ tx: db as Tx, actor: ctx.actor, now: ctx.now, requestId: ctx.requestId, durableMode: "immediate" });
    const data = {
      session_id: session.id,
      session_kind: session.kind,
      event_category: session.eventCategory,
      starts_at: session.startsAt,
      paid_with: null,
      is_guest: false,
      guest_of_person_id: null,
      owner_person_id: personId,
      is_first_booking: false,
      is_first_visit: false,
      queue: entry.queue,
    };
    const ref = { type: "waitlist_entry", id: entry.id } as const;
    await factCtx.recordEvent({ kind: "waitlist.joined", personId, data: { ...data, by: "customer" }, ref, dedupeKey: `waitlist:${entry.id}:joined:0:0` });
    await factCtx.recordEvent({ kind: "waitlist.flagged", personId, data: { ...data, signals: found.signals }, ref, dedupeKey: `waitlist:${entry.id}:flagged:0:0` });
  });
}

/** R17: credits' two error classes, `SharingNotAllowedError` first. */
export function mapCreditError(error: unknown): unknown {
  if (error instanceof SharingNotAllowedError) return new BookingConflictError("sharing_not_allowed", { reason: error.reason });
  if (error instanceof InsufficientCreditsError) return new BookingConflictError("insufficient_credits", { needed: error.needed, available: error.available });
  return error;
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

type WebinarSeatSession = Pick<SessionRow, "kind"> & Partial<Pick<SessionRow, "eventCategory" | "webinarId">>;
const isWebinarGeekSeat = (s: WebinarSeatSession) => s.kind === "event" && s.eventCategory === "webinar" && !s.webinarId;

/** Tells the webinar module that a seat of a WebinarGeek webinar was confirmed or cancelled (`webinar.sync_seat`). */
export async function syncWebinarSeat(ctx: Ctx, booking: Pick<BookingRow, "id" | "version">, session: WebinarSeatSession): Promise<void> {
  if (!isWebinarGeekSeat(session)) return;
  await ctx.enqueue({ kind: "webinar.sync_seat", payload: { bookingId: booking.id }, key: `booking:${booking.id}:webinar_seat:v${booking.version}` });
}

/**
 * R59: `booking.booking_confirmed` (owner) or `booking.guest_invited` (guest), QR inline, key
 * `booking:<id>:confirmed`. A WebinarGeek webinar's email carries `/join/<code>` instead of the QR:
 * the page that opens the personal watch link, which WebinarGeek gives a moment later.
 * A day or night session links the "Your visit" page (house rules, preparation), when it is published.
 */
export async function sendConfirmationEmail(
  ctx: Ctx,
  booking: BookingRow,
  session: Pick<SessionRow, "kind" | "title" | "startsAt"> & Partial<Pick<SessionRow, "eventCategory" | "webinarId">>,
  /** `key`: staff send it again under a key of its own (`server/mails.ts`). */
  opts: { payAtDesk?: boolean; key?: string } = {},
): Promise<boolean> {
  if (booking.status === "confirmed") await syncWebinarSeat(ctx, booking, session);
  const [person] = await ctx.tx.select({ email: persons.email, locale: persons.locale }).from(persons).where(eq(persons.id, booking.personId));
  if (!person?.email) return false;
  const locale = person.locale;
  // A WebinarGeek webinar has no reception check-in: its email carries the webinar link instead of
  // the QR (the guest template keeps its QR).
  const joinUrl = booking.guestOfBookingId || !isWebinarGeekSeat(session) ? null : appUrl(`/${URL_SEGMENT[locale]}/join/${booking.checkinCode}`);
  const fileId = joinUrl ? null : await renderCheckinQr(ctx, booking);
  const visitPage = session.kind === "event" ? null : await getPageUrl(ctx.tx, { slug: "your-visit" }, locale);
  const base = {
    title: pick(session.title, locale, "session title"),
    date: formatDateTime(session.startsAt, locale, "full"),
    url: appUrl(`/${URL_SEGMENT[locale]}/account/bookings/${booking.id}`),
    // On this deployment's own host, like `url`: the canonical origin is www.beam.be everywhere.
    ...(visitPage ? { visitUrl: appUrl(new URL(visitPage).pathname) } : {}),
  };
  let template = "booking.booking_confirmed";
  let data: Record<string, unknown> = { ...base, payAtDesk: opts.payAtDesk ?? false, ...(joinUrl ? { joinUrl } : {}) };
  if (booking.guestOfBookingId) {
    const [owner] = await ctx.tx
      .select({ firstName: persons.firstName })
      .from(bookings)
      .innerJoin(persons, eq(persons.id, bookings.personId))
      .where(eq(bookings.id, booking.guestOfBookingId));
    template = "booking.guest_invited";
    data = { ...base, ownerFirstName: owner?.firstName?.trim() || "BEAM" };
  }
  await sendTransactional(ctx, { template, personId: booking.personId, locale, data, key: opts.key ?? `booking:${booking.id}:confirmed`, attachments: fileId ? [qrAttachment(fileId)] : [] });
  return true;
}

/** Booking a session directly releases the person's waiting or offered entry (`booked_directly`). */
export async function releaseWaitlistEntryOnBooking(ctx: Ctx, sessionId: string, personId: string): Promise<void> {
  const [entry] = await ctx.tx
    .select()
    .from(waitlistEntries)
    .where(and(eq(waitlistEntries.sessionId, sessionId), eq(waitlistEntries.personId, personId), inArray(waitlistEntries.state, ["waiting", "offered"])));
  if (!entry) return;
  waitlistTransition(entry, "released", ctx.actor.kind);
  await ctx.tx
    .update(waitlistEntries)
    .set({ state: "released", endedReason: "booked_directly", updatedAt: ctx.now })
    .where(eq(waitlistEntries.id, entry.id));
  const [s] = await ctx.tx.select().from(sessions).where(eq(sessions.id, sessionId));
  await ctx.recordEvent({
    kind: "waitlist.released",
    personId,
    data: {
      session_id: sessionId,
      session_kind: s!.kind,
      event_category: s!.eventCategory,
      starts_at: s!.startsAt,
      paid_with: null,
      is_guest: false,
      guest_of_person_id: null,
      owner_person_id: personId,
      is_first_booking: false,
      is_first_visit: false,
      queue: entry.queue,
      ended_reason: "booked_directly",
    },
    ref: { type: "waitlist_entry", id: entry.id },
    dedupeKey: `waitlist:${entry.id}:released:${entry.offersCount}:${entry.rejoinCount}`,
  });
}

// ---------------------------------------------------------------------------
// bookSeats
// ---------------------------------------------------------------------------

type PlannedRow = {
  id: string;
  /** The product an order-paid row is sold as (a child's own product). */
  productId: string | null;
  ageGroup: AgeGroup | null;
  personId: string;
  paidWith: PaidWith;
  /** Credit payer for `credit` / `guest` rows. */
  payerPersonId: string;
  guestOfBookingId: string | null;
  capacityUnits: 0 | 1;
};

function assertPayable(session: SessionRow, payWith: PaidWith, productId: string | null, opts: { staff: boolean; override: boolean; reason?: string }): void {
  const fail = (field: string): never => {
    throw new ValidationError("pay_with_not_available", { [field]: "not_available" });
  };
  if ((payWith === "credit" || payWith === "guest") && !session.creditKind) fail("payWith");
  if (payWith === "order" && !productId) fail("payWith");
  if (payWith === "free") {
    const freeSession = !productId && (session.creditKind === null || session.creditCost === 0);
    if (freeSession) return;
    if (!opts.staff || !opts.override) fail("payWith");
    if (!opts.reason?.trim()) fail("reason");
  }
}

/** Customer-facing refusals (R7, R15, R64) for an `Availability.reason`. */
function refuseFor(reason: string): never {
  switch (reason) {
    case "webinar":
      throw new BookingConflictError("webinar_session");
    case "member_only":
      throw new BookingConflictError("member_only");
    case "closed":
    case "cancelled":
      throw new BookingConflictError("session_closed");
    case "past":
    case "not_open_yet":
      throw new BookingConflictError("outside_window");
    default:
      throw new SessionFullError();
  }
}

/**
 * Edge case 2: the owner's live `reserved` rows of this session whose order has this
 * `client_key` (the same submit twice). Null when there is none.
 */
async function existingCheckout(tx: Tx, sessionId: string, personId: string, clientKey: string): Promise<{ orderId: string; bookingIds: string[] } | null> {
  const [own] = await tx
    .select({ id: bookings.id, orderId: orders.id })
    .from(bookings)
    .innerJoin(orderLines, eq(orderLines.id, bookings.orderLineId))
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .where(and(eq(bookings.sessionId, sessionId), eq(bookings.personId, personId), eq(bookings.status, "reserved"), eq(orders.clientKey, clientKey)));
  if (!own) return null;
  const rows = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.status, "reserved"), or(eq(bookings.id, own.id), eq(bookings.guestOfBookingId, own.id))))
    .orderBy(sql`${bookings.guestOfBookingId} is not null`, bookings.createdAt);
  return { orderId: own.orderId, bookingIds: rows.map((r) => r.id) };
}

/** Free units of a capacity hold (R11), under the hold row lock. */
async function holdFree(tx: Tx, holdId: string, sessionId: string): Promise<number> {
  const [hold] = await tx.select().from(capacityHolds).where(and(eq(capacityHolds.id, holdId), eq(capacityHolds.sessionId, sessionId))).for("update");
  if (!hold) throw new NotFoundError("hold_not_found");
  const [used] = await tx
    .select({ n: sql<number>`coalesce(sum(${bookings.capacityUnits}), 0)::int` })
    .from(bookings)
    .where(
      and(
        eq(bookings.capacityHoldId, holdId),
        or(inArray(bookings.status, ["confirmed", "attended", "no_show"]), and(eq(bookings.status, "reserved"), gt(bookings.reservedUntil, sql`now()`))),
      ),
    );
  return hold.quantity - Number(used?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Ticket types (R2, R50-R52; booking-P8)
// ---------------------------------------------------------------------------

export type TicketTypeRow = typeof ticketTypes.$inferSelect;

/**
 * R51: a ticket type is on sale while active, from `sales_start_at` (null = from publication)
 * until `sales_end_at` (null = until the session starts). Same rule as `v_ticket_type_availability`,
 * evaluated at `now` so callers can pin the clock.
 */
export function isTicketOnSale(t: Pick<TicketTypeRow, "isActive" | "salesStartAt" | "salesEndAt">, session: Pick<SessionRow, "startsAt">, now: Date): boolean {
  if (!t.isActive) return false;
  if (t.salesStartAt && now.getTime() < t.salesStartAt.getTime()) return false;
  const end = t.salesEndAt ?? session.startsAt;
  return now.getTime() < end.getTime();
}

/** R51: live rows of a ticket type (`reserved` not yet expired, `confirmed`, `attended`, `no_show`). */
export async function ticketTypeSold(tx: DbOrTx, ticketTypeId: string, now: Date): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(bookings)
    .where(
      and(
        eq(bookings.ticketTypeId, ticketTypeId),
        or(inArray(bookings.status, ["confirmed", "attended", "no_show"]), and(eq(bookings.status, "reserved"), gt(bookings.reservedUntil, now))),
      ),
    );
  return Number(row?.n ?? 0);
}

/** The active ticket types of a session, in `sort_order`. */
export function activeTicketTypes(db: DbOrTx, sessionId: string): Promise<TicketTypeRow[]> {
  return db
    .select()
    .from(ticketTypes)
    .where(and(eq(ticketTypes.sessionId, sessionId), eq(ticketTypes.isActive, true)))
    .orderBy(ticketTypes.sortOrder, ticketTypes.createdAt);
}

/**
 * R50: before an event is published every active ticket type name is complete in all three
 * locales. Throws `validation` with `ticketTypes.<id>.name.<locale>` fields. `publishSession`
 * calls it (booking-P8 request); `upsertTicketType` applies the same rule on a published event.
 */
export async function assertTicketTypesPublishable(db: DbOrTx, sessionId: string): Promise<void> {
  const fields: Record<string, string> = {};
  for (const t of await activeTicketTypes(db, sessionId)) for (const l of missingLocales(t.name)) fields[`ticketTypes.${t.id}.name.${l}`] = "missing";
  if (Object.keys(fields).length) throw new ValidationError("missing_translation", fields);
}

/**
 * R51, R52: the ticket type of a booking, checked. An event with active ticket types needs one on
 * every booking (holds excepted: a hold seat is not sold); it must belong to the session, be on
 * sale (staff with `bookings.override` may sell outside the window), respect `is_member_only`
 * (override bypasses) and `max_per_booking` (owner plus guests); with `requires_guest_details`
 * every guest needs a first and last name. Null when the booking carries no type.
 */
async function resolveTicketType(
  tx: Tx,
  session: SessionRow,
  input: Pick<BookSeatsInput, "ticketTypeId" | "holdId" | "personId">,
  guests: GuestSeatInput[],
  opts: { staff: boolean; override: boolean; now: Date },
): Promise<TicketTypeRow | null> {
  if (!input.ticketTypeId) {
    if (session.kind === "event" && !input.holdId && (await activeTicketTypes(tx, session.id)).length > 0) {
      throw new ValidationError("ticket_type_required", { ticketTypeId: "required" });
    }
    return null;
  }
  const [tt] = await tx.select().from(ticketTypes).where(and(eq(ticketTypes.id, input.ticketTypeId), eq(ticketTypes.sessionId, session.id)));
  if (!tt || !tt.isActive) throw new BookingConflictError("not_on_sale");
  if (!isTicketOnSale(tt, session, opts.now) && !opts.override) throw new BookingConflictError("not_on_sale", { ticketTypeId: tt.id });
  if (tt.isMemberOnly && !opts.override && !(await getMembershipForPerson(tx, input.personId)).isMember) {
    throw new BookingConflictError("member_only", { ticketTypeId: tt.id });
  }
  if (1 + guests.length > tt.maxPerBooking) throw new ValidationError("too_many_tickets", { guests: `max_per_booking:${tt.maxPerBooking}` });
  if (tt.requiresGuestDetails) {
    const fields: Record<string, string> = {};
    guests.forEach((g, i) => {
      if (!g.firstName?.trim()) fields[`guests.${i}.firstName`] = "required";
      if (!g.lastName?.trim()) fields[`guests.${i}.lastName`] = "required";
    });
    if (Object.keys(fields).length) throw new ValidationError("guest_details_required", fields);
  }
  return tt;
}

/** At most this many sessions in one booking (owner decision: several sessions, one payment). */
export const MAX_SESSIONS_PER_BOOKING = 6;
/** At most this many of one booking extra. */
export const MAX_EXTRA_QUANTITY = 10;

/** One session's seats: checked, inserted and paid with credits; the order comes after (R18). */
type PreparedSeats = {
  session: SessionRow;
  rows: PlannedRow[];
  inserted: BookingRow[];
  /** The owner's seat waits for the credits of the package bought in this order. */
  pkgSeat: boolean;
  ticket: TicketTypeRow | null;
  locale: Locale;
};

/**
 * Books the owner and guests (R8-R19, R54-R56, R62, R62b, R63) on `sessionId` and (owner
 * decision) the same party on `moreSessionIds`, with `extras` as extra lines, all in one order.
 * Runs in the caller's transaction.
 */
/** The answers to an event's questions on the owner's seat; a customer must answer the required ones. */
async function storeAnswers(tx: Tx, session: SessionRow, seat: BookingRow | undefined, input: BookSeatsInput): Promise<void> {
  const questions = session.kind === "event" ? session.registrationQuestions : [];
  if (!questions.length || !seat) return;
  const { answers, missing } = checkRegistrationAnswers(questions, input.answers ?? {});
  if (missing.length && input.by === "customer") throw new ValidationError("answers_required", Object.fromEntries(missing.map((k) => [`answers.${k}`, "required"])));
  if (!Object.keys(answers).length) return;
  await tx.update(bookings).set({ registrationAnswers: answers }).where(eq(bookings.id, seat.id));
  seat.registrationAnswers = answers;
}

export async function bookSeats(tx: Tx, ctx: Ctx, input: BookSeatsInput): Promise<BookResult> {
  const more = input.moreSessionIds ?? [];
  const sessionIds = [input.sessionId, ...more];
  if (new Set(sessionIds).size !== sessionIds.length) throw new ValidationError("duplicate_session", { sessionIds: "duplicate" });
  if (sessionIds.length > MAX_SESSIONS_PER_BOOKING) throw new ValidationError("too_many_sessions", { sessionIds: "too_many" });
  // R10 for several sessions: every row lock first, in id order, so two bookings of the same
  // sessions never wait on each other (the order hooks lock in the same order).
  const locked = new Map<string, SessionRow>();
  if (more.length) for (const id of [...sessionIds].sort()) locked.set(id, await lockSession(tx, id));
  // R13: a bed is shared only on nights; on a day session of the same booking each takes a seat.
  const guestsFor = (kind: string | undefined) => (more.length ? (input.guests ?? []).map((g) => ({ ...g, sharesBed: kind === "night" ? g.sharesBed : false })) : input.guests);

  const first = await prepareSeats(tx, ctx, { ...input, guests: guestsFor(locked.get(input.sessionId)?.kind) });
  if ("repeat" in first) return first.repeat;
  await storeAnswers(tx, first.session, first.inserted[0], input);
  const parts: PreparedSeats[] = [first];
  const pkg = input.buyPackageProductId ? await packageForSeat(tx, first.session, input) : null;
  let packageUnits = pkg ? first.session.creditCost : 0;
  for (const sessionId of more) {
    const session = locked.get(sessionId)!;
    // A package bought now pays every session of its kind (one credit each, R17); a session of
    // the other kind is paid by order (day and night are never mixed).
    const fits = !!pkg && session.creditKind === pkg.creditKind;
    if (fits) packageUnits += session.creditCost;
    // The companions are the persons of the first session's rows, never created twice.
    const guests = (guestsFor(session.kind) ?? []).map((g, i) => ({ ...g, personId: first.rows[i + 1]!.personId }));
    const part = await prepareSeats(tx, ctx, {
      ...input,
      sessionId,
      guests,
      ticketTypeId: undefined,
      holdId: undefined,
      ...(pkg && !fits ? { payWith: "order" as const, buyPackageProductId: undefined } : {}),
    });
    if ("repeat" in part) return part.repeat;
    parts.push(part);
  }
  if (pkg && packageUnits > pkg.creditUnits) throw new ValidationError("package_too_small", { buyPackageProductId: "too_small" });
  const extras = await bookingExtras(tx, input.extras ?? [], parts.map((p) => p.session.kind));

  const staff = input.by === "staff";
  const locale = first.locale;
  const pkgSeats = parts.filter((p) => p.pkgSeat).map((p) => p.inserted[0]!);
  const orderRows = parts.flatMap((p) => p.inserted.filter((b) => b.paidWith === "order"));
  // R18: one quantity-1 item per order-paid seat, in row order (after the package line, if any),
  // then the extras. A companion's seat is priced without the owner's member prices (owner decision).
  const seatItems = parts.flatMap((p) => {
    const productOf = new Map(p.rows.map((r) => [r.id, r.productId]));
    return p.inserted
      .filter((b) => b.paidWith === "order")
      .map((b) => ({
        productId: productOf.get(b.id)!,
        quantity: 1,
        sessionId: p.session.id,
        bookingIds: [b.id],
        // R51: a ticket line carries its type, so commerce groups the order's tickets (`groupTicketTypes`).
        ...(p.ticket ? { ticketTypeId: p.ticket.id } : {}),
        ...(b.guestOfBookingId && !b.ageGroup ? { guestSeat: true } : {}),
      }));
  });
  let orderId: string | null = null;
  // Rows commerce confirmed inside createOrder (rule 24: euro credit or a promo covers the total).
  const settled = new Set<string>();
  if (seatItems.length || pkg || extras.length) {
    const useEuroCredit = input.guest || pkg ? false : input.useEuroCredit;
    const order = await createOrder(tx, ctx, {
      personId: input.personId,
      // Edge case 23: a site guest's order is priced as the public's.
      ...(input.guest ? { pricingPersonId: null } : {}),
      channel: staff ? "admin" : input.guest ? "site" : "portal",
      items: [...(pkg ? [{ productId: pkg.id, quantity: 1 }] : []), ...seatItems, ...extras],
      promoCode: input.promoCode ?? null,
      clientKey: input.clientKey,
      locale,
      ...(useEuroCredit !== undefined ? { useEuroCredit } : {}),
      ...(input.payAtDesk ? { expiresAt: first.session.endsAt } : {}),
      ...(input.requirePromo ? { requirePromo: true } : {}),
      ...(input.utm ? { utm: input.utm } : {}),
    });
    const all = parts.flatMap((p) => p.inserted);
    if (order.status === "paid") {
      // `confirmBookingsForOrder` already ran in this transaction: it set the lines, confirmed the
      // rows and recorded `booking.confirmed` with its email. Nothing is left to pay or link.
      const fresh = orderRows.length ? await tx.select().from(bookings).where(inArray(bookings.id, orderRows.map((b) => b.id))) : [];
      for (const b of all) {
        const f = fresh.find((x) => x.id === b.id);
        if (f && f.status === "confirmed") {
          Object.assign(b, f);
          settled.add(b.id);
        }
      }
      // Nothing due for a package (a full promotion): its credits exist now, so each seat takes one.
      for (const p of parts.filter((x) => x.pkgSeat)) {
        const seat = p.inserted[0]!;
        if (await confirmPackageSeat(tx, ctx, seat, p.session)) {
          Object.assign(seat, (await tx.select().from(bookings).where(eq(bookings.id, seat.id)))[0]);
          settled.add(seat.id);
        }
      }
    } else {
      orderId = order.orderId;
      const from = pkg ? 1 : 0;
      const linked = await linkOrderLines(tx, [...pkgSeats, ...orderRows], [...pkgSeats.map(() => order.lineIds[0]!), ...order.lineIds.slice(from, from + orderRows.length)]);
      for (const b of all) {
        const l = linked.find((x) => x.id === b.id);
        if (l) Object.assign(b, { orderLineId: l.orderLineId, reservedUntil: l.reservedUntil });
      }
    }
  }

  // R61 facts, R58 guest facts on the owner's timeline, R59 emails, waitlist release.
  for (const p of parts) {
    const s = p.session;
    const factSession = { kind: s.kind, eventCategory: s.eventCategory, startsAt: s.startsAt, partnerCompanyId: s.partnerCompanyId };
    for (const b of p.inserted) {
      if (!settled.has(b.id)) await recordBookingFact(ctx, b.status === "reserved" ? "booking.reserved" : "booking.confirmed", b, { session: factSession, by: input.by });
      if (b.guestOfBookingId) await recordBookingFact(ctx, "booking.guest_added", b, { session: factSession, by: input.by, subjectPersonId: input.personId });
    }
    if (input.sendEmail !== false) {
      for (const b of p.inserted) {
        if (settled.has(b.id)) continue;
        if (b.status === "confirmed") await sendConfirmationEmail(ctx, b, s);
        else if (b.isPayAtDesk && b.guestOfBookingId === null) await sendConfirmationEmail(ctx, b, s, { payAtDesk: true });
      }
    }
    for (const b of p.inserted) await releaseWaitlistEntryOnBooking(ctx, s.id, b.personId);
  }

  const bookingIds = parts.flatMap((p) => p.inserted.map((b) => b.id));
  if (!orderId) return { kind: "confirmed", bookingIds };
  return { kind: "checkout", bookingIds, orderId, redirectTo: checkoutPath(orderId, locale, input) };
}

/**
 * Owner decision: the booking extras of an order, checked: active `item` products marked
 * `is_booking_extra`, offered with at least one of the booked session kinds (none listed = all),
 * 1 to `MAX_EXTRA_QUANTITY` each. Prices come from the order's quote.
 */
async function bookingExtras(tx: Tx, extras: NonNullable<BookSeatsInput["extras"]>, kinds: string[]): Promise<Array<{ productId: string; quantity: number }>> {
  const wanted = extras.filter((e) => e.quantity > 0);
  if (!wanted.length) return [];
  if (new Set(wanted.map((e) => e.productId)).size !== wanted.length) throw new ValidationError("extra_not_available", { extras: "duplicate" });
  const rows = await tx
    .select({ id: products.id, kinds: products.bookingExtraKinds })
    .from(products)
    .where(and(inArray(products.id, wanted.map((e) => e.productId)), eq(products.isBookingExtra, true), eq(products.isActive, true), eq(products.kind, "item")));
  const fields: Record<string, string> = {};
  wanted.forEach((e, i) => {
    const p = rows.find((r) => r.id === e.productId);
    if (!p || (p.kinds.length > 0 && !p.kinds.some((k) => kinds.includes(k)))) fields[`extras.${i}.productId`] = "not_available";
    else if (!Number.isInteger(e.quantity) || e.quantity > MAX_EXTRA_QUANTITY) fields[`extras.${i}.quantity`] = "too_many";
  });
  if (Object.keys(fields).length) throw new ValidationError("extra_not_available", fields);
  return wanted.map((e) => ({ productId: e.productId, quantity: e.quantity }));
}

/** One session of `bookSeats`: the checks under the session lock, the rows, terms and credits (R8-R17, R48, R62, R62b). */
async function prepareSeats(tx: Tx, ctx: Ctx, input: BookSeatsInput): Promise<PreparedSeats | { repeat: BookResult }> {
  const staff = input.by === "staff";
  if (staff && ctx.actor.kind !== "staff") throw new ValidationError("staff_booking_needs_staff_actor");
  const override = staff && actorHasPermission(ctx.actor, "bookings.override");
  const session = await lockSession(tx, input.sessionId);
  const rules: BookingRules = await getSetting(tx, "booking_rules");
  const guests = input.guests ?? [];

  if (session.webinarId) throw new BookingConflictError("webinar_session");
  if (session.status === "cancelled") throw new BookingConflictError("session_closed");
  if (staff && session.endsAt.getTime() <= ctx.now.getTime()) throw new BookingConflictError("outside_window");
  if (guests.length > rules.max_guests_per_booking) throw new ValidationError("too_many_guests", { guests: "too_many" });
  if (input.overCapacity && !override) throw new BookingConflictError("session_full");
  if (input.payAtDesk && (!staff || input.payWith !== "order" || !rules.pay_at_desk.enabled || !rules.pay_at_desk.kinds.includes(session.kind))) {
    throw new ValidationError("pay_at_desk_not_available", { payAtDesk: "not_available" });
  }
  if (input.payWith === "guest" && !input.grantOwnerPersonId) throw new ValidationError("grant_owner_required", { grantOwnerPersonId: "required" });
  // A customer pays only from their own grants (credits rule 17's owner guest use): credits checks no
  // package_shares row or owner consent on that branch, so a foreign owner is refused here. Staff are
  // trusted (`bookings.write`). R2 named sharing will take credits' rule-18 branch instead.
  if (!staff && input.grantOwnerPersonId && input.grantOwnerPersonId !== input.personId) throw new BookingConflictError("sharing_not_allowed");

  // R13: shared beds only on nights, at most `max_shared_bed_guests_per_booking`.
  const sharers = guests.filter((g) => g.sharesBed).length;
  if (sharers > 0 && (session.kind !== "night" || sharers > rules.max_shared_bed_guests_per_booking)) throw new BookingConflictError("shared_bed_limit");

  // A site guest pays by order (or buys a package for the seat); credits need a signed-in owner.
  if (input.guest && (staff || (input.payWith !== "order" && !(input.payWith === "credit" && input.buyPackageProductId)))) {
    throw new ValidationError("pay_with_not_available", { payWith: "not_available" });
  }
  const pkg = input.buyPackageProductId ? await packageForSeat(tx, session, input) : null;
  // Children (owner's review 1.1, 1.2): guest rows of a paying adult, on the sessions that take them.
  const childProducts = await childProductsFor(tx, session, input, guests);

  // R51, R52 (booking-P8): ticket type checks under the session lock.
  const ticket = await resolveTicketType(tx, session, input, guests, { staff, override, now: ctx.now });
  const productId = ticket ? ticket.productId : session.productId;
  const payOpts = { staff, override, reason: input.reason };
  assertPayable(session, input.payWith, productId, payOpts);
  for (const g of guests) if (!g.ageGroup) assertPayable(session, g.payWith, productId, payOpts);

  const [owner] = await tx.select({ id: persons.id, locale: persons.locale }).from(persons).where(eq(persons.id, input.personId));
  if (!owner) throw new NotFoundError("person_not_found");
  const locale = input.locale ?? owner.locale;

  // Edge case 2: a double submit of a paid booking returns the existing checkout.
  const repeat = await existingCheckout(tx, session.id, input.personId, input.clientKey);
  if (repeat) return { repeat: { kind: "checkout", bookingIds: repeat.bookingIds, orderId: repeat.orderId, redirectTo: checkoutPath(repeat.orderId, locale, input) } };

  // R15 member-only (staff with override may bypass) and the customer gate (R7). A guest proves
  // nobody by typing an email, so they book as the public.
  const viewer: AvailabilityViewer = input.guest ? { status: "anonymous", isMember: false } : await viewerFor(tx, session, input.personId);
  if (session.isMemberOnly && !viewer.isMember && !override) throw new BookingConflictError("member_only");
  const availability = await readAvailabilityRow(tx, session);
  const computed = computeAvailability(availability, viewer, ctx.now, rules);
  if (!staff && computed.reason === "not_open_yet" && computed.opensAt && computed.phase !== "none") {
    // R22, R24: the seats left are not for this person yet (lead seats in the lead window, or
    // released seats for customers first); the page shows "Opens for you on ..." and the queue.
    throw new SessionFullError({ opensAt: computed.opensAt.toISOString(), phase: computed.phase, queue: computed.queue });
  }
  if (!staff && computed.reason !== "ok" && computed.reason !== "full") refuseFor(computed.reason);

  // R62b, then the rows (ids first so terms and credits can reference the owner row).
  await ensureHealthAndContact(tx, ctx, { personId: input.personId, kind: session.kind, emergencyContact: input.emergencyContact, by: input.by });
  const ownerId = randomUUID();
  const rows: PlannedRow[] = [
    {
      id: ownerId,
      personId: input.personId,
      paidWith: input.payWith,
      payerPersonId: input.payWith === "guest" ? input.grantOwnerPersonId! : input.personId,
      guestOfBookingId: null,
      capacityUnits: 1,
      productId,
      ageGroup: null,
    },
  ];
  for (const g of guests) {
    const acquisition = { source: "guest" as const, referrer_person_id: input.personId };
    const email = g.email?.trim();
    const personId =
      g.personId ??
      (email
        ? (await findOrCreatePersonByEmail(tx, ctx, { email, firstName: g.firstName, lastName: g.lastName, locale, acquisition })).personId
        : (await createPersonWithoutEmail(tx, ctx, { firstName: g.firstName, lastName: g.lastName, locale, acquisition })).personId);
    rows.push({
      id: randomUUID(),
      personId,
      paidWith: g.payWith,
      payerPersonId: input.grantOwnerPersonId ?? input.personId,
      guestOfBookingId: ownerId,
      // Children take a seat like any guest; only an adult may share a bed (R13).
      capacityUnits: g.sharesBed && !g.ageGroup ? 0 : 1,
      productId: g.ageGroup ? childProducts![g.ageGroup] : productId,
      ageGroup: g.ageGroup ?? null,
    });
  }

  // R14: one live booking per person and session (also within this request).
  const attendeeIds = rows.map((r) => r.personId);
  if (new Set(attendeeIds).size !== attendeeIds.length) throw new AlreadyBookedError({ reason: "duplicate_in_request" });
  const existing = await tx
    .select({ personId: bookings.personId })
    .from(bookings)
    .where(and(eq(bookings.sessionId, session.id), inArray(bookings.personId, attendeeIds), inArray(bookings.status, [...LIVE_STATUSES])));
  if (existing.length) throw new AlreadyBookedError({ personIds: existing.map((e) => e.personId) });

  // R9-R12: capacity (or the hold) for every unit.
  const units = rows.reduce((n, r) => n + r.capacityUnits, 0);
  let isOverCapacity = false;
  if (input.holdId) {
    if (!staff) throw new ValidationError("hold_needs_staff", { holdId: "not_allowed" });
    if ((await holdFree(tx, input.holdId, session.id)) < units) throw new SessionFullError({ holdId: input.holdId });
  } else {
    const free = staff ? Math.max(0, availability.availableTotal) : computed.bookable;
    // R23: a lead seat is for the lead only; guests of a lead booking need general seats.
    const guestUnits = units - rows[0]!.capacityUnits;
    if (!staff && computed.useLeadSeat && guestUnits > Math.max(0, availability.availableGeneral)) {
      throw new SessionFullError({ free: availability.availableGeneral, needed: guestUnits, pool: "general" });
    }
    if (free < units) {
      if (!(override && input.overCapacity)) throw new SessionFullError({ free, needed: units });
      isOverCapacity = true;
    }
  }
  // R51: the ticket type's own capacity (the session capacity above stays the hard limit).
  if (ticket && ticket.capacity !== null) {
    const left = ticket.capacity - (await ticketTypeSold(tx, ticket.id, ctx.now));
    if (left < rows.length) {
      if (!(override && input.overCapacity)) throw new SessionFullError({ ticketTypeId: ticket.id, free: Math.max(0, left), needed: rows.length });
      isOverCapacity = true;
    }
  }

  // R48: a direct lead-seat booking runs the duplicate check; a suspicious one is refused and the
  // person goes on the lead queue, flagged, for staff review.
  if (!staff && computed.useLeadSeat && !input.holdId) {
    const entryId = randomUUID();
    const found = await leadSeatSignals(tx, ctx, session.id, input.personId, entryId);
    if (found.signals.length) {
      await flagLeadSeatAttempt(ctx, session, input.personId, { entryId, ...found });
      throw new NeedsReviewError({ queue: "lead" });
    }
  }

  if (!staff) await ensureTermsAccepted(tx, ctx, input.personId, input.acceptTerms, { type: "booking", id: ownerId });

  // Insert: order rows `reserved` first (R18), every other row `confirmed` (R17).
  const reservedUntil = input.payAtDesk ? session.endsAt : new Date(ctx.now.getTime() + PROVISIONAL_RESERVATION_MS);
  const bookedByUserId = ctx.actor.kind === "staff" ? ctx.actor.userId : null;
  const inserted: BookingRow[] = [];
  try {
    for (const r of rows) {
      // A seat paid with a package bought in this order waits for the payment like an order seat.
      const status = r.paidWith === "order" || (pkg && r.id === ownerId) ? "reserved" : "confirmed";
      bookingTransition(null, status, staff ? "staff" : ctx.actor.kind === "system" ? "system" : ctx.actor.kind === "public" ? "public" : "customer");
      const [row] = await tx
        .insert(bookings)
        .values({
          id: r.id,
          sessionId: session.id,
          personId: r.personId,
          status,
          paidWith: r.paidWith,
          guestOfBookingId: r.guestOfBookingId,
          capacityUnits: r.capacityUnits,
          ticketTypeId: input.ticketTypeId ?? null,
          ageGroup: r.ageGroup,
          capacityHoldId: input.holdId ?? null,
          usedLeadSeat: r.guestOfBookingId === null && computed.useLeadSeat,
          isOverCapacity,
          isPayAtDesk: !!input.payAtDesk && r.paidWith === "order",
          bookedByUserId,
          bookedByPersonId: r.guestOfBookingId || !staff ? input.personId : null,
          source: input.source,
          reservedUntil: status === "reserved" ? reservedUntil : null,
          notes: staff && input.reason?.trim() ? input.reason.trim() : null,
        })
        .returning();
      inserted.push(row!);
    }
  } catch (error) {
    if (isUniqueViolation(error)) throw new AlreadyBookedError();
    throw error;
  }

  // R17, R55: one consume per credit-paid row.
  if (session.creditKind && session.creditCost > 0) {
    for (const r of rows) {
      if (r.paidWith !== "credit" && r.paidWith !== "guest") continue;
      if (pkg && r.id === ownerId) continue; // consumed from the new package once paid (confirmPackageSeat)
      try {
        await consumeCredits(tx, ctx, {
          personId: r.payerPersonId,
          beneficiaryPersonId: r.personId,
          kind: session.creditKind,
          units: session.creditCost,
          ref: { type: "booking", id: r.id },
          validAt: session.startsAt,
        });
      } catch (error) {
        throw mapCreditError(error);
      }
    }
  }

  return { session, rows, inserted, pkgSeat: !!pkg, ticket, locale };
}

/** The page that pays a booking's order: the POS for staff, the public pay page for a site guest, else the portal. */
function checkoutPath(orderId: string, locale: Locale, input: Pick<BookSeatsInput, "by" | "guest">): string {
  if (input.by === "staff") return `/admin/pos?order=${orderId}`;
  return input.guest ? `/${URL_SEGMENT[locale]}/checkout/pay/${orderId}` : `/${URL_SEGMENT[locale]}/account/checkout/${orderId}`;
}

/**
 * Owner's review 3: the package bought in the booking flow must be an active package of the
 * session's credit kind (day packages for day sessions, night for nights; never mixed) with
 * enough units for the seat.
 */
async function packageForSeat(
  tx: Tx,
  session: SessionRow,
  input: Pick<BookSeatsInput, "payWith" | "buyPackageProductId">,
): Promise<{ id: string; creditKind: string; creditUnits: number }> {
  if (input.payWith !== "credit") throw new ValidationError("pay_with_not_available", { payWith: "not_available" });
  const [p] = await tx
    .select({ id: products.id, kind: products.kind, isActive: products.isActive, creditKind: products.creditKind, creditUnits: products.creditUnits })
    .from(products)
    .where(eq(products.id, input.buyPackageProductId!));
  const fits = !!p && p.kind === "package" && p.isActive && !!session.creditKind && p.creditKind === session.creditKind && (p.creditUnits ?? 0) >= session.creditCost;
  if (!fits) throw new ValidationError("package_not_for_session", { buyPackageProductId: "not_for_session" });
  return { id: p.id, creditKind: p.creditKind!, creditUnits: p.creditUnits! };
}

/**
 * Owner's review 1.1, 1.2: children come as guests of a paying adult, only on sessions that take
 * them (`childrenAllowed`), each paid by order as the session kind's child (free) or youth (half
 * price) product. Null when the booking has no children.
 */
async function childProductsFor(tx: Tx, session: SessionRow, input: Pick<BookSeatsInput, "payWith">, guests: GuestSeatInput[]): Promise<Record<AgeGroup, string> | null> {
  const children = guests.filter((g) => g.ageGroup);
  if (!children.length) return null;
  if (!childrenAllowed(session)) throw new BookingConflictError("children_not_allowed");
  if (input.payWith === "free") throw new BookingConflictError("children_need_paying_adult");
  if (children.some((c) => c.payWith !== "order")) throw new ValidationError("child_pays_by_order", { guests: "child_pays_by_order" });
  const skus = CHILD_PRODUCT_SKUS[session.kind as "day" | "night"];
  const found = await tx
    .select({ id: products.id, sku: products.sku })
    .from(products)
    .where(and(inArray(products.sku, [skus.child, skus.youth]), eq(products.isActive, true)));
  const idOf = (sku: string) => found.find((p) => p.sku === sku)?.id;
  const out = { child: idOf(skus.child), youth: idOf(skus.youth) };
  if (children.some((c) => !out[c.ageGroup!])) throw new BookingConflictError("children_not_available");
  return out as Record<AgeGroup, string>;
}

/**
 * R55 "{n} guest uses left this month" at booking time: whether the owner's package can pay for a
 * guest on this session now, through `credits.checkCredits` with a stand-in guest (no row is
 * written). `usesLeft` is credits' `getGuestUsesLeft` for the Brussels month of `now` (the month
 * `consumeCredits` counts in); `reason` is credits' refusal (`guest_limit`, `not_shareable`,
 * `insufficient`). Null when the session cannot be paid with credits.
 */
export async function guestUseState(
  db: DbOrTx,
  ownerPersonId: string,
  session: Pick<SessionRow, "creditKind" | "creditCost" | "startsAt">,
  now: Date = new Date(),
): Promise<{ allowed: boolean; usesLeft: number | null; reason: string | null } | null> {
  if (!session.creditKind || session.creditCost <= 0) return null;
  const r = await checkCredits(db, { personId: ownerPersonId, beneficiaryPersonId: randomUUID(), kind: session.creditKind, units: session.creditCost, validAt: session.startsAt });
  if (!r.ok) return { allowed: false, usesLeft: 0, reason: r.reason };
  // `checkCredits` decides (it mirrors the consume); the count is the line the form shows.
  return { allowed: true, usesLeft: await getGuestUsesLeft(db, { personId: ownerPersonId, kind: session.creditKind, at: now }), reason: null };
}

/** The ticket types tab (booking spec 5.1, R2): every type of a session with its live sold count, in order. */
export async function listTicketTypesWithSold(db: DbOrTx, sessionId: string, now: Date = new Date()): Promise<Array<TicketTypeRow & { sold: number }>> {
  const rows = await db.select().from(ticketTypes).where(eq(ticketTypes.sessionId, sessionId)).orderBy(ticketTypes.sortOrder, ticketTypes.createdAt);
  const out: Array<TicketTypeRow & { sold: number }> = [];
  for (const r of rows) out.push({ ...r, sold: await ticketTypeSold(db, r.id, now) });
  return out;
}

/** R51: why a ticket type can or cannot be picked now (`on_sale` is the only bookable state). */
export type TicketTypeState = "on_sale" | "not_yet" | "not_on_sale" | "sold_out" | "members_only";

export type TicketTypeOffer = {
  id: string;
  name: TicketTypeRow["name"];
  productId: string;
  capacity: number | null;
  /** Tickets left of this type (null = only the session capacity limits it). */
  left: number | null;
  maxPerBooking: number;
  requiresGuestDetails: boolean;
  isMemberOnly: boolean;
  salesStartAt: Date | null;
  state: TicketTypeState;
};

/**
 * R51 (booking-P8 request): the active ticket types of a session as a booking form offers them,
 * in order, each with its live count and its state for `personId` (null = staff: `members_only`
 * applies only to customers who are not members). Empty when the session has no ticket types.
 */
export async function ticketTypeOffers(
  db: DbOrTx,
  session: Pick<SessionRow, "id" | "startsAt">,
  personId: string | null,
  now: Date = new Date(),
): Promise<TicketTypeOffer[]> {
  const rows = await activeTicketTypes(db, session.id);
  if (rows.length === 0) return [];
  const isMember = personId && rows.some((t) => t.isMemberOnly) ? (await getMembershipForPerson(db, personId)).isMember : false;
  const out: TicketTypeOffer[] = [];
  for (const t of rows) {
    const left = t.capacity === null ? null : Math.max(0, t.capacity - (await ticketTypeSold(db, t.id, now)));
    let state: TicketTypeState = "on_sale";
    if (!isTicketOnSale(t, session, now)) state = t.salesStartAt && now.getTime() < t.salesStartAt.getTime() ? "not_yet" : "not_on_sale";
    else if (personId && t.isMemberOnly && !isMember) state = "members_only";
    else if (left !== null && left <= 0) state = "sold_out";
    out.push({
      id: t.id,
      name: t.name,
      productId: t.productId,
      capacity: t.capacity,
      left,
      maxPerBooking: t.maxPerBooking,
      requiresGuestDetails: t.requiresGuestDetails,
      isMemberOnly: t.isMemberOnly,
      salesStartAt: t.salesStartAt,
      state,
    });
  }
  return out;
}
