// @vitest-environment jsdom
/**
 * The canvas of the visual sitemap: a drag moves the map and never opens a page, a click (with a
 * hand that shakes a little) does; cards are links in menu order, and the attention line of the
 * same page only shows when there is something to do.
 */
import { cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentIssue } from "../../queries/admin";
import { ContentIssues, groupIssues } from "./content-issues";
import { SiteMap, type SitemapCard } from "./site-map";
import type { Sitemap } from "./sitemap-tree";

const card = (pageId: string, over: Partial<SitemapCard> = {}): SitemapCard => ({ pageId, title: `Pagina ${pageId}`, address: `/nl/${pageId}`, isLive: true, image: null, mark: null, ...over });
const MAP: Sitemap<SitemapCard> = {
  home: card("home", { address: "/nl", image: { url: "/api/public/files/1", width: 1920, height: 800 } }),
  branches: [
    { key: "a", label: "Over BEAM", pages: [card("about"), card("team", { isLive: false, mark: { label: "Nog niet online", detail: "Nog niet online · Na te kijken" } })] },
    { key: "b", label: null, pages: [card("contact")] },
  ],
};
const LABELS = { title: "Sitemap", zoomIn: "Inzoomen", zoomOut: "Uitzoomen", fit: "Alles tonen", openLive: "Open op de website" };

