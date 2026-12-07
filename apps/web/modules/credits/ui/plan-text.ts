/**
 * A membership plan in the client's words: "1 free night session or 4 free day sessions per year",
 * "20% off sessions and packages". One wording for the plan cards, the editor's live preview and
 * the stored benefit line, so it runs on the server and in the browser: `say` looks a
 * `credits.plan_text.*` key up, whose messages have simple `{slots}` only.
 */
import { PLAN_DISCOUNT_CATEGORIES, type PlanDiscountCategory } from "@beam/core/credits";
import { formatMoney, type Locale, type LocalizedText } from "@beam/core/i18n";
import type { MemberDiscountRule } from "../server/memberships";

export type Say = (key: string, params?: Record<string, string | number>) => string;
export type PlanDiscounts = { discounts: Record<PlanDiscountCategory, number>; productDiscounts: { productId: string; pct: number }[] };
export type PlanIncluded = { dayUnits: number; nightUnits: number; choice: "both" | "either"; interval: "month" | "year" };
export type PlanTextInput = PlanIncluded & PlanDiscounts & { benefits: { text: LocalizedText }[] };

/** The free sessions of a period in one sentence; null when the plan includes none. */
export function includedText(p: PlanIncluded, say: Say): string | null {
  const part = (kind: "day" | "night", count: number) => (count > 0 ? [say(`free_${kind}_${count === 1 ? "one" : "many"}`, { count })] : []);
  const [a, b] = [...part("day", p.dayUnits), ...part("night", p.nightUnits)];
  if (!a) return null;
  return say(`per_${p.interval}`, { what: b ? say(p.choice, { a, b }) : a });
}

/** "€ 396 per year". */
export function priceText(amountCents: number, interval: "month" | "year", locale: Locale, say: Say): string {
  return say(`per_${interval}`, { what: formatMoney(amountCents, locale, { hideZeroDecimals: true }) });
}

/** The discounts that apply: each category above 0, then every product with its own percentage (0 = none on that product). */
export function rulesOf(p: PlanDiscounts): MemberDiscountRule[] {
  return [
    ...PLAN_DISCOUNT_CATEGORIES.filter((c) => p.discounts[c] > 0).map((c) => ({ scope: c, productId: null, pct: p.discounts[c] })),
    ...p.productDiscounts.map((d) => ({ scope: "product" as const, ...d })),
  ];
}

/** One line per percentage, the highest first: "20% off sessions and packages". */
export function discountLines(rules: readonly MemberDiscountRule[], locale: Locale, say: Say, productName: (productId: string) => string): string[] {
  const byPct = new Map<number, string[]>();
  for (const r of rules) {
    if (r.pct <= 0) continue;
    const what = r.scope === "product" ? productName(r.productId!) : say(`on_${r.scope}`);
    byPct.set(r.pct, [...(byPct.get(r.pct) ?? []), what]);
  }
  const list = new Intl.ListFormat(locale, { type: "conjunction" });
  return [...byPct].sort(([a], [b]) => b - a).map(([pct, what]) => say("off", { pct: new Intl.NumberFormat(locale).format(pct), what: list.format(what) }));
}

/** Everything a client gets, as a short list: the free sessions, the discounts, the extra benefits. */
export function planLines(p: PlanTextInput, locale: Locale, say: Say, productName: (productId: string) => string): string[] {
  return [includedText(p, say), ...discountLines(rulesOf(p), locale, say, productName), ...p.benefits.map((b) => b.text[locale]?.trim())].filter((x): x is string => !!x);
}

/** A product's name in `locale`, else in any language, else its SKU. */
export function productNames(products: readonly { productId: string; name: LocalizedText; sku: string }[], locale: Locale): (productId: string) => string {
  return (id) => {
    const p = products.find((x) => x.productId === id);
    return p?.name[locale]?.trim() || Object.values(p?.name ?? {}).find((n) => n.trim()) || (p?.sku ?? "");
  };
}
