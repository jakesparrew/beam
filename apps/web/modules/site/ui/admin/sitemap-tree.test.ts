/** The visual sitemap without React: menus and pages to a tree, the tree to places, and the view. */
import { describe, expect, it } from "vitest";
import type { NavItem, PageKind, PageStatus } from "@beam/core/site";
import { buildSitemap, fitView, layoutSitemap, READABLE_ZOOM, zoomAt, type Box, type Sitemap } from "./sitemap-tree";

type P = { pageId: string; kind: PageKind; status: PageStatus };
const page = (pageId: string, kind: PageKind = "standard", status: PageStatus = "published"): P => ({ pageId, kind, status });
const label = (text: string) => ({ "nl-BE": text, "fr-BE": `${text} fr`, en: `${text} en` });
const item = (text: string, pageId: string, children?: NavItem[]): NavItem => ({ id: `item-${text}`, label: label(text), target: { kind: "page", pageId }, ...(children ? { children } : {}) });
const NAMES = { footer: "Onderaan", legal: "Juridisch", other: "Niet in het menu" };
const build = (pages: P[], menus: Partial<Record<"header" | "footer" | "legal", NavItem[]>>) => buildSitemap(pages, { header: [], footer: [], legal: [], ...menus }, NAMES, "nl-BE");
const shape = (map: Sitemap<P>) => map.branches.map((b) => [b.label, b.pages.map((p) => p.pageId)]);

/** The seeded website: a group's first sub-item is the group's own page, the footer repeats menu pages. */
const PAGES = [
  ...["about", "founders", "technology", "sessions", "nights", "pricing", "faq", "hidden"].map((id) => page(id)),
  page("blog", "blog_index"),
  page("contact", "contact"),
  page("events", "events_index"),
  page("home", "home"),
  page("cookies", "legal"),
  page("privacy", "legal"),
  page("draft", "standard", "draft"),
];
const MENUS = {
  header: [
    item("Over BEAM", "about", [item("Ons verhaal", "about"), item("Technologie", "technology"), item("Oprichters", "founders")]),
    item("Sessies", "sessions", [item("Nacht", "nights"), item("Prijzen", "pricing")]),
    item("Events", "events"),
    item("Contact", "contact"),
  ],
  footer: [item("Prijzen", "pricing"), item("Vragen", "faq"), item("Blog", "blog")],
  legal: [item("Privacy", "privacy")],
};

describe("buildSitemap", () => {
  it("puts Home on top and the pages under their menu group, in menu order", () => {
    const map = build(PAGES, MENUS);
    expect(map.home?.pageId).toBe("home");
    expect(shape(map)).toEqual([
      ["Over BEAM", ["about", "technology", "founders"]],
      ["Sessies", ["sessions", "nights", "pricing"]],
      [null, ["events"]],
      [null, ["contact"]],
      ["Onderaan", ["faq", "blog"]],
      ["Juridisch", ["privacy", "cookies"]],
      ["Niet in het menu", ["hidden", "draft"]],
    ]);
  });

  it("shows every page exactly once and leaves archived pages out", () => {
    const map = build([...PAGES, page("old", "standard", "archived")], { ...MENUS, footer: [...MENUS.footer, item("Oud", "old"), item("Home", "home")] });
    const shown = [map.home!, ...map.branches.flatMap((b) => b.pages)].map((p) => p.pageId);
    expect(shown.sort()).toEqual(PAGES.map((p) => p.pageId).sort());
  });

  it("hangs posts and event pages that no menu links under their overview page", () => {
    const pages = [page("blog", "blog_index"), page("concert", "event"), page("gala", "event"), page("events", "events_index"), page("post", "post")];
    expect(shape(build(pages, { header: [item("Agenda", "events"), item("Gala", "gala")] }))).toEqual([
      ["Agenda", ["events", "concert"]],
      [null, ["gala"]],
      ["Niet in het menu", ["blog", "post"]],
    ]);
  });

  it("keeps a menu item that links elsewhere, with the pages below it, and drops one to a page that is gone", () => {
    const book: NavItem = { id: "book", label: label("Boeken"), target: { kind: "portal", route: "book" } };
    const group: NavItem = { id: "more", label: label("Meer"), target: { kind: "url", href: "https://example.com" }, children: [item("Vragen", "faq")] };
    expect(shape(build([page("faq")], { header: [book, group, item("Weg", "gone")] }))).toEqual([
      ["Boeken", []],
      ["Meer", ["faq"]],
    ]);
  });

  it("names the groups in the admin's language and works without menus or pages", () => {
    expect(buildSitemap(PAGES, { ...MENUS }, NAMES, "fr-BE").branches[0]!.label).toBe("Over BEAM fr");
    const book: NavItem = { id: "book", label: { "nl-BE": "Boeken" }, target: { kind: "portal", route: "book" } };
    expect(buildSitemap([], { header: [book], footer: [], legal: [] }, NAMES, "en").branches[0]!.label).toBe("Boeken");
    expect(shape(build([page("a")], {}))).toEqual([["Niet in het menu", ["a"]]]);
    expect(build([], {})).toEqual({ home: null, branches: [] });
  });
});