beforeEach(() => {
  // jsdom has no layout: a canvas of 1000 x 600, measured once like a browser does.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly run: () => void) {}
      observe() {
        this.run();
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Where the map is; it must have been fitted, or "did not move" would compare nothing. */
const transform = () => {
  const value = screen.getByTestId("site-map-layer").style.transform;
  expect(value).toContain("scale(");
  return value;
};
const link = (name: string) => screen.getByRole("link", { name });
/** Presses on `el`, moves by (`dx`, `dy`) and releases. */
function press(el: Element, dx: number, dy: number) {
  const pointer = { pointerId: 1, isPrimary: true, button: 0, buttons: 1 };
  fireEvent.pointerDown(el, { ...pointer, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(el, { ...pointer, clientX: 100 + dx, clientY: 100 + dy });
  fireEvent.pointerUp(el, { ...pointer, buttons: 0, clientX: 100 + dx, clientY: 100 + dy });
}
/** Clicks the link; true when the canvas swallowed the click before the link saw it. */
function clickIsSwallowed(el: Element, detail = 1): boolean {
  const seen = vi.fn((e: Event) => e.preventDefault());
  el.addEventListener("click", seen);
  fireEvent(el, createEvent.click(el, { detail }));
  el.removeEventListener("click", seen);
  return seen.mock.calls.length === 0;
}

describe("SiteMap", () => {
  it("moves the map on a drag and does not open the card under it", () => {
    render(<SiteMap map={MAP} labels={LABELS} />);
    const before = transform();
    press(link("Pagina about"), 60, 25);
    expect(transform()).not.toBe(before);
    expect(clickIsSwallowed(link("Pagina about"))).toBe(true);
    // Enter on a card right after a drag still opens it, and so does the next real click.
    expect(clickIsSwallowed(link("Pagina about"), 0)).toBe(false);
    press(link("Pagina about"), 0, 0);
    expect(clickIsSwallowed(link("Pagina about"))).toBe(false);
  });

  it("opens the card on a click, also when the pointer moves a little", () => {
    render(<SiteMap map={MAP} labels={LABELS} />);
    const before = transform();
    press(link("Pagina contact"), 3, 2);
    expect(transform()).toBe(before);
    expect(clickIsSwallowed(link("Pagina contact"))).toBe(false);
  });

  it("stops dragging when the mouse was released outside the canvas", () => {
    render(<SiteMap map={MAP} labels={LABELS} />);
    const el = link("Pagina contact");
    fireEvent.pointerDown(el, { pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: 100, clientY: 100 });
    const before = transform();
    fireEvent.pointerMove(el, { pointerId: 1, isPrimary: true, buttons: 0, clientX: 400, clientY: 300 });
    expect(transform()).toBe(before);
  });

  it("zooms with the wheel, two fingers and the buttons, and goes back to the whole map", () => {
    render(<SiteMap map={MAP} labels={LABELS} />);
    const zoom = () => Number(/scale\((.+)\)/.exec(transform())![1]);
    const fitted = transform();
    const start = zoom();
    const wheel = createEvent.wheel(link("Pagina contact"), { deltaY: -200 });
    fireEvent(link("Pagina contact"), wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(zoom()).toBeGreaterThan(start);
    fireEvent.click(screen.getByRole("button", { name: "Alles tonen" }));
    expect(transform()).toBe(fitted);
    fireEvent.click(screen.getByRole("button", { name: "Uitzoomen" }));
    expect(zoom()).toBeLessThan(start);
    fireEvent.click(screen.getByRole("button", { name: "Inzoomen" }));
    expect(zoom()).toBeCloseTo(start);

    const el = link("Pagina contact");
    fireEvent.pointerDown(el, { pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(el, { pointerId: 2, isPrimary: false, button: 0, buttons: 1, clientX: 200, clientY: 100 });
    fireEvent.pointerMove(el, { pointerId: 2, buttons: 1, clientX: 250, clientY: 100 });
    expect(zoom()).toBeCloseTo(start * 1.5);
  });

  it("slides a card into view when it gets the keyboard focus, and not when it is pressed", () => {
    render(<SiteMap map={MAP} labels={LABELS} />);
    const el = link("Pagina contact");
    const box = el.closest<HTMLElement>("[data-page-id]")!;
    vi.spyOn(box, "offsetLeft", "get").mockReturnValue(5000);
    vi.spyOn(box, "offsetWidth", "get").mockReturnValue(164);
    const before = transform();
    fireEvent.pointerDown(el, { pointerId: 1, isPrimary: true, button: 0, buttons: 1 });
    fireEvent.focusIn(el);
    expect(transform()).toBe(before);
    fireEvent.pointerUp(el, { pointerId: 1 });
    fireEvent.focusIn(el);
    const [, x, zoom] = /translate\((.+?)px.+scale\((.+)\)/.exec(transform())!.map(Number);
    expect(x! + (5000 + 164) * zoom!).toBeCloseTo(1000 - 16);
  });

  it("lists the cards as links in menu order: the editor, and the live page in a new tab", () => {
    render(<SiteMap map={MAP} labels={LABELS} />);
    const region = screen.getByRole("region", { name: "Sitemap" });
    const hrefs = within(region).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/admin/site/pages/home", "/nl", "/admin/site/pages/about", "/nl/about", "/admin/site/pages/team", "/admin/site/pages/contact", "/nl/contact"]);
    const live = link("Open op de website: Pagina about");
    expect(live.getAttribute("target")).toBe("_blank");
    expect(screen.getByText("Nog niet online")).toBeTruthy();
    expect(link("Pagina team").getAttribute("title")).toContain("Na te kijken");
  });
});

describe("ContentIssues", () => {
  const tr = (key: string, params?: Record<string, string | number>) => `${key.split(".").at(-1)}${params?.count !== undefined ? ` ${params.count}` : ""}`;
  const L = { "issue.nav_target_hidden": "Verborgen menu-item.", "issue.opening_hours_missing": "Geen openingsuren.", "audit.code.other": "Suggestie", "audit.code.locale_missing": "Taal ontbreekt" };
  const hidden = (locale: ContentIssue["locale"]): ContentIssue => ({ code: "nav_target_hidden", goLive: false, pageId: "p1", title: "Nachten", locale, details: ["header", "x"] });

  it("renders nothing when there is nothing to do, also after an audit without findings", () => {
    const { container } = render(<ContentIssues issues={[]} requests={[]} report={{ weekOn: "2026-11-30", createdAt: "", findings: [] }} L={L} tr={tr} />);
    expect(container.innerHTML).toBe("");
  });

  it("is one line that counts problems and tips, with each problem once", () => {
    const issues = [hidden("fr-BE"), hidden("en"), { code: "opening_hours_missing", goLive: false } as const];
    expect(groupIssues(issues).map((i) => i.locales)).toEqual([["fr-BE", "en"], []]);
    const findings = [
      { pageId: "p2", title: "Prijzen", locale: "en" as const, severity: "info" as const, code: "other", message: "Say more." },
      { pageId: "p2", title: "Prijzen", locale: "fr-BE" as const, severity: "warn" as const, code: "locale_missing", message: "" },
    ];
    const { container } = render(<ContentIssues issues={issues} requests={[]} report={{ weekOn: "2026-11-30", createdAt: "", findings }} L={L} tr={tr} />);
    expect(container.querySelector("summary")!.textContent).toBe("todo 3 · tips 1");
    expect(container.querySelector("details")!.open).toBe(false);
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Nachten Verborgen menu-item. (fr-BE, en)",
      "Geen openingsuren.",
      "Prijzen Taal ontbreekt (fr-BE)",
      "Prijzen Suggestie (en): Say more.",
    ]);
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/admin/site/pages/p1", "/admin/settings/business_hours", "/admin/site/pages/p2", "/admin/site/pages/p2"]);
  });
});
