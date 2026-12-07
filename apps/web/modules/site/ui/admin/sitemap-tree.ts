/**
 * The visual sitemap of `/admin/site`, without React: `buildSitemap` turns the stored menus (the
 * ones the public header and footer render) and the pages into Home with its branches, and
 * `layoutSitemap` gives every card its place and draws the lines. A menu is two levels deep, so
 * the tree is Home, then branches, then pages.
 */
import type { Locale } from "@beam/core/i18n";
import type { NavItem, NavMenuKey, PageKind, PageStatus } from "@beam/core/site";

type TreePage = { pageId: string; kind: PageKind; status: PageStatus };
/** `label` is null when the branch is one page that hangs directly under Home. */
export type SitemapBranch<P> = { key: string; label: string | null; pages: P[] };
export type Sitemap<P> = { home: P | null; branches: SitemapBranch<P>[] };

const pageTargets = (items: readonly NavItem[]): string[] =>
  items.flatMap((i) => [...(i.target.kind === "page" ? [i.target.pageId] : []), ...pageTargets(i.children ?? [])]);

/**
 * Home, the header menu in its order, then the pages only the footer links, the legal pages and
 * the pages in no menu. Every page that is not archived appears once, at its first place. Blog
 * posts and event pages that no menu links follow their overview page.
 */
export function buildSitemap<P extends TreePage>(
  pages: readonly P[],
  menus: Record<NavMenuKey, readonly NavItem[]>,
  labels: Record<"footer" | "legal" | "other", string>,
  locale: Locale,
): Sitemap<P> {
  const left = new Map(pages.filter((p) => p.status !== "archived").map((p) => [p.pageId, p]));
  const home = [...left.values()].find((p) => p.kind === "home") ?? null;
  if (home) left.delete(home.pageId);
  const linked = new Set(pageTargets([...menus.header, ...menus.footer, ...menus.legal]));
  const take = (pageId: string): P[] => {
    const page = left.get(pageId);
    if (!page) return [];
    left.delete(pageId);
    const below = page.kind === "events_index" ? "event" : page.kind === "blog_index" ? "post" : null;
    return [page, ...[...left.values()].filter((p) => p.kind === below && !linked.has(p.pageId)).flatMap((p) => take(p.pageId))];
  };

  const header = menus.header.flatMap((item): SitemapBranch<P>[] => {
    const own = pageTargets([item]).flatMap(take);
    const isPage = item.target.kind === "page";
    // An item that links elsewhere (the booking flow, another website) keeps its name on the map.
    if (isPage && !own.length) return [];
    return [{ key: item.id, label: isPage && own.length === 1 ? null : item.label[locale] || Object.values(item.label).find(Boolean) || "", pages: own }];
  });
  const footer = pageTargets(menus.footer).flatMap(take);
  const legalKind = [...left.values()].filter((p) => p.kind === "legal").map((p) => p.pageId);
  const legal = [...pageTargets(menus.legal), ...legalKind].flatMap(take);
  const other = [...left.keys()].flatMap(take);
  const outside = [
    { key: "footer", label: labels.footer, pages: footer },
    { key: "legal", label: labels.legal, pages: legal },
    { key: "other", label: labels.other, pages: other },
  ];
  return { home, branches: [...header, ...outside.filter((b) => b.pages.length)] };
}

// ---------------------------------------------------------------------------------------------
// Places and lines
// ---------------------------------------------------------------------------------------------

export type Box = { x: number; y: number; w: number; h: number };
type Size = { width: number; height: number };
export type SitemapLayout = Size & { home: Box | null; branches: { label: Box | null; pages: Box[] }[]; lines: string[] };

const HOME = { w: 240, h: 68 };
const CARD = { w: 164, h: 100 };
const LABEL_H = 30;
/** Between Home and the branches; beside a card for its line; between cards; between branches. */
const LEVEL = 36;
const INDENT = 14;
const CARD_GAP = 10;
const BRANCH_GAP = 22;

type Point = [x: number, y: number];

/** An SVG path through the points with rounded corners. */
function roundedPath(points: Point[], radius = 8): string {
  const towards = ([ax, ay]: Point, [bx, by]: Point) => {
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const t = Math.min(radius, length / 2) / length;
    return `${ax + (bx - ax) * t} ${ay + (by - ay) * t}`;
  };
  const corners = points.slice(1, -1).map((p, i) => `L${towards(p, points[i]!)}Q${p.join(" ")} ${towards(p, points[i + 2]!)}`);
  return `M${points[0]!.join(" ")}${corners.join("")}L${points.at(-1)!.join(" ")}`;
}

