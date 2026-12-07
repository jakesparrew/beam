/**
 * Membership plans as the back-office edits them (`/admin/memberships/plans`): one plan is one
 * form, read by `listPlans` / `getPlan` and written by `savePlan` in one transaction.
 *
 * How the form maps onto what is stored (credits rule 44, commerce's `memberDiscountPctFor`):
 * - Free sessions: the product holds one kind (`included_credit_kind/units`), a second kind is the
 *   plan's `membership_plan_inclusions` row, `is_alternative` when the member gets one or the other.
 * - Discounts: an active `discount` benefit per category or product is what checkout charges. A
 *   plan without any such row gives every member the single percentage copied onto their
 *   membership (`memberships.discount_pct`) on all categories, so the form shows the plan's own
 *   percentage in each category. Saving without touching a discount writes no row and changes
 *   nobody's price; the first change writes the rows. "No discount at all" is one 0% row, because
 *   removing the last row would bring the old single percentage back.
 * - Benefits: the remaining active lines. The line that repeats the free sessions
 *   (`included_units`) follows the numbers and is not edited by hand.
 */
import { createHash } from "node:crypto";
import type { DbOrTx } from "@beam/db";
import { membershipPlanBenefits, membershipPlanInclusions, products } from "@beam/db/schema";
import { PLAN_DISCOUNT_CATEGORIES, type PlanDiscountCategory, type SavePlanInput } from "@beam/core/credits";
import { LOCALES, sameLocalizedText, t, type Locale, type LocalizedText } from "@beam/core/i18n";
import { and, asc, ConflictError, desc, eq, inArray, NotFoundError, sql, ValidationError, type Ctx } from "@/lib/ctx";
import { listPublicPrices, saveMembershipProduct } from "@/modules/commerce/api";
import { includedText, productNames, rulesOf, type PlanDiscounts, type PlanIncluded } from "../ui/plan-text";

/** At most 12 active benefit rows per plan, the discount rows included (spec section 2). */
const MAX_ACTIVE_BENEFITS = 12;

type BenefitRow = typeof membershipPlanBenefits.$inferSelect;
type InclusionRow = typeof membershipPlanInclusions.$inferSelect;

export type Plan = PlanIncluded &
  PlanDiscounts & {
    productId: string;
    sku: string;
    name: LocalizedText;
    description: LocalizedText;
    /** The `public` price valid now; null for a plan that never got one. */
    amountCents: number | null;
    isActive: boolean;
    isShopVisible: boolean;
    benefits: { id: string; text: LocalizedText }[];
    activeMembers: number;
    /** Someone has the plan now or starts it soon: its period is fixed (renewals keep the member's period but take the plan's price). */
    hasMembers: boolean;
    /** Changes with everything the editor shows; `savePlan` refuses a plan that changed meanwhile. */
    version: string;
  };

type Loaded = {
  plan: Plan;
  includedCreditKind: "day" | "night" | null;
  inclusions: InclusionRow[];
  /** The active rows, in the clients' order. */
  rows: BenefitRow[];
  /** The line that says the free sessions in words, when the plan has both. */
  sentence: BenefitRow | undefined;
  hasRules: boolean;
};

