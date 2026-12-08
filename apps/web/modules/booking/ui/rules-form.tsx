"use client";
/**
 * `settings.booking_rules` editor (booking spec 3.0, 5.1 `/admin/sessions/rules` tab 1), one table for
 * what differs per kind of session, then cards with one rule per line. It submits platform's `updateSetting` (passed in by the page as `save`, versioned and
 * audited `settings.update`); a stale version shows "Someone changed these rules, reload".
 */
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Input, Switch, toast } from "@beam/ui";
import type { BookingRules } from "@beam/core/booking";

const str = (v: FormDataEntryValue | null): string => (typeof v === "string" ? v : "");

type SaveResult = { ok: true; data: { version: number } } | { ok: false; error: { code: string; message: string; fields?: Record<string, string> } };

export type RulesFormLabels = Record<
  | "sectionCancellation" | "sectionNoShow" | "sectionCheckIn" | "sectionWindow" | "sectionWaitlist" | "sectionPayAtDesk"
  | "freeCancelHours" | "eventsNeverFree" | "lateCancelReleasesCredit" | "noShowAutoMark" | "noShowAfterEnd" | "noShowReleasesCredit"
  | "bookUntil" | "horizon" | "maxGuests" | "maxSharedBed" | "maxReschedules" | "reminderHours" | "offerCutoff" | "minClaim" | "maxOffers"
  | "checkinOpens" | "checkinCloses" | "revertNoShowDays" | "requireHealth" | "requireEmergency" | "guestAbuse"
  | "day" | "night" | "event" | "save" | "saving" | "saved" | "stale" | "invalid",
  string
>;

const KINDS = ["day", "night", "event"] as const;

/** "Check-in opens (minutes before start)": the part in brackets becomes the small unit line. */
const split = (label: string) => /^(.*?) \((.*)\)$/.exec(label)?.slice(1) ?? [label];

function Words({ label }: { label: string }) {
  const [name, unit] = split(label);
  return (
    <span className="grid min-w-0 gap-0.5">
      <span>{name}</span>
      {unit ? <span className="text-[0.75rem] text-muted-foreground">{unit}</span> : null}
    </span>
  );
}

const CARD = "rounded-xl border border-border bg-card";
const NUMBER = "h-9 w-14 px-1 text-center tabular-nums sm:w-20";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className={`${CARD} min-w-0`}>
      <legend className="sr-only">{title}</legend>
      <h2 aria-hidden="true" className="border-b border-border px-5 py-3.5 text-[0.9375rem] font-semibold">
        {title}
      </h2>
      <div className="divide-y divide-border px-5 text-[0.8125rem]">{children}</div>
    </fieldset>
  );
}

/** One rule: its words on the left, its number or switch on the right. */
function Rule({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-h-14 items-center justify-between gap-4 py-2">
      <Words label={label} />
      {children}
    </label>
  );
}

const numberList = (s: string) =>
  s
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);

