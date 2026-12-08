"use client";
/**
 * What staff change on one day (`DayCard`): the day as usual, closed or with other hours, for that
 * day or a period (`setDayPlan`); a session on or off (`setSessionOpen`, bookings stay); an extra
 * session on this day only (`createSession`, published at once). Texts come from the card.
 */
import Link from "next/link";
import type { Route } from "next";
import { useId, useState, type FormEvent } from "react";
import { Button, FormField, Input, Switch, toast, type LocalizedValue } from "@beam/ui";
import { createSession, setSessionOpen } from "../actions/sessions";
import { setDayPlan } from "../actions/templates";
import { useBookingRefresh, useCardDone } from "./booking-refresh";
import { endTime } from "./end-time";
import { Choice } from "./series-form";

type Locale = "nl-BE" | "fr-BE" | "en";
const MODES = ["usual", "closed", "special_hours"] as const;
type Mode = (typeof MODES)[number];
type Conflict = { sessionId: string; startsAt: Date; liveBookings: number };

export type DayPlanLabels = {
  mode: string;
  modes: Record<Mode, string>;
  from: string;
  until: string;
  reason: string;
  reasonHint: string;
  opensAt: string;
  closesAt: string;
  save: Record<Mode, string>;
  saving: string;
  saved: string;
  conflicts: string;
  booked: string;
  errors: { closesAt: string; toOn: string; fromOn: string; forbidden: string; other: string };
};

