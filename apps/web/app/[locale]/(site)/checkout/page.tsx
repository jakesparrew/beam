import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { formatMoney, localeFromSegment, URL_SEGMENT } from "@beam/core/i18n";
import { actorFromSession, appUrl, getSession } from "@/lib/auth";
import { knownVisitorDetails } from "@/lib/visitor-details";
import { getAppDb } from "@/lib/ctx";
import { translator } from "@/lib/i18n";
import { placeOrder, startCheckout, updateCheckout } from "@/modules/commerce/actions";
import { getCheckout, getShopProduct, readViewer } from "@/modules/commerce/queries";
import { bookingKindOfSku, landingPathFrom } from "@/modules/commerce/server/checkouts";
import { GuestDetailsFields, guestDetailsFrom } from "@/modules/commerce/ui/guest-details";
import { Basket, basketErrorFrom, billingDetailsFrom, ErrorSummary, errorQuery, itemsAfterUpdate, LoginForMemberPrices, termsUrlFor } from "@/modules/commerce/ui/basket";
import { PaymentNote } from "@/modules/commerce/ui/pay-order";
import { buyPath } from "@/modules/site/server/urls";
import { goldButtonClass } from "@/modules/site/ui/public/block-renderer";
import { BookSteps, BUY_STEPS, SummaryAside } from "@/modules/site/ui/public/book-flow";

type Search = { sku?: string; from?: string; checkout?: string; error?: string; field?: string };

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/**
 * `/[locale]/checkout` (section 5.3): the guest checkout of site buy links `?sku=...&from=<page>`
 * (packages, memberships, vouchers and items; a single session or night goes to `/book`), in the
 * look of the booking flow: steps, the form, and the order with its total beside it. A day or night
 * package also offers to pick its first moment in the same payment. The details step (email, full name and phone, owner's review 8) comes first and creates the checkout row (with `landing_path` from `from`, else the
 * same-origin Referer); then the same basket as the portal, with terms, the company invoice box
 * and "Log in for member prices" (a guest quotes as public, edge case 23).
 */
