/**
 * One booking with everything staff can do with it (owner, December 2026), shown in the booking
 * pop-up and on `/admin/bookings/[id]`: who, which session and when; check in, take payment, email,
 * move, add a guest, cancel; the mails of this booking with the reminders still planned, and sending
 * them again; guests, notes and the details (check-in code, credits used, history). Reading needs
 * `bookings.read`, the buttons `bookings.write`, the forced cancel `bookings.override`.
 */
import Link from "next/link";
import type { Route } from "next";
import type { ReactElement, ReactNode } from "react";
import { NavIcon, buttonVariants, cn } from "@beam/ui";
import type { DbOrTx } from "@beam/db";
import { brusselsTime } from "@beam/core/booking";
import { formatDate, formatDateTime, type Locale, type LocalizedText } from "@beam/core/i18n";
import { hasPermission } from "@/lib/auth";
import type { Actor } from "@/lib/ctx";
import { adminLocale, softTranslator, translator } from "@/lib/i18n";
import { getSetting } from "@/lib/settings";
import { attendeeListLabels, attendeeRow, changeDialogLabels, getBooking, getBookingCreditEntries, getBookingHistory, getCheckinCard, listManualBookingSessions, type SessionAttendee, type Tr } from "../queries";
import { getBookingCommunication } from "../server/mails";
import { checkinQrSvg } from "../server/qr";
import { AttendanceButtons, CardNotes, SendMailButton } from "./booking-card-actions";
import { TransferDialog } from "./transfer-dialog";
import { AddGuestDialog, CancelDialog, RescheduleDialog } from "./cancel-dialog";
import { StatusPill, type Tone } from "./kit";

const DAY = 24 * 3_600_000;
/** Days ahead the reschedule picker lists (R31). */
const RESCHEDULE_DAYS = 90;
const STATUS_TONE: Record<string, Tone> = { confirmed: "ok", reserved: "warn", attended: "info", no_show: "bad", cancelled: "muted", late_cancelled: "muted" };
const MAIL_TONE: Record<string, Tone> = { sent: "ok", delivered: "ok", queued: "info", blocked_translation: "warn", suppressed: "muted", bounced: "bad", complained: "bad", failed: "bad" };
const MAIL_ICON: Record<string, string> = { confirmation: "calendar-check", reminder: "bell", cancellation: "calendar-days", other: "mail" };

const show = (text: LocalizedText | null | undefined, locale: Locale) => text?.[locale] || text?.["nl-BE"] || text?.en || text?.["fr-BE"] || "";
const fullName = (first: string | null, last: string | null) => [first, last].filter((x) => x && x.trim()).join(" ") || "—";