/** One column per branch; a branch with more than `rows` pages continues in a next column. */
function layoutWith(map: Sitemap<unknown>, rows: number): SitemapLayout {
  const top = map.home ? HOME.h + LEVEL : 0;
  const cardsTop = top + LABEL_H + CARD_GAP;
  let x = 0;
  const branches = map.branches.map((b) => {
    const left = x;
    const indent = b.label === null ? 0 : INDENT;
    const column = indent + CARD.w + CARD_GAP;
    const w = Math.max(1, Math.ceil(b.pages.length / rows)) * column - CARD_GAP;
    x += w + BRANCH_GAP;
    return {
      label: b.label === null ? null : { x: left, y: top, w, h: LABEL_H },
      pages: b.pages.map((_, i) => ({ x: left + Math.floor(i / rows) * column + indent, y: cardsTop + (i % rows) * (CARD.h + CARD_GAP), ...CARD })),
    };
  });
  const boxes = branches.flatMap((b) => [...(b.label ? [b.label] : []), ...b.pages]);
  const width = Math.max(HOME.w, x - BRANCH_GAP);
  const height = Math.max(HOME.h, ...boxes.map((b) => b.y + b.h));

  const lines = branches.flatMap(({ label, pages }) => {
    const head = label ?? pages[0]!;
    const centre = head.x + head.w / 2;
    const bus = HOME.h + LEVEL / 2;
    const fromHome = map.home ? [roundedPath([[width / 2, HOME.h], [width / 2, bus], [centre, bus], [centre, head.y]])] : [];
    if (!label) return fromHome;
    const start = label.x + INDENT / 2;
    const bottom = label.y + label.h;
    const toPages = pages.map((p) => {
      const spine = p.x - INDENT / 2;
      const middle = p.y + p.h / 2;
      const across: Point[] = spine === start ? [] : [[start, bottom + CARD_GAP / 2], [spine, bottom + CARD_GAP / 2]];
      return roundedPath([[start, bottom], ...across, [spine, middle], [p.x, middle]], 5);
    });
    return [...fromHome, ...toPages];
  });
  return { width, height, home: map.home ? { x: (width - HOME.w) / 2, y: 0, ...HOME } : null, branches, lines };
}

const MARGIN = 20;
/** The zoom at which the whole map fits the canvas with a small margin. */
const fitZoom = (map: Size, canvas: Size): number => Math.min((canvas.width - 2 * MARGIN) / map.width, (canvas.height - 2 * MARGIN) / map.height);

/** The layout that shows the cards largest on a canvas of this shape: long branches wrap when that helps. */
export function layoutSitemap(map: Sitemap<unknown>, canvas: Size): SitemapLayout {
  const longest = Math.max(1, ...map.branches.map((b) => b.pages.length));
  return Array.from({ length: longest }, (_, i) => layoutWith(map, longest - i)).reduce((best, l) => (fitZoom(l, canvas) > fitZoom(best, canvas) ? l : best));
}

// ---------------------------------------------------------------------------------------------
// The view: where the map sits on the canvas and how large
// ---------------------------------------------------------------------------------------------

export type View = { x: number; y: number; zoom: number };
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2;
/** Below this zoom the card titles are too small to read. */
export const READABLE_ZOOM = 0.6;

/**
 * The whole map centred on the canvas. The first view passes `READABLE_ZOOM` as `min`: a map too
 * large to read in one look (a phone) opens on Home, the rest is a drag away.
 */
export function fitView(map: Size, canvas: Size, min = MIN_ZOOM): View {
  const zoom = Math.min(1.15, Math.max(min, fitZoom(map, canvas)));
  return { zoom, x: (canvas.width - map.width * zoom) / 2, y: Math.max(MARGIN, (canvas.height - map.height * zoom) / 2) };
}

/** Zooms by `factor`; what is under the point (`px`, `py`) of the canvas stays there. */
export function zoomAt(view: View, factor: number, px: number, py: number): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor));
  const ratio = zoom / view.zoom;
  return { zoom, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}
