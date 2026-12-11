"use client";
/**
 * A staff booking in three steps (owner review, December 2026): who (search while typing, or a new
 * client), when (a week as calendar days, the sessions of the day as cards; skipped when the flow
 * opens from a session) and how it is paid. Choosing a client or a session moves on by itself. It
 * runs in the pop-up of the back-office (`booking-dialog.tsx`) and on the page `/admin/bookings/new`.
 * It submits `createManualBooking`; an order paid now opens the till. Rules: R12, R15, R16, R51, R62b, R63.
 */
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, Checkbox, DatePickerPopover, DayTile, FormField, Input, NavIcon, Skeleton, cn } from "@beam/ui";
import { createManualBooking } from "../actions/bookings";
import { addBookingClient, findBookingClients, loadBookingWeek } from "../actions/manual";
import type { BookingFlowLabels } from "./booking-flow-labels";
import { Initials } from "./kit";

export type BookingClient = { id: string; name: string; detail: string };

export type BookingOption = {
  id: string;
  title: string;
  /** "10:00 – 12:00". */
  time: string;
  kind: "day" | "night" | "event";
  isPast: boolean;
  left: number;
  capacity: number;
  /** "3 places left", "Full" or "Closed". */
  leftLabel: string;
  canPayCredit: boolean;
  canPayOrder: boolean;
  canPayAtDesk: boolean;
  isFree: boolean;
  /** The client's credits of the session's kind; null without credits or a client. */
  credits: number | null;
  creditsLabel: string | null;
  ticketTypes: Array<{ id: string; label: string; state: string | null; disabled: boolean }>;
};

export type BookingWeek = {
  /** The Monday, `YYYY-MM-DD`. */
  from: string;
  today: string;
  label: string;
  person: BookingClient | null;
  days: Array<{ date: string; label: string; sessions: BookingOption[] }>;
};

type Step = "who" | "when" | "pay" | "done";
type Pay = "credit" | "order" | "desk" | "free";
type Guest = { firstName: string; lastName: string; email: string; sharesBed: boolean };
type Fail = { code: string; message: string };

const KIND_ICON = { day: "sun", night: "moon", event: "calendar-days" } as const;
const PAY_ICON: Record<Pay, string> = { credit: "ticket", order: "shopping-cart", desk: "clipboard-list", free: "gift" };
const LANGUAGES = [
  { value: "nl-BE", label: "NL" },
  { value: "fr-BE", label: "FR" },
  { value: "en", label: "EN" },
] as const;
const CARD =
  "rounded-xl border border-border bg-card text-left transition duration-150 hover:-translate-y-0.5 hover:border-[var(--bo-navy)] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50";

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** What staff pick most: credits the client has, then paying on arrival, then the till. */
export function defaultPay(s: Pick<BookingOption, "isFree" | "canPayCredit" | "credits" | "canPayAtDesk" | "canPayOrder">): Pay | "" {
  if (s.isFree) return "free";
  if (s.canPayCredit && (s.credits ?? 0) > 0) return "credit";
  return s.canPayAtDesk ? "desk" : s.canPayOrder ? "order" : "";
}

