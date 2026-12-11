import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import Link from "next/link";
import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { bookings, orderLines } from "@beam/db/schema";
import { freeCancelUntil } from "@beam/core/booking";
import { URL_SEGMENT, formatDateTime, formatTime, localeFromSegment, pick } from "@beam/core/i18n";
import { Badge, buttonVariants, cn } from "@beam/ui";
import { requireCustomer } from "@/lib/auth";
import { NotFoundError, eq, getAppDb } from "@/lib/ctx";
import { softTranslator, translator } from "@/lib/i18n";
import { getSetting } from "@/lib/settings";
import { addMyGuest, cancelMyBooking } from "@/modules/booking/actions";
import { transferMyBooking } from "@/modules/booking/actions/transfer";
import { getEventAccess, getMyBooking } from "@/modules/booking/queries";
import { GuestFields } from "@/modules/booking/ui/portal/guest-fields";
import { PolicyNote } from "@/modules/booking/ui/portal/policy-note";
import { QrCard } from "@/modules/booking/ui/portal/qr-card";
import { KindArt, KindChip, bookingLook } from "@/modules/booking/ui/portal/booking-look";
import { NetworkingPanel } from "@/modules/booking/ui/portal/networking-panel";
import { getNetworking } from "@/modules/booking/server/networking";
import { getPageUrl } from "@/modules/site/api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DONE = { booked: "booked_ok", cancelled: "cancelled_ok", rescheduled: "rescheduled_ok", guest: "guest_added" } as const;

/** One fact of the booking as a small tile (where, status, payment, guests). */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};

/**
 * `/[locale]/account/bookings/[id]` (booking spec 5.2, R28-R31, R54-R56): the QR code for
 * reception, the session, guests, payment and the policy ("Free cancellation until ..." or
 * "Cancelling now keeps the session used"); cancel behind a confirmation that states the
 * outcome, reschedule, invite a guest and "Add to calendar". A cancelled booking is read-only;
 * a reserved one shows "Awaiting payment until {time}" with "Complete payment" and no cancel;
 * a pay-at-desk one shows "Pay at reception".
 */
