/**
 * commerce's cross-module door (commerce spec section 4.8, 02-data-model section 6.4). Every
 * function another module calls is declared here with its final signature (commerce-P1, build
 * order rule 1); a function whose package has not landed yet throws
 * `NotImplementedError('commerce.<fn>')`. commerce-P3 serves `getQuote`, `getProductPrice`,
 * `listPublicPrices` and `getProductCards` (`./server/catalogue`); commerce-P4a `createOrder`,
 * `startPayment`, `getOrderStatus`, `getPersonCommerceSummary` and `listPersonOrders`; commerce-P4b
 * `cancelOrder` and `cancelRenewalOrder` (`./server/cancel`), the renewal functions
 * (`./server/recurring`, `./server/payment-links`), `recordBankTransferPaid`
 * (`./server/bank-transfer`) and `revokeMandatesForPerson` (`./server/mandates`). `quote` is the pure core function, re-exported.
 * commerce-P6: `refundOrderLine` (`./server/refunds`), `listPaymentAttention`
 * (`./server/attention`) and the `redeemVoucher` server action re-exported from `./actions` (DM-13).
 * commerce-P8 (R2): `markCheckoutRecoveryMessage` and `getCheckoutRecoveryProps` (`./server/recovery`).
 * commerce-P9 (R3): `countOrdersByLanding` for site's insights (here, it reads two tables).
 */
import { and, gte, inArray, isNotNull, lt, sql } from "@/lib/ctx";
import type { DbOrTx, Tx } from "@beam/db";
import { checkouts, orders } from "@beam/db/schema";
import type { Locale, LocalizedText } from "@beam/core/i18n";
import type {
  Audience,
  CartItem,
  CreditKind,
  OrderChannel,
  OrderStatus,
  OrderSummary,
  PaymentAttentionItem,
  ProductCard,
  ProductKind,
  Quote,
} from "@beam/core/commerce";
import type { Ctx } from "@/lib/ctx";
import type { MembershipProductInput } from "./server/catalogue";
import type { CreateOrderInput, CreateOrderResult } from "./server/orders";

/**
 * The catalogue, order and payment services are loaded on first call: they import booking, credits, crm,
 * email, finance and site, whose import graphs reach booking, and booking imports this file. A
 * static import would close that cycle while this module is still evaluating (and would hand
 * the real functions to a module that a test mocks this file for).
 */
const catalogueService = () => import("./server/catalogue");
const orderService = () => import("./server/orders");
const paymentService = () => import("./server/payments");
const cancelService = () => import("./server/cancel");
const recurringService = () => import("./server/recurring");
const payLinkService = () => import("./server/payment-links");
const bankTransferService = () => import("./server/bank-transfer");
const mandateService = () => import("./server/mandates");
const refundService = () => import("./server/refunds");
const attentionService = () => import("./server/attention");
const recoveryService = () => import("./server/recovery");

export { quote } from "@beam/core/commerce";
export type {
  Audience,
  CartItem,
  OrderChannel,
  OrderStatus,
  OrderSummary,
  PaymentAttentionItem,
  ProductCard,
  Quote,
  QuoteInput,
  QuoteLine,
  QuoteWarning,
} from "@beam/core/commerce";

export type { CreateOrderInput, CreateOrderResult } from "./server/orders";
export type { DeliveredLine } from "./server/paid";
export type { ReportedPayment, SyncResult } from "./server/payments";

/** Loads products, prices, member benefits and eligible promotions, then calls the pure `quote` (commerce-P3). */
export function getQuote(
  db: DbOrTx,
  args: { personId: string | null; companyId?: string | null; items: CartItem[]; promoCode?: string | null; channel: OrderChannel; at?: Date },
): Promise<Quote> {
  return catalogueService().then((m) => m.getQuote(db, args));
}

/**
 * Prices and writes an order with its lines in the caller's transaction (rules 19 to 27).
 * `lineIds` come back in item order; `items[].bookingIds` are stored in
 * `order_lines.data.booking_ids` and booking is never called (rule 21, cross-module D21).
 */
export function createOrder(tx: Tx, ctx: Ctx, input: CreateOrderInput): Promise<CreateOrderResult> {
  return orderService().then((m) => m.createOrder(tx, ctx, input));
}

/** Inline `payments.create`; `redirectUrl` = the provider page, or the return page when nothing is due. */
export function startPayment(tx: Tx, ctx: Ctx, input: { orderId: string; returnPath?: string }): Promise<{ paymentId: string | null; redirectUrl: string }> {
  return paymentService().then((m) => m.startPayment(tx, ctx, input));
}