export function DayPlanForm({ locale, onDate, period = false, current, labels }: { locale: string; onDate: string; /** The first day is still to choose. */ period?: boolean; current: { mode: Mode | null; reason: string; opensAt: string; closesAt: string }; labels: DayPlanLabels }) {
  const refresh = useBookingRefresh();
  const done = useCardDone("/admin/sessions/exceptions");
  const [mode, setMode] = useState<Mode | null>(period ? "closed" : current.mode);
  const [from, setFrom] = useState(onDate);
  const [to, setTo] = useState(onDate);
  const [reason, setReason] = useState(current.reason);
  const [opensAt, setOpensAt] = useState(current.opensAt);
  const [closesAt, setClosesAt] = useState(current.closesAt);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!mode) return;
    setPending(true);
    setError(null);
    setConflicts([]);
    try {
      const special = mode === "special_hours";
      const res = await setDayPlan({ fromOn: from, toOn: to < from ? from : to, mode, reason: mode === "usual" ? null : reason, opensAt: special ? opensAt : null, closesAt: special ? closesAt : null });
      if (!res.ok) {
        const field = Object.keys(res.error.fields ?? {})[0];
        return setError(field === "closesAt" || field === "toOn" || field === "fromOn" ? labels.errors[field] : res.error.code === "forbidden" ? labels.errors.forbidden : labels.errors.other);
      }
      setConflicts(res.data.conflicts);
      toast.success(labels.saved);
      if (period && !res.data.conflicts.length) done();
      else refresh();
      // The day's sessions follow in a job right after the save.
      setTimeout(refresh, 2500);
    } finally {
      setPending(false);
    }
  }

  const when = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
  // Nothing to save while the day is, and stays, as usual.
  const idle = !mode || (mode === "usual" && current.mode === "usual");

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4">
      <div role="group" aria-label={labels.mode} className="grid gap-2 sm:grid-cols-3">
        {MODES.map((m) => (
          <Choice
            key={m}
            pressed={mode === m}
            onClick={() => {
              setMode(m);
              setReason(m === current.mode ? current.reason : "");
            }}
          >
            {labels.modes[m]}
          </Choice>
        ))}
      </div>
      {idle ? null : (
        <div className="grid items-start gap-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 sm:grid-cols-2">
          {period ? (
            <FormField label={labels.from} required>
              <Input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
            </FormField>
          ) : null}
          <FormField label={labels.until} required>
            <Input type="date" required min={from} value={to < from ? from : to} onChange={(e) => setTo(e.target.value)} />
          </FormField>
          {mode === "special_hours" ? (
            <div className="grid grid-cols-2 gap-4">
              <FormField label={labels.opensAt} required>
                <Input type="time" required value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
              </FormField>
              <FormField label={labels.closesAt} required>
                <Input type="time" required value={closesAt} onChange={(e) => setClosesAt(e.target.value)} />
              </FormField>
            </div>
          ) : null}
          {mode === "usual" ? null : (
            <FormField label={labels.reason} className={period || mode === "special_hours" ? "sm:col-span-2" : undefined}>
              <Input value={reason} maxLength={200} placeholder={labels.reasonHint} onChange={(e) => setReason(e.target.value)} />
            </FormField>
          )}
        </div>
      )}
      {conflicts.length ? (
        <div role="status" className="grid gap-1.5 rounded-lg bg-[var(--status-warn-soft)] px-3 py-2.5 text-[0.8125rem]">
          <p className="font-medium text-[var(--status-warn)]">{labels.conflicts}</p>
          <ul className="grid gap-1">
            {conflicts.slice(0, 12).map((c) => (
              <li key={c.sessionId}>
                <Link href={`/admin/sessions/${c.sessionId}` as Route} className="hover:underline">
                  {when.format(new Date(c.startsAt))} · {c.liveBookings} {labels.booked} →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {idle ? null : (
        <div className="flex items-center justify-between gap-3">
          <p role="alert" className="text-[0.8125rem] text-[var(--status-bad)]">
            {error}
          </p>
          <Button type="submit" disabled={pending}>
            {pending ? labels.saving : labels.save[mode]}
          </Button>
        </div>
      )}
    </form>
  );
}

export function SessionSwitch({ id, open, name, on, off, error }: { id: string; open: boolean; name: string; on: string; off: string; error: string }) {
  const refresh = useBookingRefresh();
  const [pending, setPending] = useState<boolean | null>(null);
  const checked = pending ?? open;
  const labelId = useId();
  return (
    <span className="flex items-center gap-2">
      <span id={labelId} className="text-[0.75rem] text-muted-foreground">
        {checked ? on : off}
      </span>
      <Switch
        checked={checked}
        disabled={pending !== null}
        aria-label={name}
        aria-describedby={labelId}
        onCheckedChange={(next) => {
          setPending(next);
          void setSessionOpen({ id, open: next })
            .then((r) => (r.ok ? refresh() : void toast.error(error)))
            .catch(() => void toast.error(error))
            .finally(() => setPending(null));
        }}
      />
    </span>
  );
}

type ExtraDefaults = { name: LocalizedValue<Locale>; description: LocalizedValue<Locale>; startTime: string; durationMinutes: number; capacity: number; creditKind: "day" | "night" | ""; creditCost: number; productId: string; isMemberOnly: boolean; location: string };
type ExtraKind = "day" | "night";

export function ExtraSession({
  onDate,
  defaults,
  labels,
}: {
  onDate: string;
  defaults: Record<ExtraKind, ExtraDefaults>;
  labels: { open: string; kinds: Record<ExtraKind, string>; start: string; hours: string; seats: string; beds: string; add: string; cancel: string; saving: string; saved: string; error: string };
}) {
  const refresh = useBookingRefresh();
  const [kind, setKind] = useState<ExtraKind | null>(null);
  const [start, setStart] = useState("");
  const [minutes, setMinutes] = useState(0);
  const [capacity, setCapacity] = useState(0);
  const [pending, setPending] = useState(false);
  const pick = (k: ExtraKind) => {
    setKind(k);
    setStart(defaults[k].startTime);
    setMinutes(defaults[k].durationMinutes);
    setCapacity(defaults[k].capacity);
  };

  if (!kind)
    return (
      <button type="button" onClick={() => pick("day")} className="border-t border-border px-4 py-3 text-left text-[0.8125rem] font-medium text-[var(--bo-gold)] hover:bg-[var(--bo-row-hover)]">
        + {labels.open}
      </button>
    );

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!kind) return;
    const d = defaults[kind];
    setPending(true);
    try {
      const res = await createSession({
        kind,
        title: d.name,
        ...(Object.values(d.description).some((x) => x?.trim()) ? { description: d.description } : {}),
        startsAt: `${onDate}T${start}`,
        durationMinutes: minutes,
        ...(kind === "night" ? { capacityBeds: capacity } : { capacitySeats: capacity }),
        creditKind: d.creditKind || null,
        creditCost: d.creditCost,
        ...(d.productId ? { productId: d.productId } : {}),
        isMemberOnly: d.isMemberOnly,
        ...(d.location ? { location: d.location } : {}),
        publish: true,
      });
      if (!res.ok) return void toast.error(labels.error);
      toast.success(labels.saved);
      setKind(null);
      refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4 border-t border-border p-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1">
      <div role="group" aria-label={labels.open} className="grid grid-cols-2 gap-2">
        {(["day", "night"] as const).map((k) => (
          <Choice key={k} pressed={kind === k} onClick={() => pick(k)}>
            {labels.kinds[k]}
          </Choice>
        ))}
      </div>
      <div className="grid grid-cols-3 items-start gap-4">
        <FormField label={labels.start} required hint={start ? `– ${endTime(start, minutes)}` : undefined}>
          <Input type="time" required value={start} onChange={(e) => setStart(e.target.value)} />
        </FormField>
        <FormField label={labels.hours} required>
          <Input type="number" required min={0.25} max={24} step={0.25} value={minutes / 60 || ""} onChange={(e) => setMinutes(Math.round(Number(e.target.value) * 60))} />
        </FormField>
        <FormField label={kind === "night" ? labels.beds : labels.seats} required>
          <Input type="number" required min={0} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
        </FormField>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => setKind(null)}>
          {labels.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? labels.saving : labels.add}
        </Button>
      </div>
    </form>
  );
}