function Block({ title, aside, children, testId }: { title: string; aside?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="grid min-w-0 content-start gap-2.5 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[0.8125rem] font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export async function BookingDetail({ db, actor, bookingId, now }: { db: DbOrTx; actor: Extract<Actor, { kind: "staff" }>; bookingId: string; now: Date }): Promise<ReactElement> {
  const locale = await adminLocale();
  const tr = translator(locale) as Tr;
  const soft = softTranslator(locale) as Tr;
  const c = (k: string, p?: Record<string, string | number>) => tr(`booking.card.${k}`, p);
  const { booking, session, person, guests } = await getBooking(db, bookingId);
  const canWrite = hasPermission(actor, "bookings.write");
  const canOverride = hasPermission(actor, "bookings.override");
  // One after the other where a transaction is passed in: it has one connection.
  const rules = await getSetting(db, "booking_rules");
  const card = await getCheckinCard(db, { bookingId, now });
  const mails = await getBookingCommunication(db, { booking, session, email: person.email, now });
  const history = await getBookingHistory(db, bookingId);
  const credits = await getBookingCreditEntries(db, bookingId);
  const qr = await checkinQrSvg(booking.checkinCode);

  const name = fullName(person.firstName, person.lastName);
  const attendee: SessionAttendee = {
    bookingId: booking.id,
    version: booking.version,
    personId: booking.personId,
    name,
    guestOfBookingId: booking.guestOfBookingId,
    guestOfName: card?.guestOfName ?? null,
    paidWith: booking.paidWith,
    status: booking.status,
    isPayAtDesk: booking.isPayAtDesk,
    isOverCapacity: booking.isOverCapacity,
    ticketTypeId: booking.ticketTypeId,
    toPayCents: card?.toPayCents ?? null,
    notes: booking.notes,
    attendedAt: booking.attendedAt,
    answers: booking.registrationAnswers,
    guestCount: guests.filter((g) => g.status === "reserved" || g.status === "confirmed").length,
  };
  const row = attendeeRow(attendee, session, rules, { now, locale, tr, canOverride });
  const labels = attendeeListLabels(tr, soft);
  const mailErrors = { ...labels.errors, mail_not_possible: c("mail_not_possible"), no_recipient: c("no_email") };
  const live = booking.status === "confirmed" || booking.status === "reserved";
  const canChange = canWrite && session.status !== "cancelled" && now.getTime() < session.startsAt.getTime();
  const targets =
    canChange && booking.status === "confirmed"
      ? (await listManualBookingSessions(db, { from: now, to: new Date(now.getTime() + RESCHEDULE_DAYS * DAY) }))
          .filter((s) => s.id !== session.id && s.kind === session.kind && s.status === "open")
          .map((s) => ({ id: s.id, label: `${formatDate(s.startsAt, locale)} ${brusselsTime(s.startsAt)} · ${show(s.title, locale)} · ${tr("booking.availability.placesLeft", { count: s.availableTotal })}` }))
      : [];
  const guestPay: Array<{ value: "guest" | "order" | "free"; label: string }> = [
    ...(session.creditKind && session.creditCost > 0 ? [{ value: "guest" as const, label: tr("booking.paidWith.guest") }] : []),
    ...(session.productId ? [{ value: "order" as const, label: tr("booking.manual.pay_order_now") }] : []),
    ...(canOverride || (!session.productId && !session.creditKind) ? [{ value: "free" as const, label: tr("booking.manual.pay_free") }] : []),
  ];
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "Europe/Brussels", ...o }).format(session.startsAt);
  const small = buttonVariants({ size: "sm", variant: "outline" });
  const kindOf = (k: string) => (soft(`crm.timeline.kinds.${k}`) === `crm.timeline.kinds.${k}` ? k : soft(`crm.timeline.kinds.${k}`));

  return (
    <div className="grid gap-5" data-testid="booking-card" data-status={booking.status}>
      <header className="flex items-start gap-4 pr-6">
        <span aria-hidden="true" className="grid w-16 shrink-0 overflow-hidden rounded-xl border border-border bg-card text-center leading-none">
          <span className="bg-[#f7eedc] py-1 text-[0.6875rem] font-semibold tracking-wide text-[#8a5a14] uppercase">{part({ weekday: "short" }).replace(/\.$/, "")}</span>
          <span className="pt-1.5 text-[1.375rem] font-semibold tabular-nums">{part({ day: "numeric" })}</span>
          <span className="pt-0.5 pb-1.5 text-[0.6875rem] text-muted-foreground">{part({ month: "short" }).replace(/\.$/, "")}</span>
        </span>
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="min-w-0 truncate text-[1.125rem] leading-tight font-semibold">
              <Link href={`/admin/persons/${person.id}` as Route} className="hover:underline">
                {name}
              </Link>
            </h2>
            <StatusPill tone={STATUS_TONE[booking.status] ?? "muted"}>{row.statusLabel}</StatusPill>
            {row.toPay ? <StatusPill tone="warn">{row.toPay}</StatusPill> : null}
            {booking.isOverCapacity ? <StatusPill tone="bad">{tr("booking.bookings.over_capacity_short")}</StatusPill> : null}
            {booking.ageGroup ? <StatusPill tone="muted">{tr(`booking.ageGroup.${booking.ageGroup}`)}</StatusPill> : null}
          </div>
          <p className="text-[0.875rem]">
            <Link href={`/admin/sessions/${session.id}` as Route} className="font-medium hover:underline">
              {show(session.title, locale)}
            </Link>
            <span className="tabular-nums">
              {" · "}
              {formatDate(session.startsAt, locale, "full")}, {brusselsTime(session.startsAt)}–{brusselsTime(session.endsAt)}
            </span>
          </p>
          <p className="text-[0.75rem] text-muted-foreground" data-testid="booked-on">
            {[
              c("booked_on", { date: formatDateTime(booking.createdAt, locale), source: tr(`booking.source.${booking.source}`) }),
              booking.status === "reserved" ? (booking.isPayAtDesk ? tr("booking.bookings.pay_at_desk_short") : null) : row.paidWith,
              row.guestOf ? `${labels.columns.guestOf} ${row.guestOf}` : null,
              booking.cancelReasonCode ? tr(`booking.cancelReason.${booking.cancelReasonCode}`) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {booking.cancelReason ? <p className="text-[0.75rem] text-muted-foreground">{booking.cancelReason}</p> : null}
        </div>
      </header>

      {canWrite ? (
        <div className="flex flex-wrap gap-2" data-testid="booking-actions">
          {card?.orderId ? (
            <Link href={`/admin/pos?order=${card.orderId}` as Route} className={buttonVariants({ size: "sm" })}>
              {tr("booking.checkin.take_payment")}
            </Link>
          ) : null}
          <AttendanceButtons row={row} labels={labels} />
          {person.email && hasPermission(actor, "persons.write") ? (
            <Link href={`/admin/inbox?mail=${person.id}` as Route} className={small}>
              {c("email")}
            </Link>
          ) : null}
          {canChange && booking.status === "confirmed" ? (
            <RescheduleDialog
              bookingId={booking.id}
              expectedVersion={booking.version}
              targets={targets}
              labels={{ ...changeDialogLabels(tr, c("move")), title: tr("booking.session.reschedule"), target: tr("booking.bookings.session"), choose: tr("booking.manual.session_picker") }}
            />
          ) : null}
          {canChange && !booking.guestOfBookingId && live && guestPay.length ? (
            <AddGuestDialog
              ownerBookingId={booking.id}
              isNight={session.kind === "night"}
              payOptions={guestPay}
              labels={{
                ...changeDialogLabels(tr, tr("booking.session.add_guest")),
                firstName: tr("booking.manual.first_name"),
                lastName: tr("booking.manual.last_name"),
                email: tr("booking.manual.email"),
                sharesBed: tr("booking.portalSession.guest_shares_bed"),
                payment: tr("booking.manual.payment"),
              }}
            />
          ) : null}
          {canChange && booking.status === "confirmed" && session.kind === "event" && session.eventCategory !== "webinar" && (booking.paidWith === "order" || booking.paidWith === "free") && !row.hasGuests ? (
            <TransferDialog
              bookingId={booking.id}
              labels={{
                trigger: tr("booking.transfer.trigger"),
                title: tr("booking.transfer.trigger"),
                description: tr("booking.transfer.staff_intro"),
                firstName: tr("booking.manual.first_name"),
                lastName: tr("booking.manual.last_name"),
                email: tr("booking.manual.email"),
                confirm: tr("booking.transfer.confirm"),
                close: tr("booking.common.close"),
                errors: { ...labels.errors, generic: tr("booking.errors.generic"), transfer_not_allowed: tr("booking.errors.transfer_not_allowed"), transfer_same_person: tr("booking.errors.transfer_same_person"), already_booked: tr("booking.errors.already_booked") },
              }}
            />
          ) : null}
          {row.canCancel ? <CancelDialog bookingId={booking.id} expectedVersion={booking.version} hasGuests={row.hasGuests} policy={row.policy} canOverride={canOverride} labels={labels.cancelDialog} paidWith={booking.paidWith} /> : null}
        </div>
      ) : null}

      <Block
        title={c("communication")}
        testId="booking-mails"
        aside={
          hasPermission(actor, "persons.read") ? (
            <Link href={`/admin/persons/${person.id}?tab=timeline` as Route} className="text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
              {c("all_communication")} →
            </Link>
          ) : null
        }
      >
        {!person.email ? <p className="text-[0.8125rem] text-[var(--status-warn)]">{c("no_email")}</p> : null}
        {mails.sent.length + mails.planned.length ? (
          <ul className="divide-y divide-border text-[0.8125rem]">
            {mails.sent.map((m) => (
              <li key={m.id} data-mail={m.kind} className="flex items-center gap-2.5 py-2">
                <NavIcon icon={MAIL_ICON[m.kind]!} className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{m.kind === "other" ? m.subject || c("mail.other") : c(`mail.${m.kind}`)}</span>
                  <span className="text-muted-foreground tabular-nums"> · {formatDateTime(m.at, locale)}</span>
                </span>
                <StatusPill tone={MAIL_TONE[m.status] ?? "muted"}>{tr(`email.messages.status_${m.status}`)}</StatusPill>
                {hasPermission(actor, "email.write") ? (
                  <Link href={`/admin/email/messages/${m.id}` as Route} className="text-[0.75rem] font-semibold text-muted-foreground hover:text-foreground">
                    {c("view")}
                  </Link>
                ) : null}
              </li>
            ))}
            {mails.planned.map((at) => (
              <li key={at.toISOString()} data-mail="planned" className="flex items-center gap-2.5 py-2 text-muted-foreground">
                <NavIcon icon="clock" className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{c("mail.reminder")}</span>
                  <span className="tabular-nums"> · {formatDateTime(at, locale)}</span>
                </span>
                <StatusPill tone="gold">{c("planned")}</StatusPill>
              </li>
            ))}
          </ul>
        ) : person.email ? (
          <p className="text-[0.8125rem] text-muted-foreground">{c("no_mails")}</p>
        ) : null}
        {canWrite && (mails.canRemind || mails.canConfirm) ? (
          <div className="flex flex-wrap gap-2">
            {mails.canRemind ? (
              <SendMailButton bookingId={booking.id} mail="reminder" done={c("mail_sent")} errors={mailErrors}>
                {c("send_reminder")}
              </SendMailButton>
            ) : null}
            {mails.canConfirm ? (
              <SendMailButton bookingId={booking.id} mail="confirmation" done={c("mail_sent")} errors={mailErrors}>
                {c("send_confirmation")}
              </SendMailButton>
            ) : null}
          </div>
        ) : null}
      </Block>

      <div className={cn("grid gap-4", guests.length && "sm:grid-cols-2")}>
        {guests.length ? (
          <Block title={tr("booking.bookings.guests")}>
            <ul className="grid gap-1.5 text-[0.8125rem]">
              {guests.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-2">
                  <Link href={`/admin/bookings/${g.id}` as Route} className="truncate font-medium hover:underline">
                    {fullName(g.firstName, g.lastName)}
                  </Link>
                  <StatusPill tone={STATUS_TONE[g.status] ?? "muted"}>{tr(`booking.status.${g.status}`)}</StatusPill>
                </li>
              ))}
            </ul>
          </Block>
        ) : null}
        <Block title={tr("booking.session.attendee_notes")}>
          <CardNotes row={row} labels={labels} canWrite={canWrite} />
        </Block>
      </div>

      <details className="group text-[0.8125rem]">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          {c("details")}
          <NavIcon icon="chevron-right" className="size-4 transition-transform group-open:rotate-90" />
        </summary>
        <div className="grid gap-5 pt-3 sm:grid-cols-[auto_1fr]">
          <div className="grid w-28 content-start justify-items-center gap-1">
            <div className="w-28" role="img" aria-label={tr("booking.bookings.qr_code")} dangerouslySetInnerHTML={{ __html: qr }} />
            <code className="text-[0.75rem] tracking-widest">{booking.checkinCode}</code>
          </div>
          <div className="grid content-start gap-3">
            <ol className="grid gap-1" aria-label={tr("booking.bookings.status_history")}>
              {history.map((h, i) => (
                <li key={`${h.kind}-${i}`} className="flex flex-wrap gap-x-2">
                  <span className="text-muted-foreground tabular-nums">{formatDateTime(h.occurredAt, locale)}</span>
                  <span>{kindOf(h.kind)}</span>
                </li>
              ))}
            </ol>
            {credits.length ? (
              <ul className="grid gap-1" aria-label={tr("booking.bookings.credits_used")}>
                {credits.map((e, i) => (
                  <li key={i} className="flex flex-wrap gap-x-2">
                    <span className="text-muted-foreground tabular-nums">{formatDateTime(e.createdAt, locale)}</span>
                    <span>
                      {tr("booking.bookings.credits_used")}: {e.quantity}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </details>
    </div>
  );
}