export function getOrderStatus(db: DbOrTx, orderId: string): Promise<{ status: OrderStatus; paidAt: Date | null; dueCents: number }> {
  return orderService().then((m) => m.getOrderStatus(db, orderId));
}

/**
 * Rule 22b: cancels a `draft` or `pending_payment` order with its releases; `{ cancelled: false }`
 * for a non-cancellable order (other status, live provider payment), never a throw for its
 * status (cross-module D31). An open bank-transfer invoice is credited in the same transaction.
 */
export function cancelOrder(tx: Tx, ctx: Ctx, input: { orderId: string; reason: string }): Promise<{ cancelled: boolean }> {
  return cancelService().then((m) => m.cancelOrder(tx, ctx, input));
}

/**
 * Rule 37a: refunds the full line, needs no staff permission, never calls booking back and is
 * idempotent per line and reason. `staff_override` marks a staff-forced refund booking starts
 * outside its policy, so finance can tell it from an in-policy cancellation.
 */
export function refundOrderLine(
  tx: Tx,
  ctx: Ctx,
  input: { orderLineId: string; reason: "cancelled_in_policy" | "session_cancelled" | "seat_no_longer_available" | "staff_override" },
): Promise<{ refundId: string | null; amountCents: number }> {
  return refundService().then((m) => m.refundOrderLine(tx, ctx, input));
}

// credits: membership renewals ------------------------------------------------------

/** Creates or reuses the period's renewal order, inserts a new recurring payment and enqueues `payments.charge_recurring`. */
export function createRecurringCharge(
  tx: Tx,
  ctx: Ctx,
  input: { membershipId: string; personId: string; productId: string; mandateId: string; periodEndOn: string },
): Promise<{ orderId: string; paymentId: string }> {
  return recurringService().then((m) => m.createRecurringCharge(tx, ctx, input));
}

/** Channel `link`; idempotent per membership and period. */
export function createRenewalLinkOrder(
  tx: Tx,
  ctx: Ctx,
  input: { membershipId: string; personId: string; productId: string; periodEndOn: string },
): Promise<{ orderId: string; payUrl: string }> {
  return recurringService().then((m) => m.createRenewalLinkOrder(tx, ctx, input));
}

/** Rule 41: the same URL while the link is valid, a new one only after it expired. */
export function getPayLinkForOrder(tx: Tx, ctx: Ctx, input: { orderId: string }): Promise<{ payUrl: string; expiresAt: Date }> {
  return payLinkService().then((m) => m.getPayLinkForOrder(tx, ctx, input));
}

/** Rule 22c: `cancelOrder` without the `payment_in_progress` refusal; open recurring payments are cancelled by `payments.cancel`. */
export function cancelRenewalOrder(tx: Tx, ctx: Ctx, input: { orderId: string; reason: string }): Promise<void> {
  return cancelService().then((m) => m.cancelRenewalOrder(tx, ctx, input));
}

/** The person's latest `valid` mandate (`mandateId` is `mandates.id`). */
export function getActiveMandate(db: DbOrTx, personId: string): Promise<{ mandateId: string; method: string; summary: string | null } | null> {
  return recurringService().then((m) => m.getActiveMandate(db, personId));
}

// finance: bank transfers -------------------------------------------------------------

/** Rule 43a: settles the open transfer and runs the paid transaction; idempotent on the order. */
export function recordBankTransferPaid(
  tx: Tx,
  ctx: Ctx,
  input: { orderId: string; paidOn: string; reference: string },
): Promise<{ applied: boolean }> {
  return bankTransferService().then((m) => m.recordBankTransferPaid(tx, ctx, input));
}

// ops: erasure ----------------------------------------------------------------------------

/** Ops rule 62: marks every valid mandate revoked and enqueues `commerce.revoke_mandate` per mandate. */
export function revokeMandatesForPerson(tx: Tx, ctx: Ctx, personId: string): Promise<{ revoked: number }> {
  return mandateService().then((m) => m.revokeMandatesForPerson(tx, ctx, personId));
}

// automation (R2) -------------------------------------------------------------------------

/** Rule 51: stores the recovery email on the checkout, only while `recovery_message_id` is null. */
export function markCheckoutRecoveryMessage(tx: Tx, input: { checkoutId: string; emailMessageId: string }): Promise<void> {
  return recoveryService().then((m) => m.markCheckoutRecoveryMessage(tx, input));
}

