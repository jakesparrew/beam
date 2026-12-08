/**
 * booking api, area `events`: what platform's Claude connector reads about sessions and events, and
 * the content of an event that is not published yet. Nothing here books, moves or cancels, opens an
 * event to the public or touches a price, a ticket or a credit. No result holds a person or the
 * internal notes.
 */
import type { DbOrTx } from "@beam/db";
import { files, sessions } from "@beam/db/schema";
import { BookingConflictError, brusselsDate, localDateTimeToUtc, type EventCategory, type SessionKind } from "@beam/core/booking";
import type { LocalizedText } from "@beam/core/i18n";
import { and, ConflictError, eq, sql, ValidationError, type Ctx } from "@/lib/ctx";

/*
 * `../queries/schedule` and `../server/book` are loaded on use: they import forms, commerce and
 * credits, whose import graphs reach booking's api.
 */

export type SessionOverview = {
  id: string;
  kind: SessionKind;
  eventCategory: string | null;
  title: LocalizedText;
  startsAt: Date;
  endsAt: Date;
  status: "open" | "closed" | "cancelled";
  isPublished: boolean;
  location: string | null;
  capacity: number;
  booked: number;
  /** Places kept by staff (hosts, speakers, partners). */
  held: number;
  available: number;
};

/** The sessions and events that start in `[from, to)`, in order of time. */
export async function listSessionOverviews(db: DbOrTx, input: { from: Date; to: Date; kind?: SessionKind | undefined }): Promise<SessionOverview[]> {
  const { listSessionsInRange } = await import("../queries/schedule");
  const rows = await listSessionsInRange(db, { from: input.from, to: input.to, ...(input.kind ? { kind: input.kind } : {}) });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    eventCategory: r.eventCategory,
    title: r.title,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    status: r.status,
    isPublished: r.publishedAt !== null,
    location: r.location,
    capacity: r.capacity,
    booked: r.booked,
    held: r.held,
    available: r.availableTotal,
  }));
}

export type SessionContent = Omit<SessionOverview, "isPublished"> & {
  publishedAt: Date | null;
  description: LocalizedText | null;
  imageFileId: string | null;
  isMemberOnly: boolean;
  /** False: free once it is published, unless staff set a price. */
  hasPrice: boolean;
  /** True while `updateEventDraft` accepts it. */
  isEditableDraft: boolean;
};

export async function getSessionContent(db: DbOrTx, sessionId: string): Promise<SessionContent | null> {
  const [s] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
  if (!s) return null;
  const { readAvailabilityRow } = await import("../server/book");
  const a = await readAvailabilityRow(db, s);
  return {
    id: s.id,
    kind: s.kind,
    eventCategory: s.eventCategory,
    title: s.title,
    description: s.description,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    status: s.status,
    publishedAt: s.publishedAt,
    location: s.location,
    imageFileId: s.imageFileId,
    isMemberOnly: s.isMemberOnly,
    hasPrice: s.productId !== null,
    capacity: a.capacity,
    booked: a.booked,
    held: a.held,
    available: a.availableTotal,
    isEditableDraft: isEventDraft(s) && a.booked + a.held + a.liveOffers + a.waiting === 0,
  };
}

/** The categories a draft may have: a partner event needs its company, which staff choose. */
export type DraftEventCategory = Exclude<EventCategory, "partner_event">;

export type EventDraftPatch = {
  title?: LocalizedText | undefined;
  description?: LocalizedText | undefined;
  eventCategory?: DraftEventCategory | undefined;
  /** Brussels wall clock, `YYYY-MM-DDTHH:mm`. */
  startsAt?: string | undefined;
  endsAt?: string | undefined;
  capacitySeats?: number | undefined;
  location?: string | undefined;
  /** A public image of the media library. */
  imageFileId?: string | undefined;
};

const isEventDraft = (s: typeof sessions.$inferSelect): boolean => s.kind === "event" && s.publishedAt === null && s.status !== "cancelled" && s.webinarId === null && s.templateId === null;

/** The instant of a Brussels wall-clock time; a date that does not exist (31 February) is refused, not shifted. */
function instant(local: string, field: string): Date {
  const at = localDateTimeToUtc(local);
  if (Number.isNaN(at.getTime()) || brusselsDate(at) !== local.slice(0, 10)) throw new ValidationError("validation", { [field]: "invalid_date" });
  return at;
}