async function loadPlans(db: DbOrTx, opts: { productId?: string; now?: Date } = {}): Promise<Loaded[]> {
  // `products.id` spelled out: in a single-table select drizzle renders the column as "id", which is the membership's own id in here.
  const members = (statuses: string) => sql<number>`(select count(*)::int from memberships m where m.product_id = products.id and m.status in (${sql.raw(statuses)}))`;
  const found = await db
    .select({ p: products, activeMembers: members("'active', 'past_due'"), allMembers: members("'pending', 'active', 'past_due'") })
    .from(products)
    .where(and(eq(products.kind, "membership"), opts.productId ? eq(products.id, opts.productId) : undefined))
    .orderBy(desc(products.isActive), asc(products.sortOrder), asc(products.sku));
  const ids = found.map((r) => r.p.id);
  if (ids.length === 0) return [];
  const inclusions = await db.select().from(membershipPlanInclusions).where(inArray(membershipPlanInclusions.productId, ids));
  const benefits = await db
    .select()
    .from(membershipPlanBenefits)
    .where(and(inArray(membershipPlanBenefits.productId, ids), eq(membershipPlanBenefits.isActive, true)))
    .orderBy(asc(membershipPlanBenefits.sortOrder), asc(membershipPlanBenefits.id));
  const prices = new Map((await listPublicPrices(db, { productIds: ids, at: opts.now ?? new Date() })).map((x) => [x.productId, x.publicAmountCents]));

  return found.map(({ p, activeMembers, allMembers }) => {
    const first = p.includedCreditKind === "day" || p.includedCreditKind === "night" ? p.includedCreditKind : null;
    const own = inclusions.filter((i) => i.productId === p.id);
    const extra = own.find((i) => i.isActive && i.creditKind !== first && i.creditKind !== "euro");
    const units = (kind: "day" | "night") => (first === kind ? (p.includedCreditUnits ?? 0) : extra?.creditKind === kind ? extra.unitsPerPeriod : 0);

    const rows = benefits.filter((b) => b.productId === p.id);
    const rules = rows.filter((b) => b.discountScope !== null);
    const single = Number(p.memberDiscountPct ?? 0);
    const pctOf = (c: PlanDiscountCategory) => (rules.length ? Number(rules.find((r) => r.discountScope === c)?.discountPct ?? 0) : single);
    const onProduct = new Map<string, number>();
    for (const r of rules) if (r.scopeProductId && !onProduct.has(r.scopeProductId)) onProduct.set(r.scopeProductId, Number(r.discountPct));

    const sentence = units("day") + units("night") > 0 ? rows.find((b) => b.kind === "included_units") : undefined;
    const shown = {
      productId: p.id,
      name: p.name,
      description: p.description,
      amountCents: prices.get(p.id) ?? null,
      interval: p.recurringInterval ?? ("year" as const),
      isActive: p.isActive,
      dayUnits: units("day"),
      nightUnits: units("night"),
      choice: first && extra?.isAlternative ? ("either" as const) : ("both" as const),
      discounts: Object.fromEntries(PLAN_DISCOUNT_CATEGORIES.map((c) => [c, pctOf(c)])) as Record<PlanDiscountCategory, number>,
      productDiscounts: [...onProduct].map(([productId, pct]) => ({ productId, pct })),
      benefits: rows.filter((b) => b.discountScope === null && b !== sentence).map((b) => ({ id: b.id, text: b.text })),
    };
    return {
      plan: {
        ...shown,
        sku: p.sku,
        isShopVisible: p.isShopVisible,
        activeMembers: Number(activeMembers),
        hasMembers: Number(allMembers) > 0,
        version: createHash("sha256").update(JSON.stringify(shown)).digest("hex").slice(0, 16),
      },
      includedCreditKind: first,
      inclusions: own,
      rows,
      sentence,
      hasRules: rules.length > 0,
    };
  });
}

/** `/admin/memberships/plans`: every membership plan, the ones on sale first. */
export async function listPlans(db: DbOrTx): Promise<Plan[]> {
  return (await loadPlans(db)).map((x) => x.plan);
}

/** `/admin/memberships/plans/[productId]`; null when there is no such plan. */
export async function getPlan(db: DbOrTx, productId: string): Promise<Plan | null> {
  return /^[0-9a-f-]{36}$/i.test(productId) ? ((await loadPlans(db, { productId }))[0]?.plan ?? null) : null;
}

const inEveryLocale = (text: (l: Locale) => string): LocalizedText => Object.fromEntries(LOCALES.map((l) => [l, text(l)]));
const sentenceOf = (p: PlanIncluded, l: Locale) => includedText(p, (k, params) => t(l, `credits.plan_text.${k}`, params));

/** The order of product discounts means nothing; everything else is compared as it is. */
function sameDiscounts(a: PlanDiscounts, b: PlanDiscounts): boolean {
  const key = (p: PlanDiscounts) => JSON.stringify([PLAN_DISCOUNT_CATEGORIES.map((c) => p.discounts[c]), p.productDiscounts.map((d) => `${d.productId}:${d.pct}`).sort()]);
  return key(a) === key(b);
}