/** Rule 52, A-31a: the props of `commerce.checkout_recovery`; creates the resume token once. */
export function getCheckoutRecoveryProps(
  tx: Tx,
  checkoutId: string,
): Promise<{ resumeUrl: string; items: ProductCard[]; totalCents: number; locale: Locale }> {
  return recoveryService().then((m) => m.getCheckoutRecoveryProps(tx, checkoutId));
}

// ops, crm, email, site -------------------------------------------------------------------

/** The action dashboard feed (`v_payment_attention`); `reason` is the feed kind. */
export function listPaymentAttention(db: DbOrTx, opts: { limit: number }): Promise<PaymentAttentionItem[]> {
  return attentionService().then((m) => m.listPaymentAttention(db, opts));
}

/**
 * Booking's guest flow (owner's review 8): adds an order to this browser's signed viewer cookie, so
 * a guest who is not signed in may pay it (`/checkout/pay/<orderId>`) and see its return page.
 * Server actions only.
 */
export function rememberOrderInViewer(orderId: string): Promise<void> {
  return import("./server/checkouts").then((m) => m.rememberInViewer("order", orderId));
}

/**
 * Booking's code field (owner decision): a gift voucher pays up to its value of a fresh
 * `pending_payment` order (redeemed for the order's person, rate limited); nothing left due ->
 * `paid` in the caller's transaction. Errors as `redeemVoucher`.
 */
export function applyVoucherToOrder(tx: Tx, ctx: Ctx, input: { orderId: string; code: string }): Promise<{ appliedCents: number; status: OrderStatus }> {
  return import("./server/checkouts").then((m) => m.applyVoucherToOrder(tx, ctx, input));
}

// credits' portal packages page: the redeem field submits commerce's own server action (DM-13).
export { redeemVoucher } from "./actions";

export function getPersonCommerceSummary(
  db: DbOrTx,
  personId: string,
): Promise<{ paidOrders: number; paidCents: number; lastPaidAt: Date | null; openOrders: number; activeVouchers: number }> {
  return orderService().then((m) => m.getPersonCommerceSummary(db, personId));
}

export function listPersonOrders(tx: DbOrTx, personId: string, opts: { limit: number }): Promise<OrderSummary[]> {
  return orderService().then((m) => m.listPersonOrders(tx, personId, opts));
}

/** The person's open on-account orders ("Openstaand", owner decision November 2026) and the total due. */
export function getPersonOpenAccount(db: DbOrTx, personId: string): Promise<{ dueCents: number; orders: { orderId: string; reference: string; dueCents: number; since: Date }[] }> {
  return import("./server/on-account").then((m) => m.getPersonOpenAccount(db, personId));
}

/** Booking: the ticket product behind an event price (create, or rename and re-price). */
export function upsertEventTicketProduct(tx: Tx, ctx: Ctx, input: { sku: string; name: LocalizedText; amountCents: number; memberAmountCents?: number | null }): Promise<{ productId: string }> {
  return catalogueService().then((m) => m.upsertEventTicketProductRecord({ ...ctx, tx }, input));
}

/** Credits: the product behind a membership plan (new or existing), from the plan editor; `sale` needs `pricing.write`. */
export function saveMembershipProduct(tx: Tx, ctx: Ctx, input: MembershipProductInput): Promise<{ productId: string }> {
  return catalogueService().then((m) => m.saveMembershipProductRecord({ ...ctx, tx }, input));
}

export function getProductPrice(db: DbOrTx, productId: string, audience: Audience, at?: Date): Promise<{ priceVersionId: string; amountCents: number } | null> {
  return catalogueService().then((m) => m.getProductPrice(db, productId, audience, at));
}

export function listPublicPrices(
  db: DbOrTx,
  input: { productIds?: string[]; at: Date },
): Promise<
  Array<{
    productId: string;
    sku: string;
    kind: ProductKind;
    name: LocalizedText;
    publicAmountCents: number;
    memberAmountCents: number | null;
    vatRatePct: number;
    creditUnits: number | null;
    creditKind: CreditKind | null;
    validityDays: number | null;
    isActive: boolean;
  }>
> {
  return catalogueService().then((m) => m.listPublicPrices(db, input));
}

export function getProductCards(tx: DbOrTx, productIds: string[], locale: Locale): Promise<ProductCard[]> {
  return catalogueService().then((m) => m.getProductCards(tx, productIds, locale));
}

