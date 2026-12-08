"use client";
/**
 * The one form of a membership plan (`/admin/memberships/plans/new` and `/[productId]`): name and
 * price, free sessions, member discounts, extra benefits, on sale; one save (`savePlan`). Beside
 * it (below it on a narrow screen) the plan as a client reads it. One language at a time: the
 * switch changes every text field and the preview, a dot marks a language with missing texts.
 * Without `pricing.write` name, price and sale are read-only and are not sent.
 */
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { PLAN_DISCOUNT_CATEGORIES, type PlanDiscountCategory } from "@beam/core/credits";
import { isComplete, LOCALES, type Locale, type LocalizedText } from "@beam/core/i18n";
import { Alert, AlertDescription, Button, cn, FormField, Input, NavIcon, Switch, Textarea } from "@beam/ui";
import { savePlan } from "../actions";
import type { Plan } from "../server/plans";
import { errorMessage, fill, type Labels } from "./adjust-dialog";
import { PlanSummary } from "./plan-summary";
import { planLines, priceText, productNames } from "./plan-text";

const PLANS_PATH = "/admin/memberships/plans" as Route;
const MAX_UNITS = 62;
const MAX_LINES = 12;
const DECIMAL = /^\d{1,6}([.,]\d{1,2})?$/;
const LOCALE_NAME: Record<Locale, string> = { "nl-BE": "locale_nl", "fr-BE": "locale_fr", en: "locale_en" };

type DraftBenefit = { key: string; id?: string; text: LocalizedText };
type DraftProduct = { key: string; productId: string; pct: string };
type Draft = {
  name: LocalizedText;
  description: LocalizedText;
  price: string;
  interval: "month" | "year";
  isActive: boolean;
  dayUnits: number;
  nightUnits: number;
  choice: "both" | "either";
  discounts: Record<PlanDiscountCategory, string>;
  products: DraftProduct[];
  benefits: DraftBenefit[];
};

/** "39,50" or "39.50" as a number; null when it is not an amount. */
const decimal = (s: string) => (DECIMAL.test(s.trim()) ? Number(s.trim().replace(",", ".")) : null);
const percentage = (s: string) => {
  const n = decimal(s);
  return n === null || n > 100 ? null : n;
};

function draftOf(plan: Plan | null, locale: Locale): Draft {
  const text = (n: number) => (locale === "en" ? String(n) : String(n).replace(".", ","));
  const amount = plan?.amountCents ?? null;
  return {
    name: plan?.name ?? {},
    description: plan?.description ?? {},
    price: amount === null ? "" : amount % 100 === 0 ? String(amount / 100) : (amount / 100).toFixed(2).replace(".", locale === "en" ? "." : ","),
    interval: plan?.interval ?? "year",
    isActive: plan?.isActive ?? false,
    dayUnits: plan?.dayUnits ?? 0,
    nightUnits: plan?.nightUnits ?? 0,
    choice: plan?.choice ?? "both",
    discounts: Object.fromEntries(PLAN_DISCOUNT_CATEGORIES.map((c) => [c, plan?.discounts[c] ? text(plan.discounts[c]) : ""])) as Record<PlanDiscountCategory, string>,
    products: (plan?.productDiscounts ?? []).map((d) => ({ key: d.productId, productId: d.productId, pct: text(d.pct) })),
    benefits: (plan?.benefits ?? []).map((b) => ({ key: b.id, id: b.id, text: b.text })),
  };
}

