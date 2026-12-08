"use client";
/**
 * The form of one weekly time (`SeriesCard`): which days, from what hour, how long, how many
 * places. A new one takes several hours and makes one weekly time per hour (`createTemplates`);
 * editing saves the version it opened (`updateTemplate`) and then the switch
 * (`setTemplateActive`). Warnings never block the save. Texts come from the card.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Checkbox, FormField, Input, Label, LocalizedInput, NavIcon, Switch, cn, toast, type LocalizedInputLabels, type LocalizedValue } from "@beam/ui";
import { createTemplates, setTemplateActive, updateTemplate } from "../actions/templates";
import { useCardDone } from "./booking-refresh";
import { endTime } from "./end-time";

type Locale = "nl-BE" | "fr-BE" | "en";
const LOCALES: readonly Locale[] = ["nl-BE", "fr-BE", "en"];
const KINDS = ["day", "night", "event"] as const;
type Kind = (typeof KINDS)[number];
const KIND_ICON: Record<Kind, string> = { day: "sun", night: "moon", event: "ticket" };

type Values = {
  name: LocalizedValue<Locale>;
  description: LocalizedValue<Locale>;
  startTime: string;
  durationMinutes: number;
  capacity: number;
  creditKind: "day" | "night" | "";
  creditCost: number;
  productId: string;
  isMemberOnly: boolean;
  location: string;
};

export type SeriesFormLabels = {
  title: string;
  intro: string;
  active: string;
  kind: string;
  kinds: Record<Kind, string>;
  days: string;
  weekdays: string[];
  start: string;
  addTime: string;
  removeTime: string;
  hours: string;
  seats: string;
  beds: string;
  more: string;
  name: LocalizedInputLabels<Locale>;
  description: LocalizedInputLabels<Locale>;
  location: string;
  from: string;
  until: string;
  creditKind: string;
  creditCost: string;
  product: string;
  memberOnly: string;
  none: string;
  save: string;
  add: string;
  saving: string;
  saved: string;
  pickDay: string;
  incomplete: string;
  warningOverlap: string;
  warningHours: string;
  errors: Record<string, string>;
};

const selectClass = "h-9 w-full rounded-lg border border-input bg-card px-2.5 text-[0.8125rem]";

/** A round choice button that stays pressed. */
export function Choice({ pressed, onClick, children, className, ...rest }: { pressed: boolean; onClick: () => void; children: ReactNode; className?: string; "aria-label"?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-[0.8125rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        pressed ? "border-[var(--bo-navy)] bg-[var(--bo-navy)] text-white" : "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function SeriesForm({
  series,
  initial,
  defaults,
  products,
  today,
  labels,
}: {
  series: { id: string; version: number; isActive: boolean } | null;
  initial: Values & { kind: Kind; weekdays: number[]; activeFromOn: string; activeToOn: string };
  defaults: Record<Kind, Values>;
  products: Array<{ id: string; label: string }>;
  today: string;
  labels: SeriesFormLabels;
}) {
  const done = useCardDone("/admin/sessions/templates");
  const [v, setV] = useState(initial);
  const [times, setTimes] = useState([initial.startTime]);
  const [active, setActive] = useState(series?.isActive ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = (patch: Partial<typeof initial>) => setV((cur) => ({ ...cur, ...patch }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!v.weekdays.length) return setError(labels.pickDay);
    const nameComplete = LOCALES.every((l) => (v.name[l] ?? "").trim());
    if (active && !nameComplete) return setError(labels.incomplete);
    setPending(true);
    setError(null);
    const common = {
      name: v.name,
      description: LOCALES.some((l) => (v.description[l] ?? "").trim()) ? v.description : null,
      weekdays: v.weekdays,
      durationMinutes: v.durationMinutes,
      capacitySeats: v.kind === "night" ? null : v.capacity,
      capacityBeds: v.kind === "night" ? v.capacity : null,
      creditKind: v.creditKind || null,
      creditCost: v.creditCost,
      productId: v.productId || null,
      isMemberOnly: v.isMemberOnly,
      location: v.location.trim() || null,
      activeFromOn: v.activeFromOn,
      activeToOn: v.activeToOn || null,
    };
    try {
      const res = series ? await updateTemplate({ ...common, id: series.id, expectedVersion: series.version, startTime: times[0] }) : await createTemplates({ ...common, kind: v.kind, startTimes: times.filter(Boolean) });
      const toggled = res.ok && series && series.isActive !== active ? await setTemplateActive({ id: series.id, isActive: active }) : null;
      const failed = !res.ok ? res.error : toggled && !toggled.ok ? toggled.error : null;
      if (failed || !res.ok) {
        const reason = failed?.code === "conflict" ? failed.message : (failed?.code ?? "validation");
        return setError(labels.errors[reason] ?? labels.errors.validation ?? reason);
      }
      const warnings = new Set(res.data.warnings.map((w) => (w.code === "location_overlap" ? labels.warningOverlap : `${labels.warningHours}: ${labels.weekdays[Number(w.detail) - 1] ?? w.detail}`)));
      if (warnings.size) toast.warning(labels.saved, { description: [...warnings].join(" · ") });
      else toast.success(labels.saved);
      done();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-5 has-[details[open]]:max-w-5xl" data-testid="series-form">
      <div className="flex items-start justify-between gap-4 pr-8">
        <div className="grid gap-1">
          <h2 className="text-[1.0625rem] font-semibold">{labels.title}</h2>
          <p className="text-[0.8125rem] text-muted-foreground">{labels.intro}</p>
        </div>
        {series ? (
          <Label className="flex shrink-0 items-center gap-2 text-[0.8125rem]">
            <Switch
              checked={active}
              onCheckedChange={(on) => {
                setActive(on);
                // A time that ended runs on without an end date when it is switched on again.
                if (on && v.activeToOn && v.activeToOn < today) pick({ activeToOn: "" });
              }}
            />
            {labels.active}
          </Label>
        ) : null}
      </div>

      {/* "More settings" opens beside the basics on a wide screen, so the pop-up never scrolls. */}
      <div className="grid items-start gap-5 has-[details[open]]:lg:grid-cols-2">
        <div className="grid gap-5">
          {series ? null : (
            <div role="group" aria-label={labels.kind} className="grid grid-cols-3 gap-2">
              {KINDS.map((k) => (
                <Choice
                  key={k}
                  pressed={v.kind === k}
                  className="h-11"
                  onClick={() => {
                    pick({ ...defaults[k], kind: k });
                    setTimes([defaults[k].startTime]);
                  }}
                >
                  <NavIcon icon={KIND_ICON[k]} className="size-4" />
                  {labels.kinds[k]}
                </Choice>
              ))}
            </div>
          )}

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-[0.8125rem] font-medium">{labels.days}</legend>
            <div className="grid grid-cols-7 gap-1.5">
              {labels.weekdays.map((name, i) => {
                const on = v.weekdays.includes(i + 1);
                return (
                  <Choice key={name} aria-label={name} pressed={on} className="px-0" onClick={() => pick({ weekdays: on ? v.weekdays.filter((d) => d !== i + 1) : [...v.weekdays, i + 1].sort((a, b) => a - b) })}>
                    {name.slice(0, 2)}
                  </Choice>
                );
              })}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr_1fr]">
            <div className="grid content-start gap-2">
              <span className="text-sm leading-none font-medium">{labels.start}</span>
              {times.map((time, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input type="time" required aria-label={labels.start} value={time} onChange={(e) => setTimes(times.map((x, j) => (j === i ? e.target.value : x)))} className="w-28" />
                  <span className="text-[0.75rem] whitespace-nowrap text-muted-foreground tabular-nums">– {endTime(time, v.durationMinutes)}</span>
                  {times.length > 1 ? (
                    <button type="button" aria-label={labels.removeTime} onClick={() => setTimes(times.filter((_, j) => j !== i))} className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground">
                      ×
                    </button>
                  ) : null}
                </div>
              ))}
              {series || times.length >= 12 ? null : (
                <button type="button" onClick={() => setTimes([...times, endTime(times.at(-1) ?? "10:00", v.durationMinutes)])} className="w-fit text-[0.75rem] font-medium text-[var(--bo-gold)] hover:underline">
                  + {labels.addTime}
                </button>
              )}
            </div>
            <FormField label={labels.hours} required className="content-start">
              <Input type="number" min={0.25} max={24} step={0.25} required value={v.durationMinutes / 60 || ""} onChange={(e) => pick({ durationMinutes: Math.round(Number(e.target.value) * 60) })} />
            </FormField>
            <FormField label={v.kind === "night" ? labels.beds : labels.seats} required className="content-start">
              <Input type="number" min={0} required value={v.capacity} onChange={(e) => pick({ capacity: Number(e.target.value) })} />
            </FormField>
          </div>
        </div>

        <details className="group rounded-xl border border-border bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[0.8125rem] font-medium [&::-webkit-details-marker]:hidden">
            {labels.more}
            <NavIcon icon="chevron-right" className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
          </summary>
          <div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2">
            <LocalizedInput name="name" value={v.name} onChange={(name) => pick({ name })} locales={LOCALES} labels={labels.name} className="sm:col-span-2" />
            <LocalizedInput name="description" value={v.description} onChange={(description) => pick({ description })} locales={LOCALES} labels={labels.description} multiline className="sm:col-span-2" />
            <FormField label={labels.from} required>
              <Input type="date" required value={v.activeFromOn} onChange={(e) => pick({ activeFromOn: e.target.value })} />
            </FormField>
            <FormField label={labels.until}>
              <Input type="date" min={v.activeFromOn} value={v.activeToOn} onChange={(e) => pick({ activeToOn: e.target.value })} />
            </FormField>
            <FormField label={labels.product}>
              <select value={v.productId} onChange={(e) => pick({ productId: e.target.value })} className={selectClass}>
                <option value="">{labels.none}</option>
                {products.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={labels.location}>
              <Input value={v.location} maxLength={200} onChange={(e) => pick({ location: e.target.value })} />
            </FormField>
            <FormField label={labels.creditKind}>
              <select value={v.creditKind} onChange={(e) => pick({ creditKind: e.target.value as Values["creditKind"] })} className={selectClass}>
                {v.kind === "event" ? <option value="">{labels.none}</option> : null}
                <option value="day">{labels.kinds.day}</option>
                <option value="night">{labels.kinds.night}</option>
              </select>
            </FormField>
            <FormField label={labels.creditCost}>
              <Input type="number" min={0} max={10} value={v.creditCost} onChange={(e) => pick({ creditCost: Number(e.target.value) })} />
            </FormField>
            <Label className="flex items-center gap-2 text-[0.8125rem] sm:col-span-2">
              <Checkbox checked={v.isMemberOnly} onCheckedChange={(on) => pick({ isMemberOnly: on === true })} />
              {labels.memberOnly}
            </Label>
          </div>
        </details>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p role="alert" className="text-[0.8125rem] text-[var(--status-bad)]">
          {error}
        </p>
        <Button type="submit" disabled={pending}>
          {pending ? labels.saving : series ? labels.save : labels.add}
        </Button>
      </div>
    </form>
  );
}
