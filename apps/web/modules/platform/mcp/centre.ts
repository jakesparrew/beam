/**
 * The centre through the Claude connector: sessions and events with their places, the content of an
 * event that is not published yet, the products and their descriptions, and totals. Counts only,
 * never who booked or bought. No tool books, moves or cancels, and none touches a price, a VAT rate,
 * stock, a ticket or whether something is sold.
 */
import { z } from "zod";
import { brusselsDate, zonedTimeToUtc } from "@beam/core/booking";
import { PRODUCT_KINDS } from "@beam/core/commerce";
import { LocalizedTextSchema } from "@beam/core/i18n";
import { PERIODS } from "@beam/core/ops";
import { NotFoundError } from "@/lib/ctx";
import { createEventDraft, getSessionContent, listSessionOverviews, updateEventDraft, type EventDraftReport } from "@/modules/booking/api";
import { listCatalogueProducts, setProductDescription } from "@/modules/commerce/api";
import { getCampaignTotals } from "@/modules/email/api";
import { getPeriodFigures } from "@/modules/ops/api";
import { defineTool, type McpTool } from "./registry";
import { beamLink, page, paged, SMALL_AUDIENCE } from "./shared";

const DAY = 86_400_000;
const date = z.iso.date();
const CATEGORIES = ["lecture", "concert", "member_event", "experience", "webinar", "special_activity"] as const;
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/);

const event = {
  title: LocalizedTextSchema.describe("The title per language (nl-BE, fr-BE, en); an event needs all three to go live."),
  description: LocalizedTextSchema.optional().describe("What the event is, per language."),
  eventCategory: z.enum(CATEGORIES).describe("member_event is for members only."),
  startsAt: localTime.describe("Start in Brussels time, for example 2027-03-14T19:30."),
  endsAt: localTime.describe("End in Brussels time."),
  capacitySeats: z.number().int().min(1).max(10_000).describe("How many places there are."),
  location: z.string().trim().max(200).optional().describe("The room or place."),
  imageFileId: z.uuid().optional().describe("A 'fileId' from list_images."),
};

const saved = (r: EventDraftReport) => ({
  id: r.sessionId,
  state: "draft",
  ...(r.overlappingSessionIds.length ? { warning: "Something else takes place in the same room at that time.", overlappingSessionIds: r.overlappingSessionIds.slice(0, 10) } : {}),
  link: beamLink.session(r.sessionId),
  next: r.hasPrice
    ? "Give the staff member the link. A price is set on this event: they save it once in BEAM so that the ticket carries the new title, and they put it live."
    : "Give the staff member the link. They set the price in BEAM (without one the event is free) and put it live; nobody can see or book it before that.",
});

/** The breakdown of a handful of people or orders would describe them. */
const SMALL_NOTE = `Fewer than ${SMALL_AUDIENCE}: BEAM gives no breakdown for a number this small, so that it never describes one person.`;

/** A split of revenue, largest first. What is under `SMALL_AUDIENCE` orders goes into one row "other", with the next one up until that row is large enough: a total minus the rest then says nothing about a few orders. */
function split(rows: { name: string; orders: number; amountCents: number }[]) {
  const shown = rows.filter((r) => r.orders >= SMALL_AUDIENCE).sort((a, b) => b.orders - a.orders);
  const rest = rows.filter((r) => r.orders > 0 && r.orders < SMALL_AUDIENCE);
  const sum = (key: "orders" | "amountCents") => rest.reduce((n, r) => n + r[key], 0);
  while (rest.length && shown.length && sum("orders") < SMALL_AUDIENCE) rest.push(shown.pop()!);
  return rest.length ? [...shown, { name: "other", orders: sum("orders"), amountCents: sum("amountCents") }] : shown;
}

