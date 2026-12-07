"use client";

/**
 * The visual sitemap of `/admin/site`: the website as a tree of page cards on a canvas you drag
 * (mouse or finger) and zoom (wheel, pinch, buttons). A card opens the page's editor, its corner
 * button the live page. The cards are ordinary links in menu order inside nested lists; a card
 * that gets the keyboard focus slides into view.
 */
import Image from "next/image";
import NextLink from "next/link";
import type { Route } from "next";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "@beam/ui";
import { fitView, layoutSitemap, READABLE_ZOOM, zoomAt, type Box, type Sitemap, type View } from "./sitemap-tree";

export type SitemapCard = {
  pageId: string;
  title: string;
  address: string | null;
  isLive: boolean;
  image: { url: string; width: number; height: number } | null;
  /** Only when the page needs attention: the short reason, and everything there is to say. */
  mark: { label: string; detail: string } | null;
};
export type SiteMapLabels = { title: string; zoomIn: string; zoomOut: string; fit: string; openLive: string };

/** The pointer may wobble this many pixels during a click; more is a drag. */
const DRAG_PX = 5;
const ZOOM_STEP = 1.25;
/** The canvas the server lays the map out for; the browser measures the real one. */
const ASSUMED_CANVAS = { width: 1100, height: 560 };

const at = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

/** A page without pictures: a few lines of text. */
function TextSketch() {
  return (
    <span aria-hidden="true" className="grid h-full content-center gap-1.5 bg-muted px-4 [&>span]:h-1 [&>span]:rounded-full [&>span]:bg-[var(--bo-track)]">
      <span className="w-2/5" />
      <span className="w-4/5" />
      <span className="w-3/5" />
    </span>
  );
}

function PageCard({ page, box, isHome = false, openLive }: { page: SitemapCard; box: Box; isHome?: boolean; openLive: string }) {
  return (
    <div
      data-page-id={page.pageId}
      style={at(box)}
      className={cn(
        "group absolute flex overflow-hidden rounded-xl border border-border bg-card shadow-[var(--bo-shadow)] transition-colors hover:border-[var(--bo-gold)] has-[[data-card-link]:focus-visible]:ring-2 has-[[data-card-link]:focus-visible]:ring-ring",
        !isHome && "flex-col",
      )}
    >
      <span className={cn("relative block shrink-0 overflow-hidden", isHome ? "w-24" : "h-14")}>
        {page.image ? <Image src={page.image.url} alt="" width={page.image.width} height={page.image.height} sizes="240px" className="size-full object-cover" /> : <TextSketch />}
      </span>
      <span className={cn("grid min-w-0 flex-1 content-center", isHome ? "px-3.5" : "border-t border-border px-2.5")}>
        <NextLink
          href={`/admin/site/pages/${page.pageId}` as Route}
          prefetch={false}
          data-card-link=""
          title={page.mark ? `${page.title} · ${page.mark.detail}` : page.title}
          className="truncate text-[0.90625rem] leading-5 font-semibold tracking-[-0.01em] outline-none after:absolute after:inset-0 after:content-['']"
        >
          {page.title}
        </NextLink>
        {page.address ? <span className="truncate text-[0.75rem] leading-4 text-muted-foreground">{page.address}</span> : null}
      </span>
      {page.mark ? (
        <span className="pointer-events-none absolute top-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1.5 rounded-full bg-card px-2 py-0.5 text-[0.71875rem] font-semibold text-[var(--status-warn)] shadow-sm">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[var(--status-warn-solid)]" />
          <span className="truncate">{page.mark.label}</span>
        </span>
      ) : null}
      {page.isLive && page.address ? (
        <a
          href={page.address}
          target="_blank"
          rel="noopener"
          aria-label={`${openLive}: ${page.title}`}
          title={openLive}
          className="absolute top-1.5 right-1.5 z-[1] grid size-7 place-items-center rounded-full bg-card text-foreground opacity-0 shadow-sm transition-opacity group-hover:opacity-100 hover:bg-muted focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring [@media(hover:none)]:opacity-100"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
            <path d="M7 17 17 7M8 7h9v9" />
          </svg>
        </a>
      ) : null}
    </div>
  );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
        {children}
      </svg>
    </button>
  );
}

