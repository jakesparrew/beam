/**
 * `pricing_table` block (rules 25-26): prices from commerce only, VAT included, formatted per
 * locale; "Members: <amount>" when the product has a member price version or a member discount
 * and the block asks for it; a Book link for single sessions, a Buy link into the booking flow for
 * day and night packages and into commerce's guest checkout for the rest (`buyPath`; rule 31, D56).
 * Inactive products were left out by `getPricingRows`.
 * Rendered as price cards: what you get, the price large, the price per session or night for
 * packages, and the button.
 */
import { formatMoney } from "@beam/core/i18n";
import { buyPath } from "../../../server/urls";
import { goldButtonClass, sectionHeadingClass, type BlockContext, type BlockOf, type Tr } from "../block-renderer";

/** Validity in months when it is a whole-ish number of months (548 days = 18 months). */
const monthsOf = (days: number) => (days >= 60 ? Math.round(days / 30.44) : null);

/** "18 maanden geldig", or "30 dagen geldig" below two months; the portal shop says it the same way. */
export function validityLabel(tr: Tr, days: number): string {
  const months = monthsOf(days);
  return months ? tr("site.blocks.pricing.validityMonths", { months }) : tr("site.blocks.pricing.validity", { days });
}

export function PricingTableBlockView({ block, ctx }: { block: BlockOf<"pricing_table">; ctx: BlockContext }) {
  const rows = ctx.data.pricing[block.id] ?? [];
  if (!rows.length) return null;
  const { tr, locale } = ctx;
  const cols = rows.length === 1 ? "sm:max-w-md" : rows.length === 2 ? "sm:grid-cols-2" : rows.length === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-2 lg:grid-cols-3";
  return (
    <div className="space-y-8">
      {block.heading ? <h2 className={sectionHeadingClass}>{block.heading}</h2> : null}
      <ul className={`grid gap-4 ${cols}`}>
        {rows.map((row) => {
          const isCredit = row.creditUnits && (row.creditKind === "day" || row.creditKind === "night");
          const night = row.creditKind === "night";
          const perUnit = isCredit && row.creditUnits! > 1 ? Math.round(row.publicCents / row.creditUnits!) : null;
          return (
            <li key={row.productId} data-product={row.sku} className="flex flex-col rounded-[1.75rem] border border-border bg-card p-6 transition hover:border-[#d1a64a] hover:shadow-md">
              <h3 className="text-lg font-semibold">{row.name}</h3>
              {row.description ? (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{row.description}</p>
              ) : isCredit ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  {tr(night ? "site.blocks.pricing.nights" : "site.blocks.pricing.sessions", { count: row.creditUnits! })}
                </p>
              ) : null}
              <p className="font-display mt-6 text-5xl leading-none" data-price="public">
                {formatMoney(row.publicCents, locale)}
              </p>
              {perUnit !== null ? (
                <p className="mt-2 text-sm font-medium text-[#d1a64a]">
                  {tr(night ? "site.blocks.pricing.perNight" : "site.blocks.pricing.perSession", { amount: formatMoney(perUnit, locale) })}
                </p>
              ) : null}
              {block.showMemberPrice && row.memberCents !== null ? (
                <p className="mt-2 text-sm font-medium" data-price="member">
                  {tr("site.blocks.pricing.members", { amount: formatMoney(row.memberCents, locale) })}
                </p>
              ) : null}
              <ul className="mt-5 mb-6 space-y-1.5 border-t border-border pt-4 text-sm text-muted-foreground">
                {row.validityDays && !row.description ? (
                  <li>{validityLabel(tr, row.validityDays)}</li>
                ) : null}
                <li>{tr("site.blocks.pricing.vatIncluded")}</li>
              </ul>
              <a href={buyPath(locale, row, ctx.data.pagePath)} className={`${goldButtonClass} mt-auto`}>
                {tr(row.kind === "session" || row.kind === "night" ? "site.blocks.pricing.book" : "site.blocks.pricing.buy")}
                <span className="sr-only">: {row.name}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