async function assertImage(db: DbOrTx, fileId: string | undefined): Promise<void> {
  if (!fileId) return;
  const [file] = await db.select({ id: files.id }).from(files).where(and(eq(files.id, fileId), eq(files.kind, "image"), eq(files.isPublic, true)));
  if (!file) throw new ValidationError("unknown_image", { imageFileId: "unknown_image" });
}

async function overlaps(db: DbOrTx, s: typeof sessions.$inferSelect): Promise<string[]> {
  const { locationOverlaps } = await import("../queries/schedule");
  return locationOverlaps(db, s.location, [{ startsAt: s.startsAt, endsAt: s.endsAt }], { excludeSessionIds: [s.id] });
}

export type EventDraftReport = { sessionId: string; hasPrice: boolean; overlappingSessionIds: string[] };

/** A new event without a publication date: it is on no page and cannot be booked until a staff member publishes it. */
export async function createEventDraft(
  ctx: Ctx,
  input: EventDraftPatch & { title: LocalizedText; eventCategory: DraftEventCategory; startsAt: string; endsAt: string; capacitySeats: number },
): Promise<EventDraftReport> {
  ctx.require("bookings.override");
  await assertImage(ctx.tx, input.imageFileId);
  const startsAt = instant(input.startsAt, "startsAt");
  const endsAt = instant(input.endsAt, "endsAt");
  if (endsAt <= startsAt) throw new ValidationError("validation", { endsAt: "after_start" });
  const [row] = await ctx.tx
    .insert(sessions)
    .values({
      kind: "event",
      eventCategory: input.eventCategory,
      title: input.title,
      description: input.description ?? null,
      startsAt,
      endsAt,
      capacitySeats: input.capacitySeats,
      location: input.location || null,
      imageFileId: input.imageFileId ?? null,
      // R50: a member event is for members unless staff say otherwise.
      isMemberOnly: input.eventCategory === "member_event",
      publishedAt: null,
      hasManualChanges: true,
    })
    .returning();
  await ctx.audit({ action: "booking.create_session", entityType: "session", entityId: row!.id, newValue: input });
  return { sessionId: row!.id, hasPrice: false, overlappingSessionIds: await overlaps(ctx.tx, row!) };
}

/** Changes what is given of an event nobody can see yet. Published, cancelled, booked or held ones, webinars and scheduled sessions are refused. */
export async function updateEventDraft(ctx: Ctx, input: EventDraftPatch & { sessionId: string }): Promise<EventDraftReport> {
  ctx.require("bookings.override");
  const { lockSession, readAvailabilityRow } = await import("../server/book");
  const current = await lockSession(ctx.tx, input.sessionId);
  if (!isEventDraft(current)) throw new ConflictError("event_not_draft");
  const a = await readAvailabilityRow(ctx.tx, current);
  if (a.booked + a.held + a.liveOffers + a.waiting > 0) throw new ConflictError("event_not_draft");
  await assertImage(ctx.tx, input.imageFileId);
  const startsAt = input.startsAt ? instant(input.startsAt, "startsAt") : current.startsAt;
  // A start that moves without an end keeps the length, as the form does.
  const endsAt = input.endsAt ? instant(input.endsAt, "endsAt") : new Date(startsAt.getTime() + (current.endsAt.getTime() - current.startsAt.getTime()));
  if (endsAt <= startsAt) throw new ValidationError("validation", { endsAt: "after_start" });
  if (input.capacitySeats !== undefined && input.capacitySeats < current.leadReservedSeats) throw new BookingConflictError("capacity_below_bookings", { capacity: input.capacitySeats, leadReservedSeats: current.leadReservedSeats });
  const [row] = await ctx.tx
    .update(sessions)
    .set({
      title: { ...current.title, ...input.title },
      description: input.description ? { ...current.description, ...input.description } : current.description,
      eventCategory: input.eventCategory ?? current.eventCategory,
      isMemberOnly: current.isMemberOnly || input.eventCategory === "member_event",
      startsAt,
      endsAt,
      capacitySeats: input.capacitySeats ?? current.capacitySeats,
      location: input.location === undefined ? current.location : input.location || null,
      imageFileId: input.imageFileId ?? current.imageFileId,
      hasManualChanges: true,
      updatedAt: sql`now()`,
    })
    .where(eq(sessions.id, current.id))
    .returning();
  const { sessionId, ...changes } = input;
  await ctx.audit({ action: "booking.update_session", entityType: "session", entityId: sessionId, newValue: changes });
  return { sessionId, hasPrice: row!.productId !== null, overlappingSessionIds: await overlaps(ctx.tx, row!) };
}