/**
 * Email's content library and product picker: active, priced products named in `locale`, in
 * catalogue order. Without `ids` only shop-visible products (one `kind`, `q` on name or SKU, at
 * most `limit`); with `ids` exactly those active products.
 */
export function listProductOptions(
  db: DbOrTx,
  input: { locale: Locale; limit: number; kind?: ProductKind; q?: string; ids?: string[]; at?: Date },
): Promise<Array<{ productId: string; kind: ProductKind; name: string; priceCents: number; imageFileId: string | null }>> {
  return catalogueService().then((m) => m.listProductOptions(db, input));
}

/**
 * Email's promotion code block, its picker and its content library: promotions with a code that
 * can be used at `now` (active, started, not ended, uses left), named in `locale`. Without `ids`
 * at most `limit`, `q` on code or name; with `ids` exactly those that can be used (one that
 * cannot is absent, so email leaves its block out). No person data.
 */
export function listPromotionOptions(
  db: DbOrTx,
  input: { locale: Locale; now: Date; limit: number; q?: string; ids?: string[] },
): Promise<Array<{ promotionId: string; code: string; name: string; kind: "percent" | "fixed"; value: number; endsAt: Date | null }>> {
  return import("./server/promotions").then((m) => m.listPromotionOptions(db, input));
}

export type CatalogueProduct = {
  id: string;
  kind: ProductKind;
  sku: string;
  name: LocalizedText;
  description: LocalizedText;
  isActive: boolean;
  isShopVisible: boolean;
  imageFileId: string | null;
  vatRatePct: number;
  /** The current price of each audience that has one. Never a price of one person. */
  prices: { audience: Audience; cents: number }[];
};

/** For platform's Claude connector: the catalogue as the products screen lists it, without person prices. */
export async function listCatalogueProducts(db: DbOrTx, input: { kind?: ProductKind | undefined; productId?: string | undefined } = {}): Promise<CatalogueProduct[]> {
  const { listProducts } = await import("./queries");
  const rows = await listProducts(db, input.kind ? { kind: input.kind } : {});
  return rows
    .filter((r) => !input.productId || r.id === input.productId)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      sku: r.sku,
      name: r.name,
      description: r.description,
      isActive: r.isActive,
      isShopVisible: r.isShopVisible,
      imageFileId: r.imageFileId,
      vatRatePct: Number(r.vatRatePct),
      prices: Object.entries(r.current).flatMap(([audience, cents]) => (cents === null ? [] : [{ audience: audience as Audience, cents }])),
    }));
}

/** The description of a product, per language given (`pricing.write`); nothing else of it can be changed here. */
export function setProductDescription(ctx: Ctx, input: { productId: string; description: LocalizedText }): Promise<{ productId: string; isActive: boolean }> {
  return catalogueService().then((m) => m.setProductDescriptionRecord(ctx, { productId: input.productId, description: input.description }));
}

/**
 * Site insights (R3, cross-module D56): orders paid in `[from, to)` that came through a checkout,
 * grouped by `checkouts.landing_path` and `checkouts.utm->>'campaign'`. Only paid orders count
 * (`paid`, `partially_refunded`, `refunded`); revenue is `orders.total_cents` with refunds not
 * netted, so a later refund does not rewrite a landing page's history. Largest revenue first.
 */
export async function countOrdersByLanding(
  db: DbOrTx,
  input: { from: Date; to: Date },
): Promise<Array<{ landingPath: string | null; utmCampaign: string | null; orders: number; revenueCents: number }>> {
  const campaign = sql<string | null>`nullif(${checkouts.utm}->>'campaign', '')`;
  const rows = await db
    .select({
      landingPath: checkouts.landingPath,
      utmCampaign: campaign,
      orders: sql<number>`count(distinct ${orders.id})::int`,
      revenueCents: sql<number>`coalesce(sum(${orders.totalCents}), 0)::int`,
    })
    .from(orders)
    .innerJoin(checkouts, sql`${checkouts.id} = ${orders.checkoutId}`)
    .where(
      and(
        isNotNull(orders.paidAt),
        inArray(orders.status, ["paid", "partially_refunded", "refunded"]),
        gte(orders.paidAt, input.from),
        lt(orders.paidAt, input.to),
      ),
    )
    .groupBy(checkouts.landingPath, campaign)
    .orderBy(sql`4 desc`, sql`2 asc nulls last`, sql`1 asc nulls last`);
  return rows.map((r) => ({ landingPath: r.landingPath, utmCampaign: r.utmCampaign, orders: Number(r.orders), revenueCents: Number(r.revenueCents) }));
}