describe("layoutSitemap", () => {
  const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const boxes = (map: Sitemap<P>, canvas: { width: number; height: number }) => {
    const l = layoutSitemap(map, canvas);
    return { l, all: [l.home!, ...l.branches.flatMap((b) => [...(b.label ? [b.label] : []), ...b.pages])] };
  };

  it.each([
    { width: 1100, height: 560 },
    { width: 2400, height: 400 },
    { width: 340, height: 600 },
  ])("gives every card its own place inside the map, with a line to it ($width x $height)", (canvas) => {
    const { l, all } = boxes(build(PAGES, MENUS), canvas);
    expect(all).toHaveLength(PAGES.length + 5);
    all.forEach((a, i) => {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= l.width && a.y + a.h <= l.height).toBe(true);
      expect(all.slice(i + 1).some((b) => overlap(a, b))).toBe(false);
    });
    // One line per branch from Home, one per page inside a named branch.
    expect(l.lines).toHaveLength(7 + 13 - 1);
    expect(l.lines.join()).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("wraps a long branch when that makes the cards larger", () => {
    const many = build([page("home", "home"), ...Array.from({ length: 24 }, (_, i) => page(`p${i}`))], {});
    const columns = (canvas: { width: number; height: number }) => new Set(layoutSitemap(many, canvas).branches[0]!.pages.map((b) => b.x)).size;
    expect(columns({ width: 1100, height: 560 })).toBeGreaterThan(3);
    expect(columns({ width: 340, height: 2400 })).toBeLessThan(3);
  });
});

describe("the view", () => {
  it("fits the whole map, centred; the first view of a map that is too large opens readable on Home", () => {
    const canvas = { width: 1100, height: 560 };
    const map = layoutSitemap(build(PAGES, MENUS), canvas);
    const v = fitView(map, canvas, READABLE_ZOOM);
    expect(v.zoom).toBeGreaterThan(READABLE_ZOOM);
    expect(v.x).toBeGreaterThan(0);
    expect(v.x * 2 + map.width * v.zoom).toBeCloseTo(canvas.width);
    expect(v.y + map.height * v.zoom).toBeLessThanOrEqual(canvas.height);

    const phone = { width: 340, height: 560 };
    const first = fitView(map, phone, READABLE_ZOOM);
    expect(first.zoom).toBe(READABLE_ZOOM);
    expect((map.home!.x + map.home!.w / 2) * first.zoom + first.x).toBeCloseTo(phone.width / 2);
    expect(map.width * fitView(map, phone).zoom).toBeLessThanOrEqual(phone.width);
  });

  it("zooms around the pointer and stops at the limits", () => {
    const v = { x: 40, y: 20, zoom: 0.8 };
    const z = zoomAt(v, 1.5, 300, 200);
    expect((300 - z.x) / z.zoom).toBeCloseTo((300 - v.x) / v.zoom);
    expect((200 - z.y) / z.zoom).toBeCloseTo((200 - v.y) / v.zoom);
    expect(zoomAt(v, 100, 0, 0).zoom).toBe(2);
    expect(zoomAt(v, 0.001, 0, 0).zoom).toBe(0.2);
  });
});