export function RulesForm({ value, version, save, labels }: { value: BookingRules; version: number; save: (input: unknown) => Promise<SaveResult>; labels: RulesFormLabels }) {
  const router = useRouter();
  const [current, setCurrent] = useState(version);
  const [pending, setPending] = useState(false);
  const [eventsNeverFree, setEventsNeverFree] = useState(value.free_cancel_hours.event === null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const n = (k: string) => Number(f.get(k));
    const on = (k: string) => f.get(k) === "on";
    const atDesk = KINDS.filter((k) => on(`pad_${k}`));
    const next: BookingRules = {
      ...value,
      free_cancel_hours: { day: n("fc_day"), night: n("fc_night"), event: eventsNeverFree ? null : n("fc_event") },
      late_cancel_releases_credit: on("late_cancel_releases_credit"),
      no_show: { auto_mark: on("ns_auto"), after_end_minutes: n("ns_after"), releases_credit: on("ns_release") },
      book_until_minutes_before_start: { day: n("bu_day"), night: n("bu_night"), event: n("bu_event") },
      booking_horizon_days: n("horizon"),
      max_guests_per_booking: n("max_guests"),
      max_shared_bed_guests_per_booking: n("max_shared_bed"),
      max_reschedules_per_booking: n("max_reschedules"),
      reminder_hours_before: { day: numberList(str(f.get("rh_day"))), night: numberList(str(f.get("rh_night"))), event: numberList(str(f.get("rh_event"))) },
      waitlist: { offer_cutoff_minutes_before_start: n("wl_cutoff"), min_claim_minutes: n("wl_min"), max_offers_per_person_per_session: n("wl_max") },
      check_in: { opens_minutes_before_start: n("ci_opens"), closes_minutes_after_end: n("ci_closes"), revert_no_show_days: n("ci_revert") },
      pay_at_desk: { enabled: atDesk.length > 0, kinds: atDesk },
      require_health_declaration: on("require_health"),
      require_emergency_contact_for_nights: on("require_emergency"),
      guest_abuse: { distinct_guests_per_30_days: n("guest_abuse") },
    };
    setPending(true);
    try {
      const res = await save({ key: "booking_rules", value: next, expectedVersion: current });
      if (res.ok) {
        setCurrent(res.data.version);
        toast.success(labels.saved);
        router.refresh();
      } else toast.error(res.error.code === "conflict" ? labels.stale : `${labels.invalid}${res.error.fields ? ` (${Object.keys(res.error.fields).join(", ")})` : ""}`);
    } finally {
      setPending(false);
    }
  }

  const v = value;
  const num = (name: string, label: string, val: number, min = 0) => (
    <Rule label={label}>
      <Input name={name} type="number" min={min} defaultValue={val} className={NUMBER} />
    </Rule>
  );
  const toggle = (name: string, label: string, checked: boolean) => (
    <Rule label={label}>
      <Switch name={name} defaultChecked={checked} />
    </Rule>
  );
  /** One line of the table: the same rule for a day session, a night and an event. */
  const perKind = (label: string, cell: (kind: (typeof KINDS)[number], name: string) => ReactNode) => (
    <tr className="border-t border-border">
      <th scope="row" className="py-2.5 pr-3 pl-5 text-left font-normal">
        <Words label={label} />
      </th>
      {KINDS.map((k) => (
        <td key={k} className="px-1 py-2.5 text-center sm:px-2 sm:last:pr-5">
          <span className="inline-flex justify-center">{cell(k, `${split(label)[0]} · ${labels[k]}`)}</span>
        </td>
      ))}
    </tr>
  );

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4" noValidate>
      <div className={`${CARD} overflow-x-auto`}>
        <table className="w-full table-fixed text-[0.8125rem]">
          <colgroup>
            <col className="w-[34%] sm:w-[46%]" />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <td />
              {KINDS.map((k) => (
                <th key={k} scope="col" className="px-1 py-3.5 font-semibold sm:px-2 sm:last:pr-5">
                  {labels[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {perKind(labels.bookUntil, (k, name) => (
              <Input name={`bu_${k}`} aria-label={name} type="number" min={0} defaultValue={v.book_until_minutes_before_start[k]} className={NUMBER} />
            ))}
            {perKind(labels.freeCancelHours, (k, name) =>
              k === "event" && eventsNeverFree ? (
                <span className="grid h-9 place-items-center text-muted-foreground">–</span>
              ) : (
                <Input name={`fc_${k}`} aria-label={name} type="number" min={0} defaultValue={v.free_cancel_hours[k] ?? 0} className={NUMBER} />
              ),
            )}
            {perKind(labels.reminderHours, (k, name) => (
              <Input name={`rh_${k}`} aria-label={name} defaultValue={v.reminder_hours_before[k].join(", ")} className={NUMBER} />
            ))}
            {perKind(labels.sectionPayAtDesk, (k, name) => (
              <Switch name={`pad_${k}`} aria-label={name} defaultChecked={v.pay_at_desk.enabled && v.pay_at_desk.kinds.includes(k)} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={labels.sectionWindow}>
          {num("horizon", labels.horizon, v.booking_horizon_days, 1)}
          {num("max_reschedules", labels.maxReschedules, v.max_reschedules_per_booking)}
          {num("max_guests", labels.maxGuests, v.max_guests_per_booking)}
          {num("max_shared_bed", labels.maxSharedBed, v.max_shared_bed_guests_per_booking)}
          {toggle("require_emergency", labels.requireEmergency, v.require_emergency_contact_for_nights)}
          {toggle("require_health", labels.requireHealth, v.require_health_declaration)}
        </Section>
        <Section title={`${labels.sectionCancellation} & ${labels.sectionNoShow.toLowerCase()}`}>
          <Rule label={labels.eventsNeverFree}>
            <Switch checked={eventsNeverFree} onCheckedChange={setEventsNeverFree} />
          </Rule>
          {toggle("late_cancel_releases_credit", labels.lateCancelReleasesCredit, v.late_cancel_releases_credit)}
          {toggle("ns_release", labels.noShowReleasesCredit, v.no_show.releases_credit)}
          {toggle("ns_auto", labels.noShowAutoMark, v.no_show.auto_mark)}
          {num("ns_after", labels.noShowAfterEnd, v.no_show.after_end_minutes)}
          {num("ci_revert", labels.revertNoShowDays, v.check_in.revert_no_show_days)}
        </Section>
        <Section title={labels.sectionCheckIn}>
          {num("ci_opens", labels.checkinOpens, v.check_in.opens_minutes_before_start)}
          {num("ci_closes", labels.checkinCloses, v.check_in.closes_minutes_after_end)}
          {num("guest_abuse", labels.guestAbuse, v.guest_abuse.distinct_guests_per_30_days, 1)}
        </Section>
        <Section title={labels.sectionWaitlist}>
          {num("wl_cutoff", labels.offerCutoff, v.waitlist.offer_cutoff_minutes_before_start)}
          {num("wl_min", labels.minClaim, v.waitlist.min_claim_minutes)}
          {num("wl_max", labels.maxOffers, v.waitlist.max_offers_per_person_per_session, 1)}
        </Section>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? labels.saving : labels.save}
        </Button>
      </div>
    </form>
  );
}
