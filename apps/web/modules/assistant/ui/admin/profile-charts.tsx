"use client";

/**
 * The profile's own charts next to `activity-charts`: `Ring` (one percentage, the arc draws itself
 * and the figure counts up), `AreaLine` (one amount per month, the line draws itself, with a hover
 * column and tooltip) and `Spark` (a few tiny columns inside a report finding). Plain SVG.
 */
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@beam/ui";

/** Counts from 0 to `value` once it is on screen; the server (and reduced motion) shows the end value. */
export function CountUp({ value, format = String }: { value: number; format?: (v: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const started = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / 900);
      el.textContent = format(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      el.textContent = format(value);
    };
    // `format` is a fresh function on every render; only a new value counts again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <span ref={ref}>{format(value)}</span>;
}

/** One percentage as a ring; `null` is an empty ring with a dash. Made for the navy surface. */
export function Ring({ value, label, sub }: { value: number | null; label: string; sub: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3" role="img" aria-label={`${label}: ${value === null ? sub : `${value}%, ${sub}`}`}>
      <span className="relative grid size-16 shrink-0 place-items-center">
        <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90" aria-hidden="true">
          <circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="6" />
          {value ? <circle cx="32" cy="32" r="27" fill="none" stroke="#e8c26a" strokeWidth="6" strokeLinecap="round" pathLength={100} strokeDasharray={`${value} 100`} className="ring-draw" /> : null}
        </svg>
        <span aria-hidden="true" className="text-[0.9375rem] font-semibold tabular-nums">
          {value === null ? "–" : <CountUp value={value} format={(v) => `${v}%`} />}
        </span>
      </span>
      <span aria-hidden="true" className="grid min-w-0 leading-snug">
        <span className="text-[0.8125rem] font-semibold">{label}</span>
        <span className="text-[0.75rem] opacity-70">{sub}</span>
      </span>
    </div>
  );
}

// Drawn for a third of the page, so the figures stay readable.
const W = 360;
const H = 236;
const PAD = { left: 44, right: 10, top: 12, bottom: 24 };

/** One amount (cents) per month as a line over a soft area; the accessible name carries every figure. */
export function AreaLine({ title, labels, values, locale, emptyText }: { title: string; labels: string[]; values: number[]; locale: string; emptyText: string }) {
  const euro = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const format = (cents: number) => euro.format(cents / 100);
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(0, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(1, values.length);
  const x = (i: number) => PAD.left + slot * i + slot / 2;
  const y = (v: number) => PAD.top + plotH - (top ? v / top : 0) * plotH;
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <figure className="grid gap-2 has-[>p]:h-full has-[>p]:grid-rows-[auto_1fr] not-has-[>p]:content-start">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm font-semibold">{title}</span>
        {total ? <span className="text-xs text-muted-foreground tabular-nums">{format(total)}</span> : null}
      </figcaption>
      {!total ? (
        <p className="grid place-items-center rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="relative" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}: ${labels.map((l, i) => `${l} ${format(values[i] ?? 0)}`).join(", ")}`}>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#b58322" stopOpacity="0.32" />
                <stop offset="1" stopColor="#b58322" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, top / 2, top].map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={v === 0 ? 0.25 : 0.1} />
                <text x={PAD.left - 6} y={y(v) + 3.5} fontSize="10" textAnchor="end" fill="currentColor" fillOpacity="0.55">
                  {format(v)}
                </text>
              </g>
            ))}
            <path d={`${line}L${x(values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#${id})`} className="bar-rise" />
            <path d={line} fill="none" stroke="#b58322" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1" className="line-draw" />
            {labels.map((l, i) => (
              <g key={l + String(i)}>
                {hover === i ? <line x1={x(i)} x2={x(i)} y1={PAD.top} y2={y(0)} stroke="currentColor" strokeOpacity="0.2" /> : null}
                {hover === i || (values[i] ?? 0) > 0 ? <circle cx={x(i)} cy={y(values[i] ?? 0)} r={hover === i ? 5 : 4} fill="#b58322" stroke="var(--card, #fff)" strokeWidth="2" /> : null}
                <text x={x(i)} y={H - 7} fontSize="10" textAnchor="middle" fill="currentColor" fillOpacity="0.55">
                  {l}
                </text>
                <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH + PAD.bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            ))}
          </svg>
          {hover !== null ? (
            <p className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border bg-popover px-2.5 py-1 text-xs whitespace-nowrap shadow-lg" style={{ left: `${Math.min(88, Math.max(12, (x(hover) / W) * 100))}%` }}>
              {labels[hover]} <span className="ml-1 font-semibold tabular-nums">{format(values[hover] ?? 0)}</span>
            </p>
          ) : null}
        </div>
      )}
    </figure>
  );
}

/** Tiny columns without an axis; the caller's text carries the meaning. */
export function Spark({ values, className }: { values: number[]; className?: string }) {
  const max = Math.max(...values, 0);
  if (!max) return null;
  return (
    <span aria-hidden="true" className={cn("flex h-9 items-end gap-[3px]", className)}>
      {values.map((v, i) => (
        <span key={i} className="bar-rise min-w-0 flex-1 rounded-[2px]" style={{ height: v ? `${Math.max(12, (v / max) * 100)}%` : "2px", background: v ? "#d9a441" : "currentColor", opacity: v ? 1 : 0.2, animationDelay: `${i * 35}ms` }} />
      ))}
    </span>
  );
}