export function SiteMap({ map, labels, className }: { map: Sitemap<SitemapCard>; labels: SiteMapLabels; className?: string }) {
  const canvas = useRef<HTMLDivElement>(null);
  /** The fingers or the mouse on the canvas, and whether they moved enough to be a drag. */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef({ x: 0, y: 0 });
  const dragging = useRef(false);
  /** Until the first drag or zoom the map keeps fitting the canvas when the window changes. */
  const untouched = useRef(true);
  const [size, setSize] = useState(ASSUMED_CANVAS);
  const [view, setView] = useState<(View & { glide?: boolean }) | null>(null);
  const layout = useMemo(() => layoutSitemap(map, size), [map, size]);

  const fit = (min?: number) => {
    const { clientWidth: width, clientHeight: height } = canvas.current!;
    if (!width || !height) return;
    setSize({ width, height });
    setView({ ...fitView(layoutSitemap(map, { width, height }), { width, height }, min), glide: min === undefined });
  };
  const change = (next: (v: View) => View, glide = false) => {
    untouched.current = false;
    setView((v) => v && { ...next(v), glide });
  };

  useEffect(() => {
    const el = canvas.current!;
    const observer = new ResizeObserver(() => untouched.current && fit(READABLE_ZOOM));
    observer.observe(el);
    // React's own wheel listener is passive and could not stop the page from scrolling along.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) change((v) => ({ ...v, x: v.x - e.deltaX }));
      else change((v) => zoomAt(v, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - box.left, e.clientY - box.top));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `fit` and `change` read refs and `map` only
  }, [map]);

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    if (e.isPrimary) {
      pointers.current.clear();
      dragging.current = false;
      start.current = { x: e.clientX, y: e.clientY };
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: PointerEvent) => {
    // No button down: the mouse was released outside the canvas.
    if (!e.buttons) pointers.current.delete(e.pointerId);
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    if (!dragging.current) {
      if (pointers.current.size === 1 && Math.hypot(now.x - start.current.x, now.y - start.current.y) < DRAG_PX) return;
      dragging.current = true;
    }
    // Only a drag is captured: a captured press would never click the card under it.
    canvas.current?.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, now);
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (!other) return change((v) => ({ ...v, x: v.x + now.x - last.x, y: v.y + now.y - last.y }));
    // Two fingers: the map follows their middle and scales with their distance.
    const box = canvas.current!.getBoundingClientRect();
    const factor = Math.hypot(now.x - other.x, now.y - other.y) / (Math.hypot(last.x - other.x, last.y - other.y) || 1);
    const move = { x: (now.x - last.x) / 2, y: (now.y - last.y) / 2 };
    change((v) => zoomAt({ ...v, x: v.x + move.x, y: v.y + move.y }, factor, (now.x + other.x) / 2 - box.left, (now.y + other.y) / 2 - box.top));
  };
  const onPointerEnd = (e: PointerEvent) => pointers.current.delete(e.pointerId);
  /** The click that ends a drag opens nothing; `dragging` lasts until the next press. Enter on a card has `detail` 0. */
  const onClickCapture = (e: MouseEvent) => {
    if (!dragging.current || e.detail === 0) return;
    e.preventDefault();
    e.stopPropagation();
  };
  /** Keyboard only: a mouse press also focuses the card, and must not move the map. */
  const onFocus = (e: FocusEvent) => {
    const card = e.target.closest<HTMLElement>("[data-page-id]");
    if (!card || pointers.current.size) return;
    const { clientWidth, clientHeight } = canvas.current!;
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = card;
    /** How far to move so that `from`..`to` lies inside the canvas, 16px from its edge. */
    const into = (from: number, to: number, length: number) => (from < 16 ? 16 - from : Math.min(0, length - 16 - to));
    change((v) => {
      const left = v.x + offsetLeft * v.zoom;
      const top = v.y + offsetTop * v.zoom;
      return { ...v, x: v.x + into(left, left + offsetWidth * v.zoom, clientWidth), y: v.y + into(top, top + offsetHeight * v.zoom, clientHeight) };
    }, true);
  };
  const zoomBy = (factor: number) => change((v) => zoomAt(v, factor, canvas.current!.clientWidth / 2, canvas.current!.clientHeight / 2), true);

  // Dragging only moves the layer around the cards, so they render once per layout.
  const cards = useMemo(
    () => (
      <>
        <svg aria-hidden="true" width={layout.width} height={layout.height} fill="none" stroke="var(--chart-6)" strokeWidth="1.5" className="absolute inset-0 overflow-visible">
          {layout.lines.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </svg>
        <ul>
          {map.home && layout.home ? (
            <li>
              <PageCard page={map.home} box={layout.home} isHome openLive={labels.openLive} />
            </li>
          ) : null}
          {map.branches.map((b, i) => {
            const place = layout.branches[i]!;
            return (
              <li key={b.key}>
                {place.label ? (
                  <span style={at(place.label)} title={b.label ?? undefined} className="absolute flex items-center rounded-lg border border-border bg-card px-3 text-[0.8125rem] font-semibold shadow-[var(--bo-shadow)]">
                    <span className="truncate">{b.label}</span>
                  </span>
                ) : null}
                {b.pages.length ? (
                  <ul>
                    {b.pages.map((p, j) => (
                      <li key={p.pageId}>
                        <PageCard page={p} box={place.pages[j]!} openLive={labels.openLive} />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      </>
    ),
    [map, layout, labels.openLive],
  );

  return (
    <section aria-label={labels.title} data-testid="site-map" className={cn("relative overflow-hidden rounded-xl border border-border", className)}>
      <div
        ref={canvas}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={onClickCapture}
        onDragStart={(e) => e.preventDefault()}
        onFocus={onFocus}
        style={view ? { backgroundSize: `${22 * view.zoom}px ${22 * view.zoom}px`, backgroundPosition: `${view.x}px ${view.y}px` } : undefined}
        className={cn(
          "texture-dots absolute inset-0 cursor-grab touch-none overflow-clip bg-[var(--bo-row-hover)] select-none active:cursor-grabbing",
          view?.glide && "transition-[background-size,background-position] duration-200 ease-out",
        )}
      >
        <div
          data-testid="site-map-layer"
          style={{ width: layout.width, height: layout.height, ...(view ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` } : {}) }}
          className={cn("absolute top-0 left-0 origin-top-left", !view && "opacity-0", view?.glide && "transition-transform duration-200 ease-out")}
        >
          {cards}
        </div>
      </div>
      {/* The top corner is always free: only Home sits on that row. */}
      <div className="absolute top-3 right-3 flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5 shadow-[var(--bo-shadow)]">
        <ZoomButton label={labels.zoomOut} onClick={() => zoomBy(1 / ZOOM_STEP)}>
          <path d="M5 12h14" />
        </ZoomButton>
        <ZoomButton label={labels.zoomIn} onClick={() => zoomBy(ZOOM_STEP)}>
          <path d="M5 12h14M12 5v14" />
        </ZoomButton>
        <ZoomButton
          label={labels.fit}
          onClick={() => {
            untouched.current = true;
            fit();
          }}
        >
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </ZoomButton>
      </div>
    </section>
  );
}