export default async function MyBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const { locale: seg, id } = await params;
  const locale = localeFromSegment(seg);
  if (!locale || !UUID.test(id)) notFound();
  const actor = await requireCustomer(locale);
  const me = actor.personId;
  const tr = translator(locale);
  const soft = softTranslator(locale);
  const { error, done } = await searchParams;
  const db = await getAppDb();
  const b = await getMyBooking(db, me, id).catch((e: unknown) => {
    if (e instanceof NotFoundError) return null;
    throw e;
  });
  if (!b) notFound();
  const rules = await getSetting(db, "booking_rules");
  // Owner requirement 5: the WebinarGeek link and the released materials of an event or webinar.
  const access = b.kind === "event" ? await getEventAccess(db, id) : { joinUrl: null, materials: [] };
  // Plan 4.6: "meet the other guests", only on the person's own seat at an event with networking on.
  const networking = b.kind === "event" && b.personId === me && !b.isGuest ? await getNetworking(db, me, b.sessionId) : null;
  // House rules and preparation, for a day or night visit that is still to come.
  const visitPage = b.kind === "event" ? null : await getPageUrl(db, { slug: "your-visit" }, locale);
  const now = new Date();
  const here = `/${URL_SEGMENT[locale]}/account/bookings/${id}`;
  const listHref = `/${URL_SEGMENT[locale]}/account/bookings`;

  const [line] =
    b.status === "reserved"
      ? await db.select({ orderId: orderLines.orderId }).from(bookings).innerJoin(orderLines, eq(orderLines.id, bookings.orderLineId)).where(eq(bookings.id, id))
      : [];

  async function cancel(formData: FormData) {
    "use server";
    const res = await cancelMyBooking({ bookingId: id, expectedVersion: Number(str(formData, "version") ?? 0), includeGuests: formData.get("includeGuests") === "on" });
    if (!res.ok) {
      const reason = res.error.code === "conflict" ? res.error.message : res.error.code;
      redirect(`${here}?error=${encodeURIComponent(reason)}` as Route);
    }
    redirect(`${here}?done=cancelled` as Route);
  }

  async function transfer(formData: FormData) {
    "use server";
    const res = await transferMyBooking({ bookingId: id, email: str(formData, "email") ?? "", firstName: str(formData, "firstName") ?? "", lastName: str(formData, "lastName") ?? "" });
    if (!res.ok) redirect(`${here}?error=${encodeURIComponent(res.error.message)}` as Route);
    redirect(listHref as Route);
  }

  async function invite(formData: FormData) {
    "use server";
    const firstName = str(formData, "guests.0.firstName") ?? "";
    const lastName = str(formData, "guests.0.lastName") ?? "";
    const email = str(formData, "guests.0.email");
    const res = await addMyGuest({
      ownerBookingId: id,
      clientKey: str(formData, "clientKey") ?? randomUUID(),
      guest: {
        firstName,
        lastName,
        ...(email ? { email } : {}),
        ...(formData.get("guests.0.sharesBed") === "on" ? { sharesBed: true } : {}),
        payWith: str(formData, "guests.0.payWith") === "order" ? "order" : "guest",
      },
    });
    if (!res.ok) {
      const reason = res.error.code === "conflict" ? res.error.message : res.error.code;
      redirect(`${here}?error=${encodeURIComponent(reason)}` as Route);
    }
    if ("kind" in res.data) redirect(res.data.redirectTo as Route);
    redirect(`${here}?done=guest` as Route);
  }

  const errorText = error ? (soft(`booking.errors.${error}`) !== `booking.errors.${error}` ? soft(`booking.errors.${error}`) : tr("booking.errors.generic")) : null;
  const doneText = done && done in DONE ? tr(`booking.portalBooking.${DONE[done as keyof typeof DONE]}`) : null;

  const started = b.startsAt.getTime() <= now.getTime();
  const confirmed = b.status === "confirmed";
  const isOwnerRow = b.personId === me && !b.isGuest;
  const iBookedThisGuest = b.personId !== me;
  const freeUntil = freeCancelUntil(b.kind, b.startsAt, rules);
  const inFree = !!freeUntil && now.getTime() < freeUntil.getTime();
  const canCancel = confirmed && !started && b.sessionStatus !== "cancelled";
  const canReschedule = canCancel && inFree && (isOwnerRow || iBookedThisGuest);
  const liveGuests = b.guests.filter((g) => g.status === "confirmed" || g.status === "reserved");
  // Plan 4.2: an event ticket (not a webinar, not paid with credits, no guests of its own) can be passed on until the start.
  const canTransfer = canCancel && isOwnerRow && b.kind === "event" && !access.joinUrl && (b.paidWith === "order" || b.paidWith === "free") && liveGuests.length === 0;
  const canInvite = canCancel && isOwnerRow && rules.max_guests_per_booking > liveGuests.length && b.kind !== "event";
  const outcome = !inFree
    ? tr("booking.portalBooking.cancel_confirm_late")
    : b.paidWith === "order"
      ? tr("booking.portalBooking.cancel_confirm_refund")
      : tr("booking.portalBooking.cancel_confirm_free");
  const policy = inFree ? tr("booking.portalBooking.policy_free", { date: formatDateTime(freeUntil, locale, "full") }) : tr("booking.portalBooking.policy_late");
  const title = pick(b.title, locale);
  const look = bookingLook(b, tr, locale);
  // A webinar has no door: no QR code, the WebinarGeek link instead (owner review, December 2026).
  const online = b.isOnline || !!access.joinUrl;
  const live = b.status !== "cancelled" && b.status !== "late_cancelled";
  const hasAside = (online && live) || (!online && !!b.qrSvg) || (live && !started);

  return (
    <section aria-labelledby="booking-title" className="space-y-5">
      <Link href={`/${URL_SEGMENT[locale]}/account/bookings` as Route} className="text-sm underline">
        {tr("booking.portalBooking.back")}
      </Link>
      <header className="overflow-hidden rounded-3xl border bg-card shadow-sm">
        <KindArt look={look} imageUrl={b.imageFileId ? `/api/public/files/${b.imageFileId}` : null} className="h-36 sm:h-48" />
        <div className="space-y-2 p-5 sm:px-6">
          <KindChip look={look} />
          <h1 id="booking-title" className="text-2xl font-semibold">
            {title}
          </h1>
          <p className="text-muted-foreground first-letter:uppercase">
            {formatDateTime(b.startsAt, locale, "full")} – {formatTime(b.endsAt, locale)}
          </p>
        </div>
      </header>
      {doneText ? (
        <p role="status" className="rounded-md border border-success bg-success/10 p-3" data-testid="booking-done">
          {doneText}
        </p>
      ) : null}
      {errorText ? (
        <p role="alert" className="rounded-md border border-destructive p-3 text-sm" data-testid="booking-error">
          {errorText}
        </p>
      ) : null}

      <div className={cn("grid items-start gap-4", hasAside && "md:grid-cols-[1fr_17rem]")}>
        <dl className="grid content-start gap-3 sm:grid-cols-3">
          {online || b.location ? (
            <Fact label={tr("booking.portalBooking.where")}>{online ? tr("site.blocks.events.online") : b.location}</Fact>
          ) : null}
          <Fact label={tr("booking.portalBooking.status")}>
            <Badge variant={confirmed || b.status === "attended" ? "success" : b.status === "reserved" ? "warning" : "outline"} data-testid="booking-status">
              {tr(`booking.status.${b.status}`)}
            </Badge>
          </Fact>
          <Fact label={tr("booking.portalBooking.payment")}>{b.isPayAtDesk ? tr("booking.portalBooking.pay_at_reception") : tr(`booking.paidWith.${b.paidWith}`)}</Fact>
          {b.guests.length ? (
            <Fact label={tr("booking.portalBooking.guests")}>
              <ul data-testid="booking-guests">
                {b.guests.map((g) => (
                  <li key={g.id}>
                    {[g.firstName, g.lastName].filter(Boolean).join(" ")} · {tr(`booking.status.${g.status}`)}
                  </li>
                ))}
              </ul>
            </Fact>
          ) : null}
        </dl>
        <div className="grid gap-3">
          {online && live ? (
            <div className="space-y-3 rounded-2xl border bg-[#f6f1fa] p-4" data-testid="event-access">
              <p className="text-sm">{access.joinUrl ? tr("booking.portalBooking.webinar_intro") : tr("booking.portalBooking.webinar_link_soon")}</p>
              {access.joinUrl ? (
                <a href={access.joinUrl} target="_blank" rel="noreferrer" className={cn(buttonVariants({}), "min-h-11 w-full")}>
                  {tr("booking.portalBooking.webinar_join")}
                </a>
              ) : null}
            </div>
          ) : null}
          <QrCard
            qrSvg={online ? null : b.qrSvg}
            event={live && !started ? { uid: b.id, title, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(), location: online ? null : b.location } : null}
            labels={{ qrLabel: tr("booking.portalBooking.qr_label"), hint: tr("booking.portalBooking.qr_hint"), addToCalendar: tr("booking.portalBooking.add_to_calendar") }}
          />
        </div>
      </div>

      {access.materials.length ? (
        <div className="space-y-2 rounded-2xl border p-4" data-testid="event-materials">
          <h2 className="font-semibold">{tr("booking.portalBooking.materials")}</h2>
          <ul className="space-y-1">
            {access.materials.map((m) => (
              <li key={m.url}>
                <a href={m.url} className="underline underline-offset-4">
                  {m.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {b.status === "cancelled" || b.status === "late_cancelled" ? (
        <p className="rounded-md border p-3" data-testid="booking-cancelled">
          {tr("booking.portalBooking.cancelled")}
          {b.cancelReasonCode ? ` ${tr(`booking.cancelReason.${b.cancelReasonCode}`)}.` : ""}
        </p>
      ) : null}

      {b.status === "reserved" && b.reservedUntil ? (
        <div className="space-y-2 rounded-md border border-warning bg-warning/10 p-3" data-testid="booking-reserved">
          <p>{b.isPayAtDesk ? tr("booking.portalBooking.pay_at_reception") : tr("booking.portalBooking.awaiting_payment", { time: formatDateTime(b.reservedUntil, locale, "full") })}</p>
          {line && !b.isPayAtDesk ? (
            <Link href={`/${URL_SEGMENT[locale]}/account/checkout/${line.orderId}` as Route} className={cn(buttonVariants({}), "min-h-11")}>
              {tr("booking.portalBooking.complete_payment")}
            </Link>
          ) : null}
        </div>
      ) : null}

      {canCancel ? <PolicyNote policy={policy} tone={inFree ? "info" : "warning"} /> : null}

      <div className="flex flex-wrap gap-3">
        {visitPage && !started && (confirmed || b.status === "reserved") ? (
          <Link href={new URL(visitPage).pathname as Route} className={cn(buttonVariants({ variant: "outline" }), "min-h-11")} data-testid="visit-link">
            {tr("booking.email.booking_confirmed.visit_cta")}
          </Link>
        ) : null}
        {canReschedule ? (
          <Link href={`${here}/reschedule` as Route} className={cn(buttonVariants({ variant: "outline" }), "min-h-11")} data-testid="reschedule-link">
            {tr("booking.portalBooking.reschedule")}
          </Link>
        ) : null}
      </div>

      {canCancel ? (
        <details className="rounded-md border p-3" data-testid="cancel-booking">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">{tr("booking.portalBooking.cancel")}</summary>
          <form action={cancel} className="mt-3 space-y-3">
            <input type="hidden" name="version" value={b.version} />
            <p className="font-medium">{tr("booking.portalBooking.cancel_question")}</p>
            <p data-testid="cancel-outcome">{outcome}</p>
            {isOwnerRow && liveGuests.length > 0 ? (
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" name="includeGuests" defaultChecked className="size-5" />
                <span>{tr("booking.portalBooking.include_guests")}</span>
              </label>
            ) : null}
            <button type="submit" className={cn(buttonVariants({ variant: "destructive" }), "min-h-11")} data-testid="cancel-confirm">
              {tr("booking.portalBooking.cancel")}
            </button>
          </form>
        </details>
      ) : null}

      {networking ? (
        <NetworkingPanel
          sessionId={b.sessionId}
          data={networking}
          labels={{
            title: tr("booking.networking.portal_title"),
            intro: tr("booking.networking.portal_intro"),
            optIn: tr("booking.networking.opt_in"),
            headline: tr("booking.networking.headline"),
            headlineHint: tr("booking.networking.headline_hint"),
            lookingFor: tr("booking.networking.looking_for"),
            topics: tr("booking.networking.topics"),
            sharesEmail: tr("booking.networking.shares_email"),
            sharesPhone: tr("booking.networking.shares_phone"),
            save: tr("booking.networking.save"),
            saved: tr("booking.networking.saved"),
            others: tr("booking.networking.others"),
            nobody: tr("booking.networking.nobody"),
            connect: tr("booking.networking.connect"),
            asked: tr("booking.networking.asked"),
            accept: tr("booking.networking.accept"),
            decline: tr("booking.networking.decline"),
            connected: tr("booking.networking.connected"),
            yourCard: tr("booking.networking.your_card"),
            editCard: tr("booking.networking.edit_card"),
            wantsToMeet: tr("booking.networking.wants_to_meet"),
            failed: tr("booking.errors.generic"),
          }}
        />
      ) : null}

      {canTransfer ? (
        <details className="rounded-md border p-3" data-testid="transfer-ticket">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">{tr("booking.transfer.trigger")}</summary>
          <form action={transfer} className="mt-3 grid gap-3 sm:grid-cols-2">
            <p className="sm:col-span-2">{tr("booking.transfer.intro")}</p>
            <label className="grid gap-1 text-sm font-medium">
              {tr("booking.manual.first_name")}
              <input name="firstName" required maxLength={100} autoComplete="off" className="min-h-11 rounded-md border px-3" />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              {tr("booking.manual.last_name")}
              <input name="lastName" required maxLength={100} autoComplete="off" className="min-h-11 rounded-md border px-3" />
            </label>
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">
              {tr("booking.manual.email")}
              <input name="email" type="email" required maxLength={254} autoComplete="off" className="min-h-11 rounded-md border px-3" />
            </label>
            <button type="submit" className={cn(buttonVariants({}), "min-h-11 justify-self-start")} data-testid="transfer-confirm">
              {tr("booking.transfer.confirm")}
            </button>
          </form>
        </details>
      ) : null}

      {canInvite ? (
        <details className="rounded-md border p-3" data-testid="invite-guest">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">{tr("booking.portalBooking.invite_guest")}</summary>
          <form action={invite} className="mt-3 space-y-3">
            <input type="hidden" name="clientKey" value={randomUUID()} />
            <GuestFields
              initial={1}
              fixed
              max={1}
              isNight={b.kind === "night"}
              payOptions={b.paidWith === "credit" ? ["guest", "order"] : ["order"]}
              labels={{
                legend: tr("booking.portalBooking.invite_guest"),
                guestNumber: tr("booking.portalSession.guest_number", { n: "{n}" }),
                firstName: tr("booking.portalSession.guest_first_name"),
                lastName: tr("booking.portalSession.guest_last_name"),
                email: tr("booking.portalSession.guest_email"),
                sharesBed: tr("booking.portalSession.guest_shares_bed"),
                payLabel: tr("booking.portalSession.guest_pay_label"),
                payGuest: tr("booking.portalSession.guest_pay_guest"),
                payOrder: tr("booking.portalSession.guest_pay_order"),
                add: tr("booking.portalSession.add_guest"),
                remove: tr("booking.portalSession.remove_guest"),
              }}
            />
            <button type="submit" className={cn(buttonVariants({}), "min-h-11")} data-testid="invite-submit">
              {tr("booking.portalBooking.invite_submit")}
            </button>
          </form>
        </details>
      ) : null}
    </section>
  );
}