const NO_DISCOUNTS: PlanDiscounts = { discounts: { sessions: 0, packages: 0, products: 0, events: 0 }, productDiscounts: [] };

/**
 * Saves a whole plan: the product through commerce (`sale` needs `pricing.write` there), the
 * second kind of free sessions and the benefit rows. Only what changed is written and audited.
 */
export async function savePlan(ctx: Ctx, input: SavePlanInput): Promise<{ productId: string }> {
  let before: Loaded | undefined;
  if (input.productId) {
    await ctx.tx.select({ id: products.id }).from(products).where(eq(products.id, input.productId)).for("update");
    [before] = await loadPlans(ctx.tx, { productId: input.productId, now: ctx.now });
    if (!before) throw new NotFoundError("plan_not_found");
    if (before.plan.version !== input.version) throw new ConflictError("stale_version");
    if (input.sale && before.plan.hasMembers && input.sale.interval !== before.plan.interval) throw new ValidationError("validation", { "sale.interval": "has_members" });
  }

  // Free sessions: the kind the product already holds stays there while it is included.
  const units = { day: input.dayUnits, night: input.nightUnits };
  const stored = before?.includedCreditKind;
  const first = stored && units[stored] > 0 ? stored : units.day > 0 ? "day" : units.night > 0 ? "night" : null;
  const { productId } = await saveMembershipProduct(ctx.tx, ctx, {
    productId: input.productId,
    included: first ? { kind: first, units: units[first] } : null,
    ...(input.sale ? { sale: input.sale } : {}),
  });
  for (const kind of ["day", "night"] as const) {
    const old = before?.inclusions.find((i) => i.creditKind === kind);
    const isActive = first !== null && first !== kind && units[kind] > 0;
    if (isActive) await writeInclusion(ctx, productId, old, { creditKind: kind, unitsPerPeriod: units[kind], isAlternative: input.choice === "either", isActive });
    else if (old?.isActive) await writeInclusion(ctx, productId, old, { creditKind: kind, unitsPerPeriod: old.unitsPerPeriod, isAlternative: old.isAlternative, isActive });
  }

  await writeBenefits(ctx, productId, await wantedBenefits(ctx, input, before), before?.rows ?? []);
  return { productId };
}

type InclusionValues = Pick<InclusionRow, "creditKind" | "unitsPerPeriod" | "isAlternative" | "isActive">;

async function writeInclusion(ctx: Ctx, productId: string, old: InclusionRow | undefined, values: InclusionValues): Promise<void> {
  const facts = (v: InclusionValues) => ({ kind: v.creditKind, units_per_period: v.unitsPerPeriod, is_alternative: v.isAlternative, is_active: v.isActive });
  if (old && JSON.stringify(facts(old)) === JSON.stringify(facts(values))) return;
  if (old) await ctx.tx.update(membershipPlanInclusions).set({ ...values, updatedAt: ctx.now }).where(eq(membershipPlanInclusions.id, old.id));
  else await ctx.tx.insert(membershipPlanInclusions).values({ productId, ...values });
  await ctx.audit({ action: "memberships.inclusion_changed", entityType: "product", entityId: productId, oldValue: old ? facts(old) : null, newValue: facts(values) });
}

type BenefitValues = Pick<BenefitRow, "kind" | "text" | "discountScope" | "discountPct" | "scopeProductId">;
type Wanted = { old?: BenefitRow | undefined; values: BenefitValues };

