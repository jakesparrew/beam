import Link from "next/link";
import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { products } from "@beam/db/schema";
import type { Locale, LocalizedText } from "@beam/core/i18n";
import { requireStaff } from "@/lib/auth";
import { asc, getAppDb } from "@/lib/ctx";
import { adminLocale, translator } from "@/lib/i18n";
import { setVatRateByKind } from "@/modules/commerce/actions";
import { PageHeader, StatusPill, Surface } from "@/modules/platform/ui/admin-kit";
import { BackLink } from "@/modules/platform/ui/admin-list-kit";

const KINDS = ["session", "night", "package", "membership", "ticket", "item"] as const;
const RATES = [0, 6, 12, 21] as const;
const HERE = "/admin/settings/vat";
const show = (t: LocalizedText | null, l: Locale) => t?.[l] || t?.["nl-BE"] || t?.en || t?.["fr-BE"] || "";

/**
 * `/admin/settings/vat` (`pricing.write`, owner review December 2026): where the VAT rates are
 * set. Every product keeps its own rate (also on its product page); here one rate is applied to
 * every product of a type. Orders and invoices already made keep the rate they were sold at.
 */
export default async function VatRatesPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  await requireStaff({ permission: "pricing.write" });
  const locale = await adminLocale();
  const tr = translator(locale);
  const { done } = await searchParams;
  const db = await getAppDb();
  const rows = await db
    .select({ id: products.id, kind: products.kind, name: products.name, sku: products.sku, vat: products.vatRatePct, isActive: products.isActive })
    .from(products)
    .orderBy(asc(products.sortOrder), asc(products.sku));

  async function apply(formData: FormData) {
    "use server";
    const raw = formData.get("kind");
    const kind = (typeof raw === "string" ? raw : "") as (typeof KINDS)[number];
    const vatRatePct = Number(formData.get("vat")) as (typeof RATES)[number];
    const res = await setVatRateByKind({ kind, vatRatePct });
    revalidatePath(HERE);
    redirect(`${HERE}?done=${res.ok ? kind : "error"}` as Route);
  }

  return (
    <div className="grid max-w-4xl gap-4">
      <BackLink href="/admin/settings">{tr("platform.settings.title")}</BackLink>
      <PageHeader title={tr("commerce.vat.title")} description={tr("commerce.vat.intro")} />
      {done ? (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {done === "error" ? tr("platform.errors.validation") : tr("commerce.vat.saved", { kind: tr(`commerce.product_kind.${done}`) })}
        </p>
      ) : null}
      {KINDS.map((kind) => {
        const list = rows.filter((r) => r.kind === kind);
        if (!list.length) return null;
        const rates = [...new Set(list.map((r) => Number(r.vat)))];
        return (
          <Surface key={kind} className="grid gap-3" data-testid={`vat-${kind}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">{tr(`commerce.product_kind.${kind}`)}</h2>
                {rates.map((r) => (
                  <StatusPill key={r} tone={rates.length > 1 ? "warn" : "muted"}>
                    {r} %
                  </StatusPill>
                ))}
              </div>
              <form action={apply} className="flex items-center gap-2">
                <input type="hidden" name="kind" value={kind} />
                <select name="vat" defaultValue={String(rates[0] ?? 6)} aria-label={tr("commerce.admin_products.field_vat")} className="h-9 rounded-lg border border-input bg-background px-2 text-sm">
                  {RATES.map((r) => (
                    <option key={r} value={r}>
                      {r} %
                    </option>
                  ))}
                </select>
                <button type="submit" className="h-9 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90">
                  {tr("commerce.vat.apply", { n: list.length })}
                </button>
              </form>
            </div>
            <ul className="divide-y divide-border rounded-xl border border-border text-sm">
              {list.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <Link href={`/admin/products/${p.id}` as Route} className={p.isActive ? "hover:underline" : "text-muted-foreground hover:underline"}>
                    {show(p.name, locale)} <span className="text-xs text-muted-foreground">{p.sku}</span>
                  </Link>
                  <span className="tabular-nums">{Number(p.vat)} %</span>
                </li>
              ))}
            </ul>
          </Surface>
        );
      })}
      <p className="text-sm text-muted-foreground">{tr("commerce.vat.voucher_note")}</p>
    </div>
  );
}
