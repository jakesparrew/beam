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
 * A row is an id, a title, a date or a price and an image URL: never personal data.
 */
import { z } from "zod";
import type { DbOrTx } from "@beam/db";
import { LOCALES } from "@beam/core/i18n";
import { listSessionOptions } from "@/modules/booking/api";
import { listProductOptions } from "@/modules/commerce/api";

/** The most rows one group of the library holds. */
export const CONTENT_GROUP_LIMIT = 50;

export type ContentKind = "event" | "product" | "webinar";
export type ContentGroup = "events" | "sessions" | "packages" | "memberships" | "vouchers" | "items" | "webinars";
/** One thing a block can point at: `kind` is the block type it becomes. */
export type ContentItem = {
  kind: ContentKind;
  group: ContentGroup;
  id: string;
  title: string;
  /** ISO start of an event, session or webinar; null for products and on-demand webinars. */
  startsAt: string | null;
  /** Public price of a product in cents; null otherwise. */
  priceCents: number | null;
  imageUrl: string | null;
};

const locale = z.enum(LOCALES);
const ids = z.array(z.uuid()).max(200).default([]);
export const ListContentInput = z.object({ locale, q: z.string().trim().max(80).optional(), kind: z.enum(["event", "product", "webinar"]).optional() });
export const ResolveContentInput = z.object({ locale, productIds: ids, sessionIds: ids, webinarIds: ids });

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
});
const ofProduct = (p: ProductOption): ContentItem => ({ kind: "product", group: groupOfProduct(p.kind), id: p.productId, title: p.name, startsAt: null, priceCents: p.priceCents, imageUrl: imageUrl(p.imageFileId) });
const ofWebinar = (w: WebinarOption): ContentItem => ({ kind: "webinar", group: "webinars", id: w.webinarId, title: w.title, startsAt: w.startsAt?.toISOString() ?? null, priceCents: null, imageUrl: null });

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
  return out;
}