/** The plan's benefit rows after this save, in the clients' order: free sessions, discounts, extra lines. */
async function wantedBenefits(ctx: Ctx, input: SavePlanInput, before: Loaded | undefined): Promise<Wanted[]> {
  const out: Wanted[] = [];

  if (before?.sentence) {
    const after = { ...input, interval: input.sale?.interval ?? before.plan.interval };
    const old = before.sentence;
    if (sentenceOf(after, "en") === sentenceOf(before.plan, "en")) out.push({ old, values: old });
    else if (sentenceOf(after, "en") !== null) out.push({ old, values: { ...old, text: inEveryLocale((l) => sentenceOf(after, l)!) } });
  }

  if (before?.hasRules || !sameDiscounts(before?.plan ?? NO_DISCOUNTS, input)) {
    const rules = rulesOf(input);
    if (rules.length === 0) rules.push({ scope: "sessions", productId: null, pct: 0 });
    const ids = input.productDiscounts.map((d) => d.productId);
    const named = ids.length
      ? await ctx.tx
          .select({ productId: products.id, name: products.name, sku: products.sku })
          .from(products)
          .where(and(inArray(products.id, ids), sql`${products.kind} not in ('membership', 'voucher')`))
      : [];
    const unknown = ids.findIndex((id) => !named.some((p) => p.productId === id));
    if (unknown >= 0) throw new ValidationError("validation", { [`productDiscounts.${unknown}.productId`]: "not_found" });
    for (const r of rules) {
      const old = before?.rows.find((b) => b.discountScope === r.scope && b.scopeProductId === r.productId);
      if (old && Number(old.discountPct) === r.pct) {
        out.push({ old, values: old });
        continue;
      }
      const text = inEveryLocale((l) =>
        t(l, `credits.portal.membership.discount_${r.scope}`, { pct: new Intl.NumberFormat(l).format(r.pct), ...(r.productId ? { product: productNames(named, l)(r.productId) } : {}) }),
      );
      out.push({ old, values: { kind: "discount", text, discountScope: r.scope, discountPct: r.pct.toFixed(2), scopeProductId: r.productId } });
    }
  }

  const lines = new Map((before?.plan.benefits ?? []).map((b) => [b.id, before!.rows.find((r) => r.id === b.id)!]));
  for (const b of input.benefits) {
    const old = b.id ? lines.get(b.id) : undefined;
    if (b.id && !lines.delete(b.id)) throw new NotFoundError("benefit_not_found");
    out.push({ old, values: { kind: old?.kind ?? "other", text: b.text, discountScope: null, discountPct: null, scopeProductId: null } });
  }
  if (out.length > MAX_ACTIVE_BENEFITS) throw new ConflictError("too_many_benefits");
  return out;
}

async function writeBenefits(ctx: Ctx, productId: string, wanted: Wanted[], rows: BenefitRow[]): Promise<void> {
  const facts = (b: BenefitValues & { sortOrder: number }) => ({
    product_id: productId,
    kind: b.kind,
    text: b.text,
    sort_order: b.sortOrder,
    discount: b.discountScope ? { scope: b.discountScope, pct: Number(b.discountPct), product_id: b.scopeProductId } : null,
  });
  const audit = (id: string, oldValue: unknown, newValue: unknown) => ctx.audit({ action: "memberships.benefit_changed", entityType: "membership_plan_benefit", entityId: id, oldValue, newValue });

  for (const gone of rows.filter((r) => !wanted.some((w) => w.old?.id === r.id))) {
    await ctx.tx.delete(membershipPlanBenefits).where(eq(membershipPlanBenefits.id, gone.id));
    await audit(gone.id, facts(gone), null);
  }
  for (const [sortOrder, { old, values: v }] of wanted.entries()) {
    if (old && old.sortOrder === sortOrder && old.discountPct === v.discountPct && sameLocalizedText(old.text, v.text)) continue;
    const values = { kind: v.kind, text: v.text, sortOrder, discountScope: v.discountScope, discountPct: v.discountPct, scopeProductId: v.scopeProductId };
    const [row] = old
      ? await ctx.tx.update(membershipPlanBenefits).set({ ...values, updatedAt: ctx.now }).where(eq(membershipPlanBenefits.id, old.id)).returning({ id: membershipPlanBenefits.id })
      : await ctx.tx.insert(membershipPlanBenefits).values({ productId, ...values }).returning({ id: membershipPlanBenefits.id });
    await audit(row!.id, old ? facts(old) : null, facts(values));
  }
}