export function PlanEditor({
  plan,
  products,
  canPrice,
  locale,
  labels: l,
  texts,
}: {
  /** null = a new plan. */
  plan: Plan | null;
  products: { productId: string; name: LocalizedText; sku: string }[];
  canPrice: boolean;
  locale: Locale;
  labels: Labels;
  /** `credits.plan_text` in each language, for the preview. */
  texts: Record<Locale, Labels>;
}) {
  const router = useRouter();
  const [d, setDraft] = useState(() => draftOf(plan, locale));
  const [lang, setLang] = useState<Locale>(locale);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = (k: string, params?: Record<string, string | number>) => fill(l[`admin.plans.${k}`], params);
  const set = (patch: Partial<Draft>) => setDraft((old) => ({ ...old, ...patch }));
  const languages = [locale, ...LOCALES.filter((x) => x !== locale)];
  const languageName = (x: Locale) => l[`admin.common.${LOCALE_NAME[x]}`] ?? x;
  const hasMembers = plan?.hasMembers ?? false;
  /** What the shop shows needs its description in every language (commerce's rule for a product on sale). */
  const needsDescription = d.isActive && (plan?.isShopVisible ?? true);

  /** The texts that must exist in `x`, with the key of their field. */
  const missingIn = (x: Locale): string[] => [
    ...(canPrice && !isComplete(d.name, [x]) ? ["name"] : []),
    ...(canPrice && needsDescription && !isComplete(d.description, [x]) ? ["description"] : []),
    ...d.benefits.filter((b) => !isComplete(b.text, [x])).map((b) => b.key),
  ];

  /** "Fill this in" only where the text is still missing in the language on screen. */
  const textError = (key: string, text: LocalizedText) => (errors[key] && !isComplete(text, [lang]) ? errors[key] : undefined);

  const say = (k: string, params?: Record<string, string | number>) => fill(texts[lang][`plan_text.${k}`], params);
  const amount = decimal(d.price);
  const preview = {
    name: d.name[lang]?.trim() || p("preview_name"),
    price: amount === null ? "–" : priceText(Math.round(amount * 100), d.interval, lang, say),
    description: d.description[lang]?.trim(),
    lines: planLines(
      {
        ...d,
        discounts: Object.fromEntries(PLAN_DISCOUNT_CATEGORIES.map((c) => [c, percentage(d.discounts[c]) ?? 0])) as Record<PlanDiscountCategory, number>,
        productDiscounts: d.products.filter((x) => x.productId).map((x) => ({ productId: x.productId, pct: percentage(x.pct) ?? 0 })),
      },
      lang,
      say,
      productNames(products, lang),
    ),
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const found: Record<string, string> = {};
    const price = canPrice ? amount : null;
    if (canPrice && !price) found.price = p("error_price");
    for (const c of PLAN_DISCOUNT_CATEGORIES) if (d.discounts[c].trim() && percentage(d.discounts[c]) === null) found[c] = p("error_pct");
    for (const x of d.products) {
      if (!x.productId) found[x.key] = p("error_product");
      else if (percentage(x.pct) === null) found[x.key] = p("error_pct");
    }
    // The language on screen first, then the others: the form opens the one that is incomplete.
    const incomplete = [lang, ...languages.filter((x) => x !== lang)].find((x) => missingIn(x).length > 0);
    if (incomplete) for (const key of missingIn(incomplete)) found[key] = p("error_required");
    setErrors(found);
    setError(null);
    if (Object.keys(found).length > 0) {
      if (incomplete) setLang(incomplete);
      setError(incomplete && incomplete !== lang ? p("error_language", { language: languageName(incomplete) }) : (l["errors.validation"] ?? ""));
      return;
    }
    setBusy(true);
    try {
      const r = await savePlan({
        productId: plan?.productId ?? null,
        version: plan?.version ?? "",
        ...(price ? { sale: { name: d.name, description: d.description, amountCents: Math.round(price * 100), interval: d.interval, isActive: d.isActive } } : {}),
        dayUnits: d.dayUnits,
        nightUnits: d.nightUnits,
        choice: d.choice,
        discounts: Object.fromEntries(PLAN_DISCOUNT_CATEGORIES.map((c) => [c, percentage(d.discounts[c]) ?? 0])) as Record<PlanDiscountCategory, number>,
        productDiscounts: d.products.map((x) => ({ productId: x.productId, pct: percentage(x.pct)! })),
        benefits: d.benefits.map((b) => ({ ...(b.id ? { id: b.id } : {}), text: b.text })),
      });
      if (r.ok) {
        router.push(PLANS_PATH);
        router.refresh();
        return; // The button stays busy until the overview is there: no second plan by a double click.
      }
      setError(errorMessage(r.error, l));
    } catch {
      setError(l["errors.generic"] ?? "");
    }
    setBusy(false);
  }

  const languageSwitch = (
    <div role="group" aria-label={p("language")} className="flex gap-0.5 rounded-lg border border-border bg-muted p-0.5">
      {languages.map((x) => {
        const missing = missingIn(x).length > 0;
        return (
          <button
            key={x}
            type="button"
            aria-pressed={x === lang}
            onClick={() => setLang(x)}
            className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[0.75rem] font-medium", x === lang ? "bg-card text-foreground shadow-[var(--bo-shadow)]" : "text-muted-foreground hover:text-foreground")}
          >
            {languageName(x)}
            {missing ? (
              <>
                <span aria-hidden="true" title={p("language_missing")} className="size-1.5 rounded-full bg-[var(--status-warn-solid)]" />
                <span className="sr-only">({p("language_missing")})</span>
              </>
            ) : null}
          </button>
        );
      })}
    </div>
  );

  const moveBenefit = (from: number, to: number) => {
    const next = [...d.benefits];
    next.splice(to, 0, ...next.splice(from, 1));
    set({ benefits: next });
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid max-w-5xl items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="divide-y divide-border rounded-xl border border-border bg-card shadow-[var(--bo-shadow)]">
        <Section title={p("name_price")} aside={languageSwitch}>
          {canPrice ? null : <p className="text-[0.75rem] text-muted-foreground">{p("read_only")}</p>}
          <FormField label={p("name")} error={textError("name", d.name) ?? null} required>
            <Input lang={lang} value={d.name[lang] ?? ""} maxLength={120} readOnly={!canPrice} onChange={(e) => set({ name: { ...d.name, [lang]: e.target.value } })} />
          </FormField>
          <FormField label={p("description")} error={needsDescription ? (textError("description", d.description) ?? null) : null} required={needsDescription}>
            <Textarea lang={lang} rows={2} value={d.description[lang] ?? ""} maxLength={1000} readOnly={!canPrice} onChange={(e) => set({ description: { ...d.description, [lang]: e.target.value } })} />
          </FormField>
          <div className="grid gap-1.5">
            <div className="flex flex-wrap items-start gap-3">
              <FormField label={`${p("price")} (€)`} error={errors.price ?? null} required className="w-40">
                <Input value={d.price} inputMode="decimal" autoComplete="off" readOnly={!canPrice} onChange={(e) => set({ price: e.target.value })} />
              </FormField>
              <FormField label={p("period")} className="w-40">
                <select value={d.interval} disabled={!canPrice || hasMembers} onChange={(e) => set({ interval: e.target.value as Draft["interval"] })}>
                  <option value="month">{p("per_month")}</option>
                  <option value="year">{p("per_year")}</option>
                </select>
              </FormField>
            </div>
            {canPrice && plan ? (
              <p className="text-[0.75rem] text-muted-foreground">
                {hasMembers ? `${p("period_locked")} ` : null}
                <Link href={`/admin/products/${plan.productId}` as Route} className="font-medium underline-offset-2 hover:text-foreground hover:underline">
                  {p("price_history")}
                </Link>
              </p>
            ) : null}
          </div>
        </Section>

        <Section title={p(d.interval === "year" ? "free_year" : "free_month")}>
          <div className="grid gap-2">
            <Stepper label={p("day")} value={d.dayUnits} onChange={(dayUnits) => set({ dayUnits })} less={p("less", { what: p("day") })} more={p("more", { what: p("day") })} />
            <Stepper label={p("night")} value={d.nightUnits} onChange={(nightUnits) => set({ nightUnits })} less={p("less", { what: p("night") })} more={p("more", { what: p("night") })} />
          </div>
          {d.dayUnits > 0 && d.nightUnits > 0 ? (
            <>
              <fieldset className="grid gap-2 sm:grid-cols-2">
                <legend className="mb-1.5 font-medium">{p("choice")}</legend>
                {(["both", "either"] as const).map((c) => (
                  <label key={c} className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 has-checked:border-primary">
                    <input type="radio" name="choice" value={c} checked={d.choice === c} onChange={() => set({ choice: c })} className="mt-0.5" />
                    <span className="grid gap-0.5">
                      <span className="font-medium">{p(c)}</span>
                      {c === "either" ? <span className="text-[0.75rem] text-muted-foreground">{p("either_hint")}</span> : null}
                    </span>
                  </label>
                ))}
              </fieldset>
              <p className="text-[0.75rem] text-muted-foreground">{p("mixed_vat")}</p>
            </>
          ) : null}
        </Section>

        <Section title={p("discounts")}>
          <div className="grid gap-2">
            {PLAN_DISCOUNT_CATEGORIES.map((c) => (
              <PercentRow key={c} label={l[`enum.discount_scope.${c}`] ?? c} value={d.discounts[c]} error={errors[c]} onChange={(pct) => set({ discounts: { ...d.discounts, [c]: pct } })} />
            ))}
            {d.products.map((x) => {
              const change = (patch: Partial<DraftProduct>) => set({ products: d.products.map((o) => (o.key === x.key ? { ...o, ...patch } : o)) });
              const nameOf = productNames(products, locale);
              return (
                <div key={x.key} className="grid gap-1">
                  <div className="flex items-center gap-2">
                    <select aria-label={p("product")} aria-invalid={errors[x.key] && !x.productId ? true : undefined} aria-describedby={errors[x.key] ? `${x.key}-error` : undefined} value={x.productId} onChange={(e) => change({ productId: e.target.value })} className="min-w-0 flex-1">
                      <option value="">{p("choose_product")}</option>
                      {products
                        .filter((o) => o.productId === x.productId || !d.products.some((other) => other.productId === o.productId))
                        .map((o) => (
                          <option key={o.productId} value={o.productId}>
                            {nameOf(o.productId)}
                          </option>
                        ))}
                    </select>
                    <PercentInput aria-label={p("product_pct")} aria-invalid={errors[x.key] && x.productId ? true : undefined} aria-describedby={errors[x.key] ? `${x.key}-error` : undefined} value={x.pct} onChange={(pct) => change({ pct })} />
                    <RemoveButton label={p("remove", { what: x.productId ? nameOf(x.productId) : p("product") })} onClick={() => set({ products: d.products.filter((o) => o.key !== x.key) })} />
                  </div>
                  <FieldError id={`${x.key}-error`} text={errors[x.key]} />
                </div>
              );
            })}
          </div>
          {d.products.length < Math.min(MAX_LINES, products.length) ? (
            <AddButton onClick={() => set({ products: [...d.products, { key: crypto.randomUUID(), productId: "", pct: "" }] })}>{p("add_product")}</AddButton>
          ) : null}
        </Section>

        <Section title={p("benefits")} aside={d.benefits.length > 0 ? languageSwitch : null}>
          {d.benefits.length > 0 ? (
            <ol className="grid gap-2">
              {d.benefits.map((b, i) => {
                const what = b.text[locale]?.trim() || p("benefit", { n: i + 1 });
                const missing = textError(b.key, b.text);
                return (
                  <li key={b.key} className="grid gap-1">
                    <div className="flex items-center gap-1">
                      <Input
                        aria-label={p("benefit", { n: i + 1 })}
                        aria-invalid={missing ? true : undefined}
                        aria-describedby={missing ? `${b.key}-error` : undefined}
                        lang={lang}
                        value={b.text[lang] ?? ""}
                        maxLength={200}
                        autoFocus={!b.id}
                        onChange={(e) => set({ benefits: d.benefits.map((o) => (o.key === b.key ? { ...o, text: { ...o.text, [lang]: e.target.value } } : o)) })}
                        className="mr-1 flex-1"
                      />
                      <IconButton label={p("up", { what })} disabled={i === 0} onClick={() => moveBenefit(i, i - 1)}>
                        <NavIcon icon="arrow-up" className="size-4" />
                      </IconButton>
                      <IconButton label={p("down", { what })} disabled={i === d.benefits.length - 1} onClick={() => moveBenefit(i, i + 1)}>
                        <NavIcon icon="arrow-up" className="size-4 rotate-180" />
                      </IconButton>
                      <RemoveButton label={p("remove", { what })} onClick={() => set({ benefits: d.benefits.filter((o) => o.key !== b.key) })} />
                    </div>
                    <FieldError id={`${b.key}-error`} text={missing} />
                  </li>
                );
              })}
            </ol>
          ) : null}
          {d.benefits.length < MAX_LINES ? <AddButton onClick={() => set({ benefits: [...d.benefits, { key: crypto.randomUUID(), text: {} }] })}>{p("add_benefit")}</AddButton> : null}
        </Section>

        <section className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="grid gap-0.5">
            <h2 id="plan-on-sale" className="text-[0.9375rem] font-semibold">
              {p("on_sale")}
            </h2>
            <p id="plan-on-sale-text" className="text-[0.8125rem] text-muted-foreground">
              {p(!d.isActive ? "sale_off" : (plan?.isShopVisible ?? true) ? "sale_online" : "sale_desk")}
            </p>
          </div>
          <Switch aria-labelledby="plan-on-sale" aria-describedby="plan-on-sale-text" checked={d.isActive} disabled={!canPrice} onCheckedChange={(isActive) => set({ isActive })} />
        </section>
      </div>

      <aside className="grid gap-4 lg:sticky lg:top-4">
        <section aria-labelledby="plan-preview" className="grid gap-3 rounded-xl border border-border bg-card p-5 shadow-[var(--bo-shadow)]">
          <h2 id="plan-preview" className="text-[0.75rem] font-medium text-muted-foreground">
            {p("preview")}
          </h2>
          <div lang={lang}>
            <PlanSummary as="h3" {...preview} empty={p("nothing")} />
          </div>
        </section>
        {hasMembers ? (
          <section aria-labelledby="plan-members" className="grid gap-1.5 px-1 text-[0.75rem] text-muted-foreground">
            <h2 id="plan-members" className="text-[0.8125rem] font-semibold text-foreground">
              {p("current_members")}
            </h2>
            <p>{p("at_once")}</p>
            <p>{p("at_renewal")}</p>
          </section>
        ) : null}
        {error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex items-center gap-2">
          <Button type="submit" disabled={busy} className="flex-1">
            {busy ? l["admin.common.saving"] : l["admin.common.save"]}
          </Button>
          <Button asChild variant="ghost">
            <Link href={PLANS_PATH}>{l["admin.common.cancel"]}</Link>
          </Button>
        </div>
      </aside>
    </form>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-4 px-5 py-4">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-[0.9375rem] font-semibold">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Stepper({ label, value, onChange, less, more }: { label: string; value: number; onChange: (n: number) => void; less: string; more: string }) {
  const id = useId();
  const change = (n: number) => onChange(Math.min(MAX_UNITS, Math.max(0, n)));
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id}>{label}</label>
      <div className="flex items-center gap-1">
        <IconButton label={less} disabled={value === 0} onClick={() => change(value - 1)}>
          −
        </IconButton>
        <Input id={id} value={value} inputMode="numeric" autoComplete="off" onChange={(e) => change(Number(e.target.value.replace(/\D/g, "").slice(0, 3)))} className="w-14 text-center tabular-nums" />
        <IconButton label={more} disabled={value === MAX_UNITS} onClick={() => change(value + 1)}>
          +
        </IconButton>
      </div>
    </div>
  );
}

function PercentInput({ value, onChange, ...rest }: { value: string; onChange: (pct: string) => void; id?: string; "aria-label"?: string; "aria-invalid"?: true | undefined; "aria-describedby"?: string | undefined }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
      <Input value={value} inputMode="decimal" autoComplete="off" placeholder="0" onChange={(e) => onChange(e.target.value)} className="w-16 text-right text-foreground tabular-nums" {...rest} />%
    </span>
  );
}

function PercentRow({ label, value, error, onChange }: { label: string; value: string; error: string | undefined; onChange: (pct: string) => void }) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id}>{label}</label>
        <PercentInput id={id} value={value} onChange={onChange} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
      </div>
      <FieldError id={`${id}-error`} text={error} />
    </div>
  );
}

function FieldError({ id, text }: { id: string; text: string | undefined }) {
  return text ? (
    <p id={id} data-slot="form-field-error">
      {text}
    </p>
  ) : null;
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="text-muted-foreground">
      {children}
    </Button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IconButton label={label} onClick={onClick}>
      ×
    </IconButton>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} className="w-fit">
      <NavIcon icon="plus" className="size-4" />
      {children}
    </Button>
  );
}
