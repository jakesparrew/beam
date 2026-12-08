// @vitest-environment jsdom
/** The one search bar (owner, December 2026): names from the first letter, the list's own search through the same bar, and the loading bar on a click. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
let pathname = "/admin/orders";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => pathname, useSearchParams: () => new URLSearchParams() }));
const { TopSearch } = await import("./top-search");
const { ListSearch } = await import("./list-search");
const { NavProgress } = await import("./nav-progress");

const labels = { label: "Search", placeholder: "Search a client", open: "Open", close: "Close", persons: "Clients", companies: "Companies", pages: "Pages", inList: "Search {q} here", allClients: "All with {q}", none: "None for {q}", searching: "Searching" };
const tom = { id: "p1", href: "/admin/persons/p1", title: "Tom Peeters", sub: "tom@example.com" };
const pages = [{ href: "/admin/tomorrow", label: "Tomorrow" }];

beforeEach(() => {
  vi.useFakeTimers();
  push.mockClear();
  pathname = "/admin/orders";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const settle = (ms = 200) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const type = (value: string) => fireEvent.change(screen.getByRole("combobox"), { target: { value } });

describe("TopSearch", () => {
  it("shows names from the first letter, with matching pages, and opens one with the arrow keys", async () => {
    const search = vi.fn(async () => ({ ok: true as const, data: { persons: [tom], companies: [] } }));
    render(<TopSearch search={search} pages={pages} labels={labels} />);
    type("t");
    await settle();
    expect(search).toHaveBeenCalledWith({ q: "t" });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("Tom Peeters"), "All with t", expect.stringContaining("Tomorrow")]);
    const box = screen.getByRole("combobox");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(push).toHaveBeenLastCalledWith("/admin/persons/p1");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("ignores the answer of an older, slower search", async () => {
    const search = vi.fn(async ({ q }: { q: string }) => {
      await new Promise((r) => setTimeout(r, q === "to" ? 1000 : 10));
      return { ok: true as const, data: { persons: [{ ...tom, id: q, title: q === "to" ? "Old" : "New" }], companies: [] } };
    });
    render(<TopSearch search={search} pages={[]} labels={labels} />);
    type("to");
    await settle(150);
    type("tom");
    await settle(2000);
    expect(screen.getAllByRole("option")[0]!.textContent).toContain("New");
  });

  it("searches the list of the page with Enter, keeping its filters, and shows the text as a removable chip", async () => {
    const search = vi.fn(async () => ({ ok: true as const, data: { persons: [], companies: [] } }));
    render(
      <>
        <TopSearch search={search} pages={[]} labels={labels} />
        <form action="/admin/orders" data-auto-filter="">
          <input type="hidden" name="status" value="paid" />
          <ListSearch placeholder="Search orders" defaultValue="old" removeLabel="Remove" />
        </form>
      </>,
    );
    expect(screen.getByRole("combobox").getAttribute("placeholder")).toBe("Search orders");
    type("B-12");
    await settle();
    expect(screen.getAllByRole("option")[0]!.textContent).toContain("Search B-12 here");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(push).toHaveBeenLastCalledWith("/admin/orders?status=paid&q=B-12", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    expect(push).toHaveBeenLastCalledWith("/admin/orders?status=paid&q=", { scroll: false });
  });

  it("takes / and Ctrl+K from anywhere, but not / while typing", async () => {
    render(
      <>
        <TopSearch search={vi.fn()} pages={[]} labels={labels} />
        <textarea aria-label="note" />
      </>,
    );
    const note = screen.getByLabelText("note");
    note.focus();
    fireEvent.keyDown(note, { key: "/" });
    await settle(50);
    expect(document.activeElement).toBe(note);
    fireEvent.keyDown(note, { key: "k", ctrlKey: true });
    await settle(50);
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });
});

describe("NavProgress", () => {
  it("starts on a click that opens a page, not on one that opens a pop-up, and opens menu links without a reload", () => {
    const { container, rerender } = render(
      <>
        <NavProgress />
        <a href="/admin/inbox?mail=new">mail</a>
        <a href="/admin/bookings/new">book</a>
        <a href="/admin/persons" data-nav-key="crm.persons">
          clients
        </a>
      </>,
    );
    const bar = () => container.querySelector("[data-slot=nav-progress]")!.hasAttribute("data-loading");
    container.addEventListener("click", (e) => ((e.target as Element).textContent === "clients" ? undefined : e.preventDefault()));
    fireEvent.click(screen.getByText("mail"));
    fireEvent.click(screen.getByText("book"));
    expect(bar()).toBe(false);
    fireEvent.click(screen.getByText("clients"));
    expect(bar()).toBe(true);
    expect(push).toHaveBeenCalledWith("/admin/persons");
    pathname = "/admin/persons";
    rerender(<NavProgress />);
    expect(bar()).toBe(false);
  });
});
