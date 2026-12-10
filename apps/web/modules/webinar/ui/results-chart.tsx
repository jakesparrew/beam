"use client";
/**
 * Viewers per minute of a live webinar: one area that shows where people left, with the figure of the
 * minute under the pointer. Plain SVG; the accessible name carries the peak and the last minute.
 */
import { useId, useState } from "react";

const W = 640;
const H = 200;
const PAD = { left: 30, right: 8, top: 10, bottom: 22 };

export function ViewersChart({ perMinute, labels }: { perMinute: number[]; labels: { title: string; viewers: string; minute: string } }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const n = perMinute.length;
  const top = Math.max(1, ...perMinute);
  const x = (i: number) => PAD.left + (n > 1 ? (i / (n - 1)) * (W - PAD.left - PAD.right) : 0);
  const y = (v: number) => PAD.top + (1 - v / top) * (H - PAD.top - PAD.bottom);
  const line = perMinute.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const ticks = [...new Set([0, Math.round(top / 2), top])];
  const step = n <= 30 ? 5 : n <= 75 ? 10 : 20;
  const at = (clientX: number, box: DOMRect) => Math.max(0, Math.min(n - 1, Math.round((((clientX - box.left) / box.width) * W - PAD.left) / ((W - PAD.left - PAD.right) / Math.max(1, n - 1)))));
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none"
        role="img"
        aria-label={`${labels.title}: max ${top}, ${labels.minute} ${n}: ${perMinute[n - 1] ?? 0}`}
        onPointerMove={(e) => setHover(at(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#b8892f" stopOpacity="0.28" />
            <stop offset="1" stopColor="#b8892f" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth="1" />
            <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
              {t}
            </text>
          </g>
        ))}
        {perMinute.map((_, i) =>
          i % step === 0 ? (
            <text key={i} x={x(i)} y={H - 5} textAnchor={i ? "middle" : "start"} className="fill-muted-foreground text-[11px] tabular-nums">
              {i}′
            </text>
          ) : null,
        )}
        <path d={`${line} L${x(n - 1)} ${y(0)} L${x(0)} ${y(0)} Z`} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke="#b8892f" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null ? (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={y(0)} className="stroke-muted-foreground" strokeWidth="1" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(perMinute[hover]!)} r="4.5" fill="#b8892f" className="stroke-card" strokeWidth="2" />
          </g>
        ) : null}
      </svg>
      {hover !== null ? (
        <p className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md bg-foreground px-2 py-1 text-[0.75rem] font-medium whitespace-nowrap text-background" style={{ left: `clamp(4rem, ${(x(hover) / W) * 100}%, calc(100% - 4rem))` }} aria-hidden="true">
          {labels.minute} {hover} · {perMinute[hover]} {labels.viewers}
        </p>
      ) : null}
    </div>
  );
}