export function BookingFlow({
  personId,
  sessionId,
  canOverride,
  canAddClient,
  locale,
  labels,
  onClose,
}: {
  personId?: string;
  sessionId?: string;
  canOverride: boolean;
  canAddClient: boolean;
  locale: string;
  labels: BookingFlowLabels;
  /** In the pop-up: closes it. On the page the flow has nothing to close. */
  onClose?: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(personId ? (sessionId ? "pay" : "when") : "who");
  const [back, setBack] = useState(false);
  const [client, setClient] = useState<BookingClient | null>(null);
  const [week, setWeek] = useState<BookingWeek | null>(null);
  const [date, setDate] = useState("");
  const [session, setSession] = useState<BookingOption | null>(null);
  const [pay, setPay] = useState<Pay | "">("");
  const [ticketTypeId, setTicketTypeId] = useState("");
  const [guests, setGuests] = useState<Guest[]>([]);
  const [reason, setReason] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [contact, setContact] = useState({ name: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState("");
  const [clientKey, setClientKey] = useState(() => crypto.randomUUID());
  const latest = useRef(0);

  const message = useCallback((e: Fail) => labels.errors[e.message] ?? labels.errors[e.code] ?? labels.errors.internal ?? e.code, [labels]);

  const choose = useCallback((s: BookingOption) => {
    setSession(s);
    setPay(defaultPay(s));
    setTicketTypeId(s.ticketTypes.find((t) => !t.disabled)?.id ?? "");
  }, []);

  const load = useCallback(
    async (input: { date?: string; sessionId?: string; personId?: string }) => {
      const run = ++latest.current;
      const res = await loadBookingWeek(input).catch(() => null);
      if (run !== latest.current) return;
      if (!res?.ok) {
        setError(res ? message(res.error) : (labels.errors.internal ?? null));
        return;
      }
      const w = res.data;
      setWeek(w);
      if (w.person) setClient(w.person);
      const day =
        w.days.find((d) => d.sessions.some((s) => s.id === input.sessionId)) ??
        w.days.find((d) => d.date === input.date && d.sessions.length > 0) ??
        w.days.find((d) => d.date >= w.today && d.sessions.some((s) => !s.isPast)) ??
        w.days.find((d) => d.sessions.length > 0) ??
        w.days[0]!;
      setDate(day.date);
      const picked = day.sessions.find((s) => s.id === input.sessionId);
      if (picked) choose(picked);
    },
    [choose, labels, message],
  );

  // The week is fetched while staff look up the client, so the calendar is there when they get to it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- `load` sets state only after its server round trip
    void load({ ...(personId ? { personId } : {}), ...(sessionId ? { sessionId } : {}) });
  }, [load, personId, sessionId]);

  const go = (next: Step, backwards = false) => {
    setBack(backwards);
    setError(null);
    setStep(next);
  };

  function pickClient(c: BookingClient) {
    const chosen = session?.id ?? sessionId;
    setClient(c);
    // Fetched again with the client: the credits belong to the person. Until then nothing can be
    // picked, or a quick click would keep the previous answer's credits and lose its day.
    setSession(null);
    setWeek(null);
    void load({ personId: c.id, ...(chosen ? { sessionId: chosen } : date ? { date } : {}) });
    go(chosen ? "pay" : "when");
  }

  function turnWeek(days: number) {
    if (!week) return;
    jumpTo(shift(week.from, days));
  }

  /** The week of `to`, with that day picked when it has sessions (the calendar pop-over, far ahead). */
  function jumpTo(to: string) {
    setWeek(null);
    setError(null);
    void load({ date: to, ...(client ? { personId: client.id } : {}) });
  }

  const seats = 1 + guests.filter((g) => !g.sharesBed).length;
  const over = !!session && seats > session.left;
  const needsReason = over || (pay === "free" && !session?.isFree);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!session || !client || !pay || busy) return;
    setBusy(true);
    setError(null);
    try {
      const night = session.kind === "night";
      const guestPay = pay === "free" ? "free" : pay === "credit" ? "guest" : "order";
      const res = await createManualBooking({
        sessionId: session.id,
        personId: client.id,
        ...(ticketTypeId ? { ticketTypeId } : {}),
        payWith: pay === "desk" ? "order" : pay,
        ...(pay === "desk" ? { payAtDesk: true } : {}),
        ...(over ? { overCapacity: true } : {}),
        ...(needsReason && reason.trim() ? { reason: reason.trim() } : {}),
        guests: guests.map((g) => ({
          firstName: g.firstName.trim(),
          lastName: g.lastName.trim(),
          ...(g.email.trim() ? { email: g.email.trim() } : {}),
          ...(night ? { sharesBed: g.sharesBed } : {}),
          payWith: guestPay,
        })),
        ...(night && contact.name.trim() && contact.phone.trim() ? { emergencyContact: { name: contact.name.trim(), phone: contact.phone.trim() } } : {}),
        sendEmail,
        clientKey,
      });
      if (!res.ok) {
        setError(message(res.error));
        return;
      }
      const { orderId, bookingIds } = res.data;
      if (orderId && pay === "order") {
        onClose?.();
        router.push(`/admin/pos?order=${orderId}` as Route);
        return;
      }
      setBookingId(bookingIds[0] ?? "");
      go("done");
      router.refresh();
    } catch {
      setError(labels.errors.internal ?? null);
    } finally {
      setBusy(false);
    }
  }

  function another() {
    setClientKey(crypto.randomUUID());
    setClient(null);
    setSession(null);
    setGuests([]);
    setReason("");
    setContact({ name: "", phone: "" });
    void load(sessionId ? { sessionId } : date ? { date } : {});
    go("who", true);
  }

  const day = week?.days.find((d) => d.date === date);
  const steps: Array<{ key: Step; label: string }> = [
    { key: "who", label: labels.stepWho },
    { key: "when", label: labels.stepWhen },
    { key: "pay", label: labels.stepPay },
  ];
  const at = step === "done" ? steps.length : steps.findIndex((s) => s.key === step);

  return (
    <div className="grid min-w-0 gap-5" data-testid="booking-flow" data-step={step}>
      <ol className="grid grid-cols-3 gap-2">
        {steps.map((s, i) => {
          const reachable = i < at && step !== "done";
          return (
            <li key={s.key} aria-current={i === at ? "step" : undefined}>
              <button
                type="button"
                disabled={!reachable}
                onClick={() => go(s.key, true)}
                className={cn("grid w-full gap-1.5 text-left text-[0.75rem] font-medium", i <= at ? "text-foreground" : "text-muted-foreground", reachable && "hover:underline")}
              >
                <span className="h-1 overflow-hidden rounded-full bg-[var(--bo-track)]">
                  <span className={cn("block h-full rounded-full bg-[var(--bo-gold)] transition-[width] duration-500 ease-out", i < at ? "w-full" : i === at ? "w-1/2" : "w-0")} />
                </span>
                {s.label}
              </button>
            </li>
          );
        })}
      </ol>

      <div
        key={step}
        className={cn(
          "grid min-h-[21rem] min-w-0 animate-in content-start gap-4 duration-300 ease-out fade-in-0",
          step === "done" ? "zoom-in-95" : back ? "slide-in-from-left-8" : "slide-in-from-right-8",
        )}
      >
        {step === "who" ? <ClientStep labels={labels} canAdd={canAddClient} message={message} onPick={pickClient} /> : null}

        {step === "when" ? (
          <>
            {client ? <Chosen icon={<Initials id={client.id} name={client.name} />} title={client.name} detail={client.detail} change={labels.change} onChange={() => go("who", true)} /> : null}
            <div className="flex items-center justify-between gap-2">
              <Button type="button" variant="outline" size="sm" aria-label={labels.previousWeek} disabled={!week} onClick={() => turnWeek(-7)}>
                <span aria-hidden>‹</span>
              </Button>
              <DatePickerPopover
                value={week?.days.find((d) => d.date === date)?.date ?? week?.from ?? null}
                onChange={jumpTo}
                locale={locale}
                min={week?.today}
                labels={labels.calendar}
                triggerLabel={labels.pickDate}
                triggerClassName="inline-flex items-center gap-2 rounded-full border border-transparent px-3 py-1.5 text-[0.8125rem] font-semibold tabular-nums hover:border-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <NavIcon icon="calendar-days" className="size-4 text-[#a0621e]" />
                {week?.label ?? labels.pickDate}
              </DatePickerPopover>
              <Button type="button" variant="outline" size="sm" aria-label={labels.nextWeek} disabled={!week} onClick={() => turnWeek(7)}>
                <span aria-hidden>›</span>
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {week
                ? week.days.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      aria-pressed={d.date === date}
                      aria-label={d.label}
                      disabled={d.sessions.length === 0}
                      onClick={() => setDate(d.date)}
                      className={cn(
                        "animate-in rounded-lg transition duration-200 fade-in-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-45",
                        d.sessions.length > 0 && "hover:-translate-y-0.5",
                        d.date === date && "ring-2 ring-[var(--bo-gold)] ring-offset-2",
                      )}
                    >
                      <DayTile date={d.date} locale={locale} tone={d.date === week.today ? "today" : d.date < week.today || !d.sessions.length ? "muted" : "default"} className="w-full" />
                    </button>
                  ))
                : Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-[4.25rem] rounded-lg" />)}
            </div>
            {week && !day?.sessions.length ? <p className="rounded-xl border border-dashed border-border p-6 text-center text-[0.8125rem] text-muted-foreground">{labels.noSessions}</p> : null}
            {day?.sessions.length ? (
              <div key={date} className="grid animate-in gap-2 duration-300 fade-in-0 slide-in-from-bottom-2 sm:grid-cols-2" data-testid="booking-slots">
                {day.sessions.map((s) => {
                  const full = s.left <= 0;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={full && !canOverride}
                      onClick={() => {
                        choose(s);
                        go("pay");
                      }}
                      className={cn(CARD, "grid gap-1.5 p-3", s.id === session?.id && "border-[var(--bo-navy)]", s.isPast && "opacity-60")}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[0.9375rem] font-semibold tabular-nums">{s.time}</span>
                        <NavIcon icon={KIND_ICON[s.kind]} className="size-4 shrink-0 text-muted-foreground" />
                      </span>
                      <span className="truncate text-[0.8125rem]">{s.title}</span>
                      <span className="flex items-center gap-2 text-[0.75rem] text-muted-foreground">
                        <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[var(--bo-track)]">
                          <span
                            className={cn("bar-fill block h-full rounded-full", full ? "bg-[var(--status-bad)]" : "bg-[var(--bo-gold)]")}
                            style={{ width: `${s.capacity ? Math.min(100, Math.round(((s.capacity - s.left) / s.capacity) * 100)) : 0}%` }}
                          />
                        </span>
                        <span className={cn(full && "font-medium text-[var(--status-bad)]")}>{s.leftLabel}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </>
        ) : null}

        {step === "pay" && !(session && client) && !error ? (
          <div className="grid gap-3">
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
          </div>
        ) : null}
        {step === "pay" && session && client ? (
          <form id="booking-flow-form" onSubmit={(e) => void submit(e)} className="grid min-w-0 gap-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <Chosen icon={<Initials id={client.id} name={client.name} />} title={client.name} detail={client.detail} change={labels.change} onChange={() => go("who", true)} />
              <Chosen icon={<NavIcon icon={KIND_ICON[session.kind]} className="size-5 text-muted-foreground" />} title={`${session.time} · ${session.title}`} detail={day?.label ?? ""} change={labels.change} onChange={() => go("when", true)} />
            </div>

            {session.ticketTypes.length ? (
              <Choices
                legend={labels.ticketType}
                name="ticket"
                value={ticketTypeId}
                onChange={setTicketTypeId}
                options={session.ticketTypes.map((t) => ({ value: t.id, label: t.label, hint: t.state, disabled: t.disabled && !canOverride }))}
              />
            ) : null}

            <Choices
              legend={labels.payment}
              name="pay"
              value={pay}
              onChange={(v) => setPay(v as Pay)}
              options={[
                ...(session.canPayCredit ? [{ value: "credit", label: labels.payCredit, hint: session.creditsLabel, disabled: session.credits === 0, icon: PAY_ICON.credit }] : []),
                ...(session.canPayAtDesk ? [{ value: "desk", label: labels.payAtDesk, icon: PAY_ICON.desk }] : []),
                ...(session.canPayOrder ? [{ value: "order", label: labels.payOrderNow, icon: PAY_ICON.order }] : []),
                ...(session.isFree || canOverride ? [{ value: "free", label: labels.payFree, icon: PAY_ICON.free }] : []),
              ]}
            />

            {guests.map((g, i) => {
              const set = (patch: Partial<Guest>) => setGuests((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} role="group" aria-label={`${labels.guest} ${i + 1}`} className="grid animate-in gap-2 rounded-xl border border-border p-3 duration-300 fade-in-0 slide-in-from-top-2">
                  <div className="flex items-center justify-between gap-2 text-[0.8125rem] font-medium">
                    {`${labels.guest} ${i + 1}`}
                    <Button type="button" variant="ghost" size="sm" onClick={() => setGuests((all) => all.filter((_, j) => j !== i))}>
                      {labels.remove}
                    </Button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input required aria-label={labels.firstName} placeholder={labels.firstName} value={g.firstName} onChange={(e) => set({ firstName: e.target.value })} maxLength={100} />
                    <Input required aria-label={labels.lastName} placeholder={labels.lastName} value={g.lastName} onChange={(e) => set({ lastName: e.target.value })} maxLength={100} />
                    <Input type="email" aria-label={labels.email} placeholder={labels.email} value={g.email} onChange={(e) => set({ email: e.target.value })} maxLength={254} />
                  </div>
                  {session.kind === "night" ? <Check checked={g.sharesBed} onChange={(v) => set({ sharesBed: v })} label={labels.sharesBed} /> : null}
                </div>
              );
            })}

            {session.kind === "night" ? (
              <div className="grid gap-1.5">
                <span className="text-[0.8125rem] font-medium">{labels.emergencyContact}</span>
                <div className="grid grid-cols-2 gap-2">
                  <Input aria-label={labels.emergencyName} placeholder={labels.emergencyName} value={contact.name} onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))} maxLength={200} />
                  <Input type="tel" aria-label={labels.phone} placeholder={labels.phone} value={contact.phone} onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))} maxLength={40} />
                </div>
              </div>
            ) : null}

            {over ? <p className="animate-in text-[0.8125rem] font-medium text-[var(--status-warn)] duration-300 fade-in-0">{canOverride ? labels.overCapacity : labels.errors.session_full}</p> : null}
            {needsReason ? (
              <FormField label={labels.reason} required requiredMark=" *">
                <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required />
              </FormField>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Check checked={sendEmail} onChange={setSendEmail} label={labels.sendEmail} />
              {guests.length < 10 ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setGuests((all) => [...all, { firstName: "", lastName: "", email: "", sharesBed: false }])}>
                  + {labels.addGuest}
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}

        {step === "done" && session && client ? (
          <div className="grid min-h-[21rem] place-content-center justify-items-center gap-3 text-center" role="status">
            <span aria-hidden className="grid size-16 animate-in place-items-center rounded-full bg-[var(--status-ok)] text-[1.75rem] text-white duration-500 zoom-in-50">
              ✓
            </span>
            <p className="text-lg font-semibold">{labels.doneTitle}</p>
            <div className="grid gap-0.5 text-[0.875rem] text-muted-foreground">
              <p>
                {client.name} · {session.title}
              </p>
              <p className="first-letter:uppercase">
                {day?.label}, {session.time}
              </p>
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Button type="button" variant="outline" onClick={another}>
                {labels.another}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onClose?.();
                  router.push(`/admin/bookings/${bookingId}` as Route);
                }}
              >
                {labels.openBooking}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="animate-in text-[0.8125rem] font-medium text-[var(--status-bad)] duration-300 fade-in-0">
          {error}
        </p>
      ) : null}

      {step === "when" || step === "pay" ? (
        <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
          <Button type="button" variant="ghost" onClick={() => go(step === "pay" && !sessionId ? "when" : "who", true)}>
            {labels.back}
          </Button>
          {step === "pay" ? (
            <Button type="submit" form="booking-flow-form" disabled={busy || !session || !client || !pay || (over && !canOverride) || (session.ticketTypes.length > 0 && !ticketTypeId)}>
              {busy ? labels.working : pay === "order" ? labels.createAndPay : labels.create}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Step 1: type a name, email or number and pick; or add someone new. */
function ClientStep({ labels, canAdd, message, onPick }: { labels: BookingFlowLabels; canAdd: boolean; message: (e: Fail) => string; onPick: (c: BookingClient) => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ term: string; clients: BookingClient[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locale, setLocale] = useState<(typeof LANGUAGES)[number]["value"]>("nl-BE");
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let stale = false;
    const timer = setTimeout(() => {
      void findBookingClients({ q: term }).then((res) => {
        if (stale) return;
        if (res.ok) setFound({ term, clients: res.data });
        else setError(message(res.error));
      });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [term, message]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => {
      const value = data.get(key);
      return typeof value === "string" ? value.trim() : "";
    };
    setBusy(true);
    setError(null);
    try {
      const res = await addBookingClient({
        firstName: text("firstName"),
        lastName: text("lastName"),
        ...(text("email") ? { email: text("email") } : {}),
        ...(text("phone") ? { phone: text("phone") } : {}),
        locale,
      });
      if (res.ok) onPick(res.data);
      else setError(message(res.error));
    } finally {
      setBusy(false);
    }
  }

  const problem = error ? (
    <p role="alert" className="text-[0.8125rem] font-medium text-[var(--status-bad)]">
      {error}
    </p>
  ) : null;

  if (adding) {
    const words = term.split(/\s+/);
    const typed = term.includes("@") ? { email: term } : { firstName: words[0], lastName: words.slice(1).join(" ") };
    return (
      <form onSubmit={(e) => void add(e)} className="grid animate-in gap-3 duration-300 fade-in-0 slide-in-from-right-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label={labels.firstName} required requiredMark=" *">
            <Input name="firstName" autoFocus required maxLength={100} defaultValue={typed.firstName} />
          </FormField>
          <FormField label={labels.lastName} required requiredMark=" *">
            <Input name="lastName" required maxLength={100} defaultValue={typed.lastName} />
          </FormField>
          <FormField label={labels.email}>
            <Input name="email" type="email" maxLength={254} defaultValue={typed.email} />
          </FormField>
          <FormField label={labels.phone}>
            <Input name="phone" type="tel" maxLength={40} />
          </FormField>
        </div>
        <div role="group" aria-label={labels.language} className="flex items-center gap-2 text-[0.8125rem]">
          <span className="font-medium">{labels.language}</span>
          {LANGUAGES.map((l) => (
            <Button key={l.value} type="button" size="sm" variant={l.value === locale ? "default" : "outline"} aria-pressed={l.value === locale} onClick={() => setLocale(l.value)}>
              {l.label}
            </Button>
          ))}
        </div>
        {problem}
        <div className="flex items-center justify-between gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
            {labels.back}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? labels.working : labels.addClient}
          </Button>
        </div>
      </form>
    );
  }

  // The previous matches stay while the next ones load, so the list does not blink at every key.
  const results = term.length >= 2 ? found : null;
  return (
    <div className="grid gap-3">
      <div className="relative">
        <NavIcon icon="search" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label={labels.search} placeholder={labels.searchPlaceholder} className="h-12 rounded-xl pl-10 text-[0.9375rem]" maxLength={100} autoComplete="off" />
      </div>
      {results?.clients.length ? (
        <ul className="grid gap-1.5" data-testid="booking-clients">
          {results.clients.map((c) => (
            <li key={c.id} className="animate-in duration-200 fade-in-0 slide-in-from-bottom-1">
              <button type="button" onClick={() => onPick(c)} className={cn(CARD, "flex w-full items-center gap-3 px-3 py-2")}>
                <Initials id={c.id} name={c.name} />
                <span className="grid min-w-0 leading-tight">
                  <span className="truncate text-[0.875rem] font-medium">{c.name}</span>
                  <span className="truncate text-[0.75rem] text-muted-foreground">{c.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : term.length >= 2 && results?.term !== term && !problem ? (
        <Skeleton className="h-[3.25rem] rounded-xl" />
      ) : (
        <p className="px-1 py-3 text-[0.8125rem] text-muted-foreground" aria-live="polite">
          {results?.term === term ? labels.noMatch : labels.searchHint}
        </p>
      )}
      {problem}
      {canAdd ? (
        <Button type="button" variant="outline" className="w-fit" onClick={() => setAdding(true)}>
          + {labels.newClient}
        </Button>
      ) : null}
    </div>
  );
}

/** What is already chosen, with a way back. */
function Chosen({ icon, title, detail, change, onChange }: { icon: ReactNode; title: string; detail: string; change: string; onChange: () => void }) {
  return (
    <button type="button" onClick={onChange} className={cn(CARD, "flex min-w-0 items-center gap-3 px-3 py-2")}>
      <span className="grid size-8 shrink-0 place-items-center">{icon}</span>
      <span className="grid min-w-0 flex-1 leading-tight">
        <span className="truncate text-[0.8125rem] font-semibold">{title}</span>
        <span className="truncate text-[0.75rem] text-muted-foreground">{detail}</span>
      </span>
      <span className="shrink-0 text-[0.75rem] font-medium text-muted-foreground">{change}</span>
    </button>
  );
}

/** Radio buttons drawn as cards. */
function Choices({
  legend,
  name,
  value,
  onChange,
  options,
}: {
  legend: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string; hint?: string | null; icon?: string; disabled?: boolean }>;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[0.8125rem] font-medium">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "relative flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-2 text-[0.8125rem] transition duration-150 hover:border-[var(--bo-navy)] has-checked:border-[var(--bo-navy)] has-checked:bg-muted has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
              o.disabled && "pointer-events-none opacity-50",
            )}
          >
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} disabled={o.disabled} required className="peer sr-only" />
            {o.icon ? <NavIcon icon={o.icon} className="size-4 shrink-0 text-muted-foreground" /> : null}
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="font-medium">{o.label}</span>
              {o.hint ? <span className="text-[0.75rem] text-muted-foreground">{o.hint}</span> : null}
            </span>
            <span aria-hidden className="size-4 shrink-0 rounded-full border border-border transition-all duration-200 peer-checked:border-[5px] peer-checked:border-[var(--bo-navy)]" />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-[0.8125rem]">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </label>
  );
}