export const centreTools: readonly McpTool[] = [
  defineTool({
    name: "list_sessions",
    title: "List sessions and events",
    description:
      "The sessions (day, night) and events that start in a period: title, time, room, whether it is open and published, and the places: capacity, booked, kept by staff and free. Default: the next 30 days. " +
      "Use it to see what is nearly full or still empty, or what to write about. Never returns who booked.",
    input: z.strictObject({
      from: date.optional().describe("First day, YYYY-MM-DD in Brussels. Default today."),
      days: z.number().int().min(1).max(92).optional().describe("How many days from there. Default 30."),
      kind: z.enum(["day", "night", "event"]).optional(),
      page,
    }),
    permissions: ["bookings.read"],
    access: "read",
    run: async (ctx, input) => {
      const from = zonedTimeToUtc(input.from ?? brusselsDate(ctx.now), "00:00");
      const to = zonedTimeToUtc(brusselsDate(new Date(from.getTime() + (input.days ?? 30) * DAY + DAY / 2)), "00:00");
      const list = paged(await listSessionOverviews(ctx.tx, { from, to, kind: input.kind }), input.page);
      return { from, to, total: list.total, page: list.page, pageSize: list.pageSize, sessions: list.items };
    },
  }),

  defineTool({
    name: "get_session",
    title: "Get a session or event",
    description:
      "One session or event: title and description per language, time, room, image, places (capacity, booked, kept, free), whether it is published, for members only or has a price, and whether update_event_draft may still change it ('isEditableDraft'). Never returns who booked.",
    input: z.strictObject({ sessionId: z.uuid().describe("An id from list_sessions or search_content.") }),
    permissions: ["bookings.read"],
    access: "read",
    run: async (ctx, input) => {
      const session = await getSessionContent(ctx.tx, input.sessionId);
      if (!session) throw new NotFoundError();
      return { ...session, link: beamLink.session(session.id) };
    },
  }),

  defineTool({
    name: "create_event_draft",
    title: "Create an event as a draft",
    description:
      "Creates an event that is not published: title, description, category, time, places, room and image. Nobody can see or book it until a staff member puts it live in BEAM, where they also set the price (without one the event is free), tickets and credits. This tool sets none of those. " +
      "Returns the id and the link, and warns when the room is taken at that time.",
    input: z.strictObject(event),
    permissions: ["bookings.override"],
    access: "write",
    run: async (ctx, input) => saved(await createEventDraft(ctx, input)),
  }),

  defineTool({
    name: "update_event_draft",
    title: "Change an event that is a draft",
    description:
      "Changes what you give of an event that is not published, and keeps the rest; a language you give replaces that language only. Refused once the event is published or cancelled, or when anyone is booked, waiting or has a place kept, and for day and night sessions and for webinars made in BEAM: a staff member changes those.",
    input: z.strictObject({
      sessionId: z.uuid().describe("An event id from list_sessions or create_event_draft."),
      title: event.title.optional(),
      description: event.description,
      eventCategory: event.eventCategory.optional(),
      startsAt: event.startsAt.optional().describe("New start in Brussels time. Without 'endsAt' the event keeps its length."),
      endsAt: event.endsAt.optional(),
      capacitySeats: event.capacitySeats.optional(),
      location: event.location,
      imageFileId: event.imageFileId,
    }),
    permissions: ["bookings.override"],
    access: "write",
    run: async (ctx, input) => saved(await updateEventDraft(ctx, input)),
  }),

  defineTool({
    name: "list_products",
    title: "List products",
    description:
      "BEAM's catalogue (packages, nights, sessions, memberships, tickets, vouchers, items): id, name, whether it is sold and shown in the shop, and the current prices in euro cents ('audience': the public, members or companies). Never a price agreed with one customer. Prices can only be read here.",
    input: z.strictObject({ kind: z.enum(PRODUCT_KINDS).optional(), page }),
    permissions: ["pricing.write", "commerce.sell"],
    access: "read",
    run: async (ctx, input) => {
      const list = paged(await listCatalogueProducts(ctx.tx, { kind: input.kind }), input.page);
      return {
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        products: list.items.map(({ description: _description, vatRatePct: _vat, imageFileId: _image, ...p }) => p),
      };
    },
  }),

  defineTool({
    name: "get_product",
    title: "Get a product",
    description: "One product of the catalogue with its description per language, image, VAT rate and current prices. Only the description can be changed here, with update_product_description.",
    input: z.strictObject({ productId: z.uuid().describe("A product id from list_products or search_content.") }),
    permissions: ["pricing.write", "commerce.sell"],
    access: "read",
    run: async (ctx, input) => {
      const [product] = await listCatalogueProducts(ctx.tx, { productId: input.productId });
      if (!product) throw new NotFoundError();
      return { ...product, link: beamLink.product(product.id) };
    },
  }),

  defineTool({
    name: "update_product_description",
    title: "Change a product's description",
    description:
      "Replaces the description of a product in the languages you give. A product has no draft: on a product that is sold the new text is in the shop at once, so show the staff member the exact text and change it only after they agree. " +
      "Say nothing in it about price, validity or what is included that the product does not have. The name, price, VAT rate, stock and sale cannot be changed here.",
    input: z.strictObject({
      productId: z.uuid().describe("A product id from list_products."),
      description: LocalizedTextSchema.describe("The text per language you change."),
    }),
    permissions: ["pricing.write"],
    access: "write",
    run: async (ctx, input) => {
      const { isActive } = await setProductDescription(ctx, input);
      return { id: input.productId, shownAtOnce: isActive, link: beamLink.product(input.productId) };
    },
  }),

  defineTool({
    name: "get_figures",
    title: "Get the figures of a period",
    description:
      "Totals of a day, week, month to date, year to date, or the last 30 or 90 days: revenue including VAT against the period before (in euro cents, with the split by kind of product and by channel), sessions that take place with bookings and occupancy in percent, and newsletters sent with opens and clicks. " +
      `Totals only, never one customer or order; no breakdown of fewer than ${SMALL_AUDIENCE}.`,
    input: z.strictObject({
      period: z.enum(PERIODS).describe("day, week (Monday to Sunday), month and ytd (until the date), last_30d, last_90d."),
      date: date.optional().describe("A day in the period, YYYY-MM-DD in Brussels. Default today."),
    }),
    permissions: ["reports.read"],
    access: "read",
    run: async (ctx, input) => {
      const at = input.date ? zonedTimeToUtc(input.date, "12:00") : ctx.now;
      const { from, to, revenue: r, sessions: s } = await getPeriodFigures(ctx, { period: input.period, at });
      const { campaigns, recipients, ...mail } = await getCampaignTotals(ctx.tx, { from, to });
      return {
        period: input.period,
        from,
        to,
        revenue:
          r.orders.current < SMALL_AUDIENCE
            ? { orders: null, note: SMALL_NOTE }
            : {
                currency: "EUR",
                vatIncluded: true,
                orders: r.orders.current,
                netCents: r.net.current,
                salesCents: r.sales.current,
                refundsCents: r.refunds.current,
                ...(r.orders.previous < SMALL_AUDIENCE ? {} : { periodBefore: { from: r.range.prevFrom, orders: r.orders.previous, netCents: r.net.previous, netChangePct: r.net.changePct } }),
                byKind: split(r.byKind.map(({ kind, ...x }) => ({ name: kind, ...x }))),
                byChannel: split(r.byChannel.map(({ channel, ...x }) => ({ name: channel, ...x }))),
              },
        sessions: {
          sessions: s.sessions,
          capacity: s.capacity,
          booked: s.bookedTotal,
          occupancyPct: s.utilisationPct,
          ...(s.bookedTotal < SMALL_AUDIENCE ? {} : { attended: s.attended, noShows: s.noShows, cancellations: s.cancellations }),
        },
        newsletters: { campaigns, recipients, ...(recipients < SMALL_AUDIENCE ? {} : mail) },
      };
    },
  }),
];
