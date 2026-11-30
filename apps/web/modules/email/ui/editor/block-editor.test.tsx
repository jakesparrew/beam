// @vitest-environment jsdom
/**
 * The whole block editor in a DOM, with the server actions mocked: a press in the palette adds a
 * block after the selected one; undo and redo (buttons and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z) cover
 * blocks and subject and leave other fields' own undo alone; autosave saves 10 seconds after the
 * draft stops matching the saved state, does not start over on every change and follows an undo;
 * the BEAM content tab lists what the server offers and a pressed row becomes a block with its
 * card; blocks that already point at something get their card; the picker of the side panel can
 * clear the choice.
 */
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block, BlockDocument } from "@beam/core/email";
import type { ContentItem } from "./shared";

const actions = vi.hoisted(() => ({
  saveTemplateDraft: vi.fn(),
  listEmailContent: vi.fn(),
  resolveEmailContent: vi.fn(),
  previewTemplate: vi.fn(),
  publishTemplateVersion: vi.fn(),
  sendTestEmail: vi.fn(),
  uploadImage: vi.fn(),
}));
vi.mock("../../actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));

const { AUTOSAVE_MS, BlockEditor } = await import("./BlockEditor");

const EVENT: ContentItem = { kind: "event", group: "events", id: "11111111-1111-4111-8111-111111111111", title: "Klankconcert", startsAt: "2099-05-01T18:00:00.000Z", priceCents: null, imageUrl: null };
const PRODUCT: ContentItem = { kind: "product", group: "packages", id: "22222222-2222-4222-8222-222222222222", title: "Vijfbeurtenkaart", startsAt: null, priceCents: 22000, imageUrl: null };
const WEBINAR: ContentItem = { kind: "webinar", group: "webinars", id: "33333333-3333-4333-8333-333333333333", title: "Beter slapen", startsAt: null, priceCents: null, imageUrl: null };
const ROWS = [EVENT, PRODUCT, WEBINAR];

type ListInput = { locale: string; q?: string; kind?: string };
beforeEach(() => {
  actions.saveTemplateDraft.mockImplementation(() => Promise.resolve({ ok: true, data: { updatedAt: new Date("2027-01-01T10:00:00Z"), completeness: [] } }));
  actions.listEmailContent.mockImplementation((input: ListInput) =>
    Promise.resolve({ ok: true, data: ROWS.filter((r) => (!input.kind || r.kind === input.kind) && (!input.q || r.title.toLowerCase().includes(input.q.toLowerCase()))) }),
  );
  actions.resolveEmailContent.mockImplementation((input: { productIds: string[]; sessionIds: string[]; webinarIds: string[] }) =>
    Promise.resolve({ ok: true, data: ROWS.filter((r) => [...input.productIds, ...input.sessionIds, ...input.webinarIds].includes(r.id)) }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function open(blocks: Block[] = []) {
  const document: BlockDocument = { schemaVersion: 1, locales: blocks.length ? { "nl-BE": blocks } : {} };
  const view = render(
    <BlockEditor
      templateId="99999999-9999-4999-8999-999999999999"
      canPublish
      canReadPersons={false}
      initial={{ subject: { "nl-BE": "Nieuws" }, preheader: {}, document, draftUpdatedAt: "2027-01-01T09:00:00.000Z", completeness: [], hasDraft: true, hasCurrent: false }}
      mergeFields={[]}
      localeNames={{ "nl-BE": "Nederlands", "fr-BE": "Français", en: "English" }}
      defaultTo="staff@beam.be"
      labels={{}}
    />,
  );
  const canvas = within(screen.getByTestId("email-canvas"));
  const types = () => Array.from(view.container.querySelectorAll("[data-testid='email-canvas'] [data-block-id]")).map((el) => el.getAttribute("data-testid")!.replace("canvas-block-", ""));
  const add = (type: string) => fireEvent.click(within(screen.getByTestId("block-palette")).getByText(`type_${type}`));
  const lastSaved = () => (actions.saveTemplateDraft.mock.calls.at(-1)![0] as { subject: Record<string, string>; document: BlockDocument }).document.locales["nl-BE"]!.map((b) => b.type);
  return { view, canvas, types, add, lastSaved };
}

const key = (target: Element | Window, init: KeyboardEventInit) => fireEvent.keyDown(target, init);

describe("building in place", () => {
  it("a press in the palette adds the block after the selected one and opens it in the side panel", () => {
    const t = open();
    expect(t.canvas.getByTestId("canvas-drop-end").textContent).toContain("canvas_empty");
    t.add("heading");
    t.add("text");
    expect(t.types()).toEqual(["heading", "text"]);
    expect(within(screen.getByTestId("block-inspector")).getByRole("heading").textContent).toBe("type_text");
    // With the heading selected, the next block lands right after it.
    fireEvent.click(t.canvas.getByTestId("canvas-block-heading"));
    t.add("button");
    expect(t.types()).toEqual(["heading", "button", "text"]);
    expect(t.canvas.getByTestId("canvas-block-button").getAttribute("aria-current")).toBe("true");
  });

  it("undoes and redoes blocks and subject with the buttons and the keyboard", () => {
    const t = open();
    expect(screen.getByTestId("undo")).toHaveProperty("disabled", true);
    t.add("heading");
    t.add("divider");
    const subject = t.view.container.querySelector<HTMLInputElement>("#field-subject")!;
    fireEvent.change(subject, { target: { value: "Nieuws van mei" } });
    expect(subject.value).toBe("Nieuws van mei");

    // Ctrl+Z in a field of the draft undoes the draft, not just the field.
    key(subject, { key: "z", ctrlKey: true });
    expect(subject.value).toBe("Nieuws");
    key(window, { key: "z", metaKey: true });
    expect(t.types()).toEqual(["heading"]);
    fireEvent.click(screen.getByTestId("undo"));
    expect(t.types()).toEqual([]);
    expect(screen.getByTestId("undo")).toHaveProperty("disabled", true);

    key(window, { key: "Z", ctrlKey: true, shiftKey: true });
    fireEvent.click(screen.getByTestId("redo"));
    expect(t.types()).toEqual(["heading", "divider"]);
    key(window, { key: "y", ctrlKey: true });
    expect(subject.value).toBe("Nieuws van mei");
    expect(screen.getByTestId("redo")).toHaveProperty("disabled", true);

    // A delete comes back with undo; a new change drops the redo steps.
    fireEvent.click(t.canvas.getByTestId("canvas-block-divider"));
    fireEvent.click(t.canvas.getByLabelText("remove"));
    expect(t.types()).toEqual(["heading"]);
    key(window, { key: "z", ctrlKey: true });
    expect(t.types()).toEqual(["heading", "divider"]);
  });

  it("leaves the undo of fields that are not part of the draft alone", async () => {
    const t = open();
    t.add("heading");
    fireEvent.mouseDown(screen.getByTestId("palette-tab-content"));
    const search = await screen.findByTestId("content-search");
    expect(key(search, { key: "z", ctrlKey: true })).toBe(true);
    expect(t.types()).toEqual(["heading"]);
    // Outside the editor too.
    const outside = document.body.appendChild(document.createElement("input"));
    expect(key(outside, { key: "z", ctrlKey: true })).toBe(true);
    expect(t.types()).toEqual(["heading"]);
    outside.remove();
  });
});

describe("autosave and the undo history", () => {
  it("saves 10 seconds after the first unsaved change, without starting over, and follows an undo", async () => {
    vi.useFakeTimers();
    const t = open();
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    t.add("heading");
    await wait(AUTOSAVE_MS - 100);
    // Another change just before the save: it is in that save, and the clock did not restart.
    t.add("divider");
    expect(actions.saveTemplateDraft).not.toHaveBeenCalled();
    await wait(100);
    expect(actions.saveTemplateDraft).toHaveBeenCalledTimes(1);
    expect(t.lastSaved()).toEqual(["heading", "divider"]);
    expect(screen.getByTestId("save-draft")).toHaveProperty("disabled", true);

    // Undo makes the draft differ from what was saved: it is saved again, as it now is.
    fireEvent.click(screen.getByTestId("undo"));
    expect(screen.getByTestId("save-draft")).toHaveProperty("disabled", false);
    await wait(AUTOSAVE_MS);
    expect(actions.saveTemplateDraft).toHaveBeenCalledTimes(2);
    expect(t.lastSaved()).toEqual(["heading"]);

    // A change undone before the save leaves nothing to save.
    t.add("spacer");
    fireEvent.click(screen.getByTestId("undo"));
    expect(screen.getByTestId("save-draft")).toHaveProperty("disabled", true);
    await wait(AUTOSAVE_MS * 2);
    expect(actions.saveTemplateDraft).toHaveBeenCalledTimes(2);
  });
});

describe("BEAM content", () => {
  it("lists what the platform has, searches on the server, and a pressed row becomes a block with its card", async () => {
    const t = open();
    fireEvent.mouseDown(screen.getByTestId("palette-tab-content"));
    const library = within(await screen.findByTestId("content-library"));
    await library.findByText("Klankconcert");
    expect(actions.listEmailContent).toHaveBeenCalledWith({ locale: "nl-BE" });
    expect(library.getAllByRole("heading").map((h) => h.textContent)).toEqual(["group_events1", "group_packages1", "group_webinars1"]);
    // The fact that matters: the price of a product, "on demand" for a webinar without a date.
    expect(library.getByText("Vijfbeurtenkaart").parentElement!.textContent).toContain("220");
    expect(library.getByText("Beter slapen").parentElement!.textContent).toContain("on_demand");

    fireEvent.click(library.getByText("Klankconcert"));
    expect(t.types()).toEqual(["event"]);
    const card = t.canvas.getByTestId("content-card");
    expect(card.textContent).toContain("Klankconcert");
    expect(card.getAttribute("data-content-id")).toBe(EVENT.id);
    // The row itself is the card: nothing is asked again.
    expect(actions.resolveEmailContent).not.toHaveBeenCalled();

    fireEvent.change(library.getByTestId("content-search"), { target: { value: "slapen" } });
    await waitFor(() => expect(actions.listEmailContent).toHaveBeenCalledWith({ locale: "nl-BE", q: "slapen" }));
    await waitFor(() => expect(library.queryByText("Klankconcert")).toBeNull());
    expect(library.getByText("Beter slapen")).toBeTruthy();
  });

  it("draws the card of a block that already points at something, and the side panel can clear the choice", async () => {
    const t = open([{ id: "aaaaaaaaaa", type: "product", productId: PRODUCT.id, showPrice: true, ctaLabel: "Koop nu" }]);
    expect(t.canvas.getByTestId("content-card-empty").textContent).toContain("content_loading");
    const card = await t.canvas.findByTestId("content-card");
    expect(actions.resolveEmailContent).toHaveBeenCalledWith({ locale: "nl-BE", productIds: [PRODUCT.id], sessionIds: [], webinarIds: [] });
    expect(card.textContent).toContain("Vijfbeurtenkaart");
    expect(card.textContent).toContain("220");

    fireEvent.click(t.canvas.getByTestId("canvas-block-product"));
    const picker = within(await screen.findByTestId("content-picker-product"));
    await waitFor(() => expect(actions.listEmailContent).toHaveBeenCalledWith({ locale: "nl-BE", kind: "product" }));
    expect(picker.getAllByText("Vijfbeurtenkaart").length).toBeGreaterThan(0);
    fireEvent.click(picker.getByTestId("content-picker-clear"));
    expect(t.canvas.getByTestId("content-card-empty").textContent).toContain("card_choose");
    // And undo brings the choice back.
    key(window, { key: "z", ctrlKey: true });
    expect(t.canvas.getByTestId("content-card").textContent).toContain("Vijfbeurtenkaart");
  });
});
