/**
 * "BEAM content" of the block editor (owner's review: "input from the platform, e.g. being able
 * to drag events into it"): what the platform has right now that a `product`, `event` or `webinar`
 * block can point at, read only through the owning modules' facades.
 *
 * - `listContent(tx, { locale, q?, kind? })`: the library and the inspector's pickers. Upcoming
 *   events and sessions, the shop's packages, memberships, vouchers and items, and webinars that
 *   have not started (then on-demand ones); at most `CONTENT_GROUP_LIMIT` per group, searched on
 *   the server. A session or webinar that has already started is never offered.
 * - `resolveContent(tx, { locale, productIds, sessionIds, webinarIds })`: the same rows for the
 *   ids the open document already points at, so the canvas draws a card instead of an id.
 *
 * - Promotions with a code that can be used now are a group of the library and of `resolve` too
 *   (`commerce.listPromotionOptions`): the `promotion` block points at one.
 * - `resolveUpcoming(tx, { locale, kind, count, withinDays? })`: the rows of an `upcoming` block,
 *   decided by its rule at the moment of asking (the canvas, the preview, the send).
 *
 * A row is an id, a title, a date or a price and an image URL: never personal data.
 */
import { z } from "zod";
import type { DbOrTx } from "@beam/db";
import { UPCOMING_KINDS, UPCOMING_MAX_COUNT } from "@beam/core/email";
import { NotImplementedError } from "@beam/core/errors";
import { LOCALES } from "@beam/core/i18n";
import { getSessionCards, listSessionOptions } from "@/modules/booking/api";
import { listProductOptions, listPromotionOptions } from "@/modules/commerce/api";
import { getEventPageUrl } from "@/modules/site/api";
import { appOrigin } from "./merge-fields";

/** The most rows one group of the library holds. */
export const CONTENT_GROUP_LIMIT = 50;

export type ContentKind = "event" | "product" | "webinar" | "promotion";
export type ContentGroup = "events" | "sessions" | "packages" | "memberships" | "vouchers" | "items" | "webinars" | "promotions";
/** One thing a block can point at: `kind` is the block type it becomes. */
export type ContentItem = {
  kind: ContentKind;
  group: ContentGroup;
  id: string;
  /** The name of the item; the code of a promotion. */
  title: string;
  /** ISO start of an event, session or webinar; null for products, promotions and on-demand webinars. */
  startsAt: string | null;
  /** Public price of a product in cents; null otherwise. */
  priceCents: number | null;
  imageUrl: string | null;
  /** An event or session only: where it takes place. */
  location?: string | null;
  /** A promotion only: its name in the asked locale and the ISO moment it ends (null: no end). */
  note?: string | null;
  endsAt?: string | null;
};

const locale = z.enum(LOCALES);
const ids = z.array(z.uuid()).max(200).default([]);
export const ListContentInput = z.object({ locale, q: z.string().trim().max(80).optional(), kind: z.enum(["event", "product", "webinar", "promotion"]).optional() });
export const ResolveContentInput = z.object({ locale, productIds: ids, sessionIds: ids, webinarIds: ids, promotionIds: ids });
export const UpcomingListInput = z.object({ locale, kind: z.enum(UPCOMING_KINDS), count: z.number().int().min(1).max(UPCOMING_MAX_COUNT), withinDays: z.number().int().min(1).max(365).optional() });

/** The product kinds the shop sells, in library order (an event ticket is promoted through its event). */
const PRODUCT_GROUPS = [
  ["package", "packages"],
  ["membership", "memberships"],
  ["voucher", "vouchers"],
  ["item", "items"],
] as const;
const groupOfProduct = (kind: string): ContentGroup => PRODUCT_GROUPS.find(([k]) => k === kind)?.[1] ?? "items";

const imageUrl = (fileId: string | null) => (fileId ? `/api/public/files/${fileId}` : null);
type SessionOption = Awaited<ReturnType<typeof listSessionOptions>>[number];
type ProductOption = Awaited<ReturnType<typeof listProductOptions>>[number];
type WebinarOption = { webinarId: string; title: string; startsAt: Date | null };

const ofSession = (s: SessionOption): ContentItem => ({
  kind: "event",
  group: s.kind === "event" ? "events" : "sessions",
  id: s.sessionId,
  title: s.title,
  startsAt: s.startsAt.toISOString(),
  priceCents: null,
  imageUrl: imageUrl(s.imageFileId),
  location: s.location,
});
const ofProduct = (p: ProductOption): ContentItem => ({ kind: "product", group: groupOfProduct(p.kind), id: p.productId, title: p.name, startsAt: null, priceCents: p.priceCents, imageUrl: imageUrl(p.imageFileId) });
const ofWebinar = (w: WebinarOption): ContentItem => ({ kind: "webinar", group: "webinars", id: w.webinarId, title: w.title, startsAt: w.startsAt?.toISOString() ?? null, priceCents: null, imageUrl: null });
type PromotionOption = Awaited<ReturnType<typeof listPromotionOptions>>[number];
const ofPromotion = (p: PromotionOption): ContentItem => ({ kind: "promotion", group: "promotions", id: p.promotionId, title: p.code, startsAt: null, priceCents: null, imageUrl: null, note: p.name || null, endsAt: p.endsAt?.toISOString() ?? null });