export default async function SiteCheckoutPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Search> }) {
  const { locale: segment } = await params;
  const locale = localeFromSegment(segment);
  if (!locale) notFound();
  const sp = await searchParams;
  const tr = translator(locale);
  const seg = URL_SEGMENT[locale];
  const session = await getSession();
  const actor = actorFromSession(session);
  const signedIn = actor?.kind === "customer" ? actor : null;
  const viewer = await readViewer(actor);
  const db = await getAppDb();
  const error = basketErrorFrom(sp);
  const money = (cents: number) => formatMoney(cents, locale);
  const card = "rounded-[2rem] border border-border bg-card p-6 sm:p-10";
  const shell = (step: 2 | 3, children: React.ReactNode, aside: React.ReactNode = null) => (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <BookSteps current={step} steps={BUY_STEPS} tr={tr} />
      <div className="grid gap-8 lg:grid-cols-[1fr_24rem]">
        <div className="grid min-w-0 content-start gap-6">
          <h1 id="checkout-title" className="font-display text-4xl sm:text-5xl">
            {tr("commerce.checkout.title")}
          </h1>
          {children}
        </div>
        {aside}
      </div>
    </div>
  );
  const summary = (o: { night: boolean; title: string; facts: string[]; lines: { label: string; amount: string }[]; totalCents: number | null }) => (
    <SummaryAside
      kind={o.night ? "night" : "day"}
      heading={tr("site.bookFlow.pay.summary")}
      title={o.title}
      when={o.facts}
      lines={o.lines}
      total={o.totalCents === null ? null : { label: tr("site.bookFlow.summary.total"), amount: money(o.totalCents) }}
      trust={[tr("site.bookFlow.trust.secure"), tr("site.bookFlow.trust.email"), tr("site.bookFlow.trust.help")]}
    />
  );

  const view = sp.checkout ? await getCheckout(db, sp.checkout, viewer, locale) : null;
  if (view && (view.status === "started" || view.status === "abandoned") && view.lines.length) {
    const current = view;
    // Inline server actions may capture only serialisable values (strings, plain data): a captured
    // helper function made the whole checkout page fail to render (final e2e gate).
    const herePath = `/${seg}/checkout?checkout=${current.checkoutId}`;
    async function update(fd: FormData) {
      "use server";
      const items = itemsAfterUpdate(current.lines.map((l) => l.item), fd);
      if (!items.length) redirect(`/${seg}` as never);
      const result = await updateCheckout({ checkoutId: current.checkoutId, items, promoCode: str(fd, "promoCode") || null });
      redirect((result.ok ? herePath : `${herePath}&${errorQuery(result.error)}`) as never);
    }
    async function place(fd: FormData) {
      "use server";
      const billingDetails = billingDetailsFrom(fd);
      const expected = Number(str(fd, "expectedTotalCents"));
      const result = await placeOrder({
        checkoutId: current.checkoutId,
        clientKey: str(fd, "clientKey"),
        useEuroCredit: fd.get("useEuroCredit") === "1",
        acceptTerms: fd.get("acceptTerms") === "1" ? true : undefined,
        ...(Number.isInteger(expected) ? { expectedTotalCents: expected } : {}),
        ...(billingDetails ? { billingDetails } : {}),
      });
      if (!result.ok) redirect(`${herePath}&${errorQuery(result.error)}` as never);
      redirect(result.data.redirectUrl as never);
    }
    const loginHref = `/${seg}/account/login?returnTo=${encodeURIComponent(`/${seg}/checkout?checkout=${current.checkoutId}`)}`;
    // Only loose items and vouchers are bought by the piece; a package or membership is one purchase.
    const byPiece = current.lines.some((l) => l.kind === "item" || l.kind === "voucher");
    const first = await getShopProduct(db, { productId: current.lines[0]!.productId, personId: signedIn?.personId ?? null, locale, channel: "site", requireShopVisible: false });
    return shell(
      3,
      <>
        {current.isGuest ? (
          <p className="text-sm">
            {current.email} · <LoginForMemberPrices locale={locale} href={loginHref} />
          </p>
        ) : null}
        <div className={`${card} grid gap-6`}>
          <Basket locale={locale} view={current} error={error} updateAction={update} placeAction={place} termsUrl={await termsUrlFor(locale)} editable={byPiece} />
          <PaymentNote locale={locale} />
        </div>
      </>,
      summary({
        night: first?.creditKind === "night",
        title: current.lines[0]!.name,
        facts: first?.description ? [first.description] : [],
        lines: current.lines.map((l) => ({ label: l.quantity > 1 ? `${l.quantity} × ${l.name}` : l.name, amount: money(l.lineTotalCents) })),
        totalCents: current.quote.totalCents,
      }),
    );
  }

  const product = sp.sku ? await getShopProduct(db, { sku: sp.sku, personId: signedIn?.personId ?? null, locale, channel: "site", requireShopVisible: false }) : null;
  if (!product || product.isCustomAmount) {
    const bookKind = sp.sku && !product ? await bookingKindOfSku(db, sp.sku) : null;
    if (bookKind) redirect(`/${seg}/book?kind=${bookKind}` as never);
    return shell(
      2,
      <>
        <ErrorSummary locale={locale} error={error} />
        <p role="status">{tr(sp.sku || sp.checkout ? "commerce.shop.not_available" : "commerce.checkout.empty")}</p>
        <a href={`/${seg}${product?.isCustomAmount ? "/gift" : ""}`} className="underline">
          {tr("commerce.return.go_home")}
        </a>
      </>,
    );
  }

  const productId = product.productId;
  const referer = (await headers()).get("referer");
  const landingPath = landingPathFrom(sp.from, referer, appUrl("/"));
  async function begin(fd: FormData) {
    "use server";
    const result = await startCheckout({
      channel: "site",
      items: [{ productId, quantity: 1 }],
      locale,
      ...(landingPath ? { landingPath } : {}),
      ...guestDetailsFrom(fd),
    });
    if (!result.ok) redirect(`/${seg}/checkout?sku=${encodeURIComponent(sp.sku ?? "")}&${errorQuery(result.error)}` as never);
    redirect(`/${seg}/checkout?checkout=${result.data.checkoutId}` as never);
  }
  // Owner's review 8: a guest gives email, full name and phone, as in the booking flow; someone
  // signed in without a client account (staff) gets what the session knows prefilled.
  const known = signedIn ? {} : await knownVisitorDetails(db, session);
  const detailsError = ["email", "firstName", "lastName", "phone"].includes(error?.field ?? "");
  const units = product.creditUnits ?? 0;
  const night = product.creditKind === "night";
  const firstMoment = buyPath(locale, product, "");
  return shell(
    2,
    <>
      {product.kind === "package" && firstMoment.includes("/book?") ? (
        <section aria-labelledby="book-first" className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#f4ead3] p-6">
          <div className="min-w-0 flex-1 basis-64">
            <h2 id="book-first" className="font-display text-xl">
              {tr("commerce.checkout.book_first")}
            </h2>
            <p className="mt-1 text-sm text-[#212842]/80">{tr("commerce.checkout.book_first_body")}</p>
          </div>
          <a href={firstMoment} className="rounded-full border border-[#212842] px-6 py-3 text-sm font-semibold hover:bg-[#212842]/5" data-testid="book-first">
            {tr("site.bookFlow.s2.title")}
          </a>
        </section>
      ) : null}
      <ErrorSummary locale={locale} error={error && !detailsError ? error : null} />
      <form action={begin} className={`${card} grid gap-6`} aria-labelledby="email-step-title">
        <div>
          <h2 id="email-step-title" className="font-display text-2xl">
            {tr("commerce.checkout.email_title")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {signedIn && session ? tr("site.bookFlow.guest.signedIn", { name: session.user.name ?? session.user.email, email: session.user.email }) : tr("site.bookFlow.guest.intro")}
          </p>
        </div>
        {signedIn ? null : (
          <div className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
            <GuestDetailsFields locale={locale} field={detailsError ? error!.field : null} defaults={known} />
            <div className="grid content-start gap-3 self-start rounded-2xl bg-[#f4ead3] p-6">
              <h3 className="font-semibold">{tr("site.bookFlow.account.existing")}</h3>
              <p className="text-sm text-[#212842]/75">{tr("site.bookFlow.guest.signInBody")}</p>
              <LoginForMemberPrices locale={locale} href={`/${seg}/account/login?returnTo=${encodeURIComponent(`/${seg}/checkout?sku=${sp.sku ?? ""}`)}`} />
            </div>
          </div>
        )}
        <button type="submit" className={`${goldButtonClass} min-h-14 w-full`}>
          {tr("site.bookFlow.guest.submit")}
        </button>
      </form>
    </>,
    summary({
      night,
      title: product.name,
      facts: [
        ...(product.description ? [product.description] : []),
        ...(units > 1 && product.unitCents !== null && product.creditKind !== "euro" ? [tr(night ? "site.blocks.pricing.perNight" : "site.blocks.pricing.perSession", { amount: money(Math.round(product.unitCents / units)) })] : []),
      ],
      lines: product.unitCents === null ? [] : [{ label: product.name, amount: money(product.unitCents) }],
      totalCents: product.unitCents,
    }),
  );
}