/** Loaded on call: webinar's api imports email's (see `webinarCardsFor` in `./preview`). */
const webinarApi = () => import("@/modules/webinar/api");

export async function listContent(tx: DbOrTx, input: z.infer<typeof ListContentInput>, now: Date = new Date()): Promise<ContentItem[]> {
  const base = { locale: input.locale, limit: CONTENT_GROUP_LIMIT, ...(input.q ? { q: input.q } : {}) };
  const wants = (kind: ContentKind) => !input.kind || input.kind === kind;
  const out: ContentItem[] = [];
  if (wants("event")) {
    for (const kind of ["event", "session"] as const) out.push(...(await listSessionOptions(tx, { ...base, now, kind })).map(ofSession));
  }
  if (wants("product")) {
    for (const [kind] of PRODUCT_GROUPS) out.push(...(await listProductOptions(tx, { ...base, kind, at: now })).map(ofProduct));
  }
  if (wants("webinar")) out.push(...(await (await webinarApi()).listWebinarOptions(tx, { ...base, now })).map(ofWebinar));
  if (wants("promotion")) out.push(...(await listPromotionOptions(tx, { ...base, now })).map(ofPromotion));
  return out;
}

export async function resolveContent(tx: DbOrTx, input: z.infer<typeof ResolveContentInput>, now: Date = new Date()): Promise<ContentItem[]> {
  const base = { locale: input.locale, limit: 100 };
  // A document holds at most 200 blocks per locale, so two pages of 100 ids cover every reference.
  const pages = (list: string[]) => [list.slice(0, 100), list.slice(100)].filter((page) => page.length);
  const out: ContentItem[] = [];
  for (const page of pages(input.sessionIds)) out.push(...(await listSessionOptions(tx, { ...base, now, ids: page })).map(ofSession));
  for (const page of pages(input.productIds)) out.push(...(await listProductOptions(tx, { ...base, at: now, ids: page })).map(ofProduct));
  for (const page of pages(input.webinarIds)) out.push(...(await (await webinarApi()).listWebinarOptions(tx, { ...base, now, ids: page })).map(ofWebinar));
  for (const page of pages(input.promotionIds)) out.push(...(await listPromotionOptions(tx, { ...base, now, ids: page })).map(ofPromotion));
  return out;
}

/** One row of an `upcoming` block: the item, when it starts and where its button leads. */
export type UpcomingRow = { id: string; title: string; startsAt: Date; url: string; location?: string | null };

const DAY_MS = 86_400_000;
/** How many of the soonest sessions or webinars one rule looks at before it gives up filling its rows. */
const UPCOMING_SCAN = 100;

/**
 * The rows of an `upcoming` block right now: the next `count` events, day sessions, night
 * sessions or webinars that start after `now` (and within `withinDays`, when given), soonest
 * first. A session that has started, is cancelled, is not published or has no seat left is left
 * out. The same function fills the canvas, the preview and the email at the moment it is sent.
 */
export async function resolveUpcoming(tx: DbOrTx, input: z.infer<typeof UpcomingListInput>, now: Date = new Date()): Promise<UpcomingRow[]> {
  const until = input.withinDays ? now.getTime() + input.withinDays * DAY_MS : Infinity;
  const inWindow = (startsAt: Date | null): startsAt is Date => !!startsAt && startsAt.getTime() > now.getTime() && startsAt.getTime() <= until;
  if (input.kind === "webinars") {
    const api = await webinarApi();
    const soonest = (await api.listWebinarOptions(tx, { locale: input.locale, now, limit: UPCOMING_SCAN })).filter((w) => inWindow(w.startsAt)).slice(0, input.count);
    const cards = new Map((await api.getWebinarCards(tx, soonest.map((w) => w.webinarId), input.locale)).map((c) => [c.id, c]));
    return soonest.flatMap((w) => {
      const card = cards.get(w.webinarId);
      return card && w.startsAt ? [{ id: w.webinarId, title: card.title, startsAt: w.startsAt, url: card.landingUrl }] : [];
    });
  }
  const sessionKind = input.kind === "events" ? "event" : input.kind === "day_sessions" ? "day" : "night";
  // ponytail: reads the next 100 sessions of the group and filters here; a kind and window filter in booking's query if a centre ever plans more than that ahead.
  const options = (await listSessionOptions(tx, { locale: input.locale, now, limit: UPCOMING_SCAN, kind: sessionKind === "event" ? "event" : "session" })).filter((s) => s.kind === sessionKind && inWindow(s.startsAt));
  const cards = await getSessionCards(tx, options.map((s) => s.sessionId), input.locale);
  const rows: UpcomingRow[] = [];
  for (const card of cards) {
    if (rows.length >= input.count) break;
    if (card.availabilityBand === "full") continue;
    let url: string | null = null;
    try {
      url = await getEventPageUrl(tx, card.sessionId, input.locale);
    } catch (error) {
      if (!(error instanceof NotImplementedError)) throw error;
    }
    rows.push({ id: card.sessionId, title: card.title, startsAt: new Date(card.startsAt), url: url ?? `${appOrigin()}${card.bookUrl}`, location: card.location });
  }
  return rows;
}
