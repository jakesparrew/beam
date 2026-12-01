// @vitest-environment jsdom
/**
 * The whole builder in a DOM, with the server actions mocked: it covers the page until Escape or
 * the arrow closes it, and opens again with the draft as it was; one panel shows the tiles or the
 * selected block's settings; a press on a tile adds a block after the selected one; undo and redo (buttons and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z) cover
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
import type { BlockEditorProps } from "./BlockEditor";
import type { ContentItem } from "./shared";

const actions = vi.hoisted(() => ({
  saveTemplateDraft: vi.fn(),
  listEmailContent: vi.fn(),
  resolveEmailContent: vi.fn(),
  previewTemplate: vi.fn(),
  publishTemplateVersion: vi.fn(),
  sendTestEmail: vi.fn(),
  uploadImage: vi.fn(),
  renameTemplate: vi.fn(),
  updateCampaign: vi.fn(),
  previewUpcomingList: vi.fn(),
  listEmailSections: vi.fn(),
  saveEmailSection: vi.fn(),
  renameEmailSection: vi.fn(),
  deleteEmailSection: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("../../actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));

const { AUTOSAVE_MS, BlockEditor } = await import("./BlockEditor");
type Extra = Partial<BlockEditorProps>;

const EVENT: ContentItem = { kind: "event", group: "events", id: "11111111-1111-4111-8111-111111111111", title: "Klankconcert", startsAt: "2099-05-01T18:00:00.000Z", priceCents: null, imageUrl: null };
const PRODUCT: ContentItem = { kind: "product", group: "packages", id: "22222222-2222-4222-8222-222222222222", title: "Vijfbeurtenkaart", startsAt: null, priceCents: 22000, imageUrl: null };
const WEBINAR: ContentItem = { kind: "webinar", group: "webinars", id: "33333333-3333-4333-8333-333333333333", title: "Beter slapen", startsAt: null, priceCents: null, imageUrl: null };
const PROMOTION: ContentItem = { kind: "promotion", group: "promotions", id: "55555555-5555-4555-8555-555555555555", title: "LENTE10", startsAt: null, priceCents: null, imageUrl: null, note: "Lentekorting", endsAt: "2099-01-01T00:00:00.000Z" };
const ROWS = [EVENT, PRODUCT, WEBINAR, PROMOTION];

type ListInput = { locale: string; q?: string; kind?: string };
type Section = { id: string; name: string; sourceLocale: string; content: Record<string, Block>; updatedAt: string };
/** The server's saved sections, for the actions' mocks. */
let store: Section[] = [];
beforeEach(() => {
  store = [];
  actions.listEmailSections.mockImplementation(() => Promise.resolve({ ok: true, data: [...store] }));
  actions.saveEmailSection.mockImplementation((input: Omit<Section, "id" | "updatedAt">) => {
    const section = { ...input, id: `5ec7${String(store.length).padStart(4, "0")}-0000-4000-8000-000000000000`, updatedAt: "2027-01-01T10:00:00.000Z" };
    store.push(section);
    return Promise.resolve({ ok: true, data: section });
  });
  actions.renameEmailSection.mockImplementation((input: { sectionId: string; name: string }) => Promise.resolve({ ok: true, data: { name: input.name } }));
  actions.deleteEmailSection.mockImplementation((input: { sectionId: string }) => Promise.resolve({ ok: true, data: input }));
  actions.saveTemplateDraft.mockImplementation(() => Promise.resolve({ ok: true, data: { updatedAt: new Date("2027-01-01T10:00:00Z"), completeness: [] } }));
  actions.listEmailContent.mockImplementation((input: ListInput) =>
    Promise.resolve({ ok: true, data: ROWS.filter((r) => (!input.kind || r.kind === input.kind) && (!input.q || r.title.toLowerCase().includes(input.q.toLowerCase()))) }),
  );
  actions.resolveEmailContent.mockImplementation((input: { productIds: string[]; sessionIds: string[]; webinarIds: string[]; promotionIds?: string[] }) =>
    Promise.resolve({ ok: true, data: ROWS.filter((r) => [...input.productIds, ...input.sessionIds, ...input.webinarIds, ...(input.promotionIds ?? [])].includes(r.id)) }),
  );
  actions.previewUpcomingList.mockImplementation((input: { kind: string; count: number }) =>
    Promise.resolve({ ok: true, data: input.kind === "events" ? [{ id: "r1", title: "Klankconcert", startsAt: "2099-05-01T18:00:00.000Z" }, { id: "r2", title: "Ademwerk", startsAt: "2099-05-08T18:00:00.000Z" }].slice(0, input.count) : [] }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function open(blocks: Block[] = [], extra: Extra = {}) {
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
      {...extra}
    />,
  );
  const canvas = within(screen.getByTestId("email-canvas"));
  const types = () => Array.from(view.container.querySelectorAll("[data-testid='email-canvas'] [data-block-id]")).map((el) => el.getAttribute("data-testid")!.replace("canvas-block-", ""));
  /** The tiles of the panel: with a block selected, the panel shows its settings until "Back to blocks". */
  const tiles = () => {
    const back = screen.queryByTestId("panel-back");
    if (back) fireEvent.click(back);
  };
  const add = (type: string) => {
    tiles();
    fireEvent.click(within(screen.getByTestId("block-palette")).getByText(`type_${type}`));
  };
  const lastSaved = () => (actions.saveTemplateDraft.mock.calls.at(-1)![0] as { subject: Record<string, string>; document: BlockDocument }).document.locales["nl-BE"]!.map((b) => b.type);
  return { view, canvas, types, add, tiles, lastSaved };
}

const key = (target: Element | Window, init: KeyboardEventInit) => fireEvent.keyDown(target, init);

describe("building in place", () => {
  it("a press in the palette adds the block after the selected one and opens it in the side panel", () => {
    const t = open();
    expect(t.canvas.getByTestId("canvas-drop-end").textContent).toContain("canvas_empty");
    t.add("heading");
    t.add("text");
    expect(t.types()).toEqual(["heading", "text"]);
    // The settings open under the block type's name (the first heading; "Look" follows).
    expect(within(screen.getByTestId("block-inspector")).getAllByRole("heading")[0]!.textContent).toBe("type_text");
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
    t.tiles();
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
    expect(library.getAllByRole("heading").map((h) => h.textContent)).toEqual(["group_events1", "group_packages1", "group_webinars1", "group_promotions1"]);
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

    // The new block is selected, so the panel shows its settings; back at the tiles the library is still the open tab.
    expect(screen.queryByTestId("content-library")).toBeNull();
    t.tiles();
    const again = within(await screen.findByTestId("content-library"));
    await again.findByText("Klankconcert");
    fireEvent.change(again.getByTestId("content-search"), { target: { value: "slapen" } });
    await waitFor(() => expect(actions.listEmailContent).toHaveBeenCalledWith({ locale: "nl-BE", q: "slapen" }));
    await waitFor(() => expect(again.queryByText("Klankconcert")).toBeNull());
    expect(again.getByText("Beter slapen")).toBeTruthy();
  });

  it("draws the card of a block that already points at something, and the side panel can clear the choice", async () => {
    const t = open([{ id: "aaaaaaaaaa", type: "product", productId: PRODUCT.id, showPrice: true, ctaLabel: "Koop nu" }]);
    expect(t.canvas.getByTestId("content-card-empty").textContent).toContain("content_loading");
    const card = await t.canvas.findByTestId("content-card");
    expect(actions.resolveEmailContent).toHaveBeenCalledWith({ locale: "nl-BE", productIds: [PRODUCT.id], sessionIds: [], webinarIds: [], promotionIds: [] });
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

describe("the live blocks", () => {
  it("an upcoming list shows the rows the email would show today, follows its rule and says when nothing matches", async () => {
    const t = open([{ id: "aaaaaaaaaa", type: "upcoming", kind: "events", count: 2, ctaLabel: "Schrijf je in" }]);
    const list = await t.canvas.findByTestId("upcoming-list");
    expect(actions.previewUpcomingList).toHaveBeenCalledWith({ locale: "nl-BE", kind: "events", count: 2 });
    expect(list.textContent).toContain("Klankconcert");
    expect(list.textContent).toContain("Ademwerk");
    expect(list.querySelectorAll("[data-upcoming-id]")).toHaveLength(2);

    fireEvent.click(t.canvas.getByTestId("canvas-block-upcoming"));
    // The count and the period are buttons now (owner: "a bit more intuitive").
    fireEvent.click(within(screen.getByTestId("upcoming-count")).getByRole("radio", { name: "1" }));
    await waitFor(() => expect(t.canvas.getByTestId("upcoming-list").querySelectorAll("[data-upcoming-id]")).toHaveLength(1));
    fireEvent.click(within(screen.getByTestId("upcoming-within")).getAllByRole("radio")[2]!);
    await waitFor(() => expect(actions.previewUpcomingList).toHaveBeenLastCalledWith({ locale: "nl-BE", kind: "events", count: 1, withinDays: 14 }));
  });

  it("an upcoming list with nothing to show says the email leaves it out", async () => {
    const t = open([{ id: "aaaaaaaaaa", type: "upcoming", kind: "webinars", count: 3, ctaLabel: "Schrijf je in" }]);
    expect((await t.canvas.findByText("upcoming_empty")).closest("[data-testid='upcoming-empty']")).toBeTruthy();
  });

  it("a promotion code block shows the code and its last day, and its line of text is typed in place", async () => {
    const t = open([{ id: "aaaaaaaaaa", type: "promotion", promotionId: PROMOTION.id, text: "Tien procent korting." }]);
    const card = await t.canvas.findByTestId("content-card");
    expect(actions.resolveEmailContent).toHaveBeenCalledWith({ locale: "nl-BE", productIds: [], sessionIds: [], webinarIds: [], promotionIds: [PROMOTION.id] });
    expect(card.textContent).toContain("LENTE10");
    expect(card.textContent).toContain("Tien procent korting.");
    expect(card.textContent).toContain("promotion_until");
  });

  it("the palette's BEAM group offers both, and a new promotion asks for a code first", () => {
    const t = open();
    t.add("upcoming");
    t.add("promotion");
    expect(t.types()).toEqual(["upcoming", "promotion"]);
    expect(t.canvas.getByTestId("content-card-empty").textContent).toContain("card_choose");
  });
});

describe("saved sections", () => {
  const HEADING: Block = { id: "aaaaaaaaaa", type: "heading", level: 2, text: "Hallo", align: "center" };

  it("saves the selected block under a name, with its copy in the other languages, and lists it in the Sections tab", async () => {
    const document: BlockDocument = { schemaVersion: 1, locales: { "nl-BE": [HEADING], en: [{ ...HEADING, text: "Hello" }] } };
    const t = open([], { initial: { subject: { "nl-BE": "Nieuws" }, preheader: {}, document, draftUpdatedAt: "2027-01-01T09:00:00.000Z", completeness: [], hasDraft: true, hasCurrent: false } });
    fireEvent.click(t.canvas.getByTestId("canvas-block-heading"));
    fireEvent.click(within(screen.getByTestId("block-toolbar")).getByLabelText("save_section"));
    const name = screen.getByTestId("section-name") as HTMLInputElement;
    expect(name.value).toBe("type_heading");
    fireEvent.change(name, { target: { value: "Titel in het midden" } });
    fireEvent.click(screen.getByTestId("section-save"));
    await waitFor(() => expect(actions.saveEmailSection).toHaveBeenCalledWith({ name: "Titel in het midden", sourceLocale: "nl-BE", content: { "nl-BE": HEADING, en: { ...HEADING, text: "Hello" } } }));
    await waitFor(() => expect(screen.queryByTestId("section-name")).toBeNull());
    expect(screen.getByText("section_saved")).toBeTruthy();
    // Back at the tiles, the Sections tab is open and lists it.
    t.tiles();
    const library = within(await screen.findByTestId("section-library"));
    expect((await library.findAllByTestId("section-row")).map((r) => r.textContent)).toEqual(["Titel in het middentype_heading"]);
  });

  it("places a copy with new ids on a press, from the open language or else the one it was saved from", async () => {
    store = [{ id: "5ec70001-0000-4000-8000-000000000000", name: "Titel", sourceLocale: "en", content: { en: { ...HEADING, text: "Hello" } }, updatedAt: "2027-01-01T10:00:00.000Z" }];
    const t = open();
    fireEvent.mouseDown(screen.getByTestId("palette-tab-sections"));
    const row = await within(screen.getByTestId("section-library")).findByTestId("section-row");
    // The Dutch email has no copy of its own: the row says where the text comes from.
    expect(row.textContent).toContain("section_from");
    fireEvent.click(row);
    fireEvent.click(screen.getByTestId("panel-back"));
    fireEvent.click(await within(screen.getByTestId("section-library")).findByTestId("section-row"));
    expect(t.types()).toEqual(["heading", "heading"]);
    const ids = Array.from(t.view.container.querySelectorAll("[data-testid='canvas-block-heading']")).map((el) => el.getAttribute("data-block-id"));
    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toContain(HEADING.id);
    expect(t.canvas.getAllByTestId("canvas-block-heading")[0]!.textContent).toContain("Hello");
  });

  it("renames in place and deletes after a confirmation", async () => {
    store = [{ id: "5ec70001-0000-4000-8000-000000000000", name: "Titel", sourceLocale: "nl-BE", content: { "nl-BE": HEADING }, updatedAt: "2027-01-01T10:00:00.000Z" }];
    open();
    fireEvent.mouseDown(screen.getByTestId("palette-tab-sections"));
    const library = within(screen.getByTestId("section-library"));
    fireEvent.keyDown(await library.findByTestId("section-more"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("section-rename"));
    const input = await library.findByTestId("section-rename-input");
    fireEvent.change(input, { target: { value: "Grote titel" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    await waitFor(() => expect(actions.renameEmailSection).toHaveBeenCalledWith({ sectionId: store[0]!.id, name: "Grote titel" }));
    expect((await library.findByTestId("section-row")).textContent).toContain("Grote titel");

    fireEvent.keyDown(library.getByTestId("section-more"), { key: "Enter" });
    fireEvent.click(await screen.findByTestId("section-delete"));
    fireEvent.click(await screen.findByTestId("section-delete-confirm"));
    await waitFor(() => expect(actions.deleteEmailSection).toHaveBeenCalledWith({ sectionId: store[0]!.id }));
    expect(await library.findByTestId("sections-empty")).toBeTruthy();
  });
});

describe("starters in the empty email", () => {
  it("offer the three layouts; one fills every language in one undo step", async () => {
    const t = open();
    const gallery = within(t.canvas.getByTestId("starter-gallery"));
    expect(gallery.getAllByRole("button").map((b) => b.getAttribute("data-starter"))).toEqual(["monthly", "event", "offer"]);
    fireEvent.click(gallery.getByText("starter_monthly"));
    expect(t.types()).toEqual(["heading", "text", "upcoming", "product", "button"]);
    expect(t.canvas.queryByTestId("starter-gallery")).toBeNull();
    // Every language got its own copy, with the same block ids.
    fireEvent.click(screen.getByTestId("save-draft"));
    await waitFor(() => expect(actions.saveTemplateDraft).toHaveBeenCalled());
    const saved = (actions.saveTemplateDraft.mock.calls.at(-1)![0] as { document: BlockDocument }).document;
    expect(Object.keys(saved.locales).sort()).toEqual(["en", "fr-BE", "nl-BE"]);
    expect(saved.locales.en!.map((b) => b.id)).toEqual(saved.locales["nl-BE"]!.map((b) => b.id));
    expect(saved.locales["fr-BE"]![0]).toMatchObject({ type: "heading", text: "Ce mois-ci chez BEAM" });
    key(window, { key: "z", ctrlKey: true });
    expect(t.types()).toEqual([]);
    expect(t.canvas.getByTestId("starter-gallery")).toBeTruthy();
  });

  it("are not offered when another language already has blocks: that language's blocks are", () => {
    const document: BlockDocument = { schemaVersion: 1, locales: { en: [{ id: "aaaaaaaaaa", type: "heading", level: 1, text: "Hello" }] } };
    const t = open([], { initial: { subject: {}, preheader: {}, document, draftUpdatedAt: "2027-01-01T09:00:00.000Z", completeness: [], hasDraft: true, hasCurrent: false } });
    expect(t.canvas.queryByTestId("starter-gallery")).toBeNull();
    expect(t.canvas.getByTestId("copy-from-en")).toBeTruthy();
  });
});

describe("the full-screen builder", () => {
  it("covers the page, closes with Escape or the arrow and opens again with the draft as it was", async () => {
    const t = open();
    expect(screen.getByTestId("block-editor").className).toContain("fixed inset-0");
    t.add("heading");
    // Escape first leaves the selection, then the builder; what was not saved yet is saved on the way out.
    key(window, { key: "Escape" });
    expect(screen.getByTestId("block-palette")).toBeTruthy();
    expect(screen.getByTestId("block-editor")).toBeTruthy();
    key(window, { key: "Escape" });
    expect(screen.queryByTestId("block-editor")).toBeNull();
    expect(screen.getByTestId("block-editor-closed")).toBeTruthy();
    await waitFor(() => expect(actions.saveTemplateDraft).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("open-builder"));
    expect(t.types()).toEqual(["heading"]);
    fireEvent.click(screen.getByTestId("builder-close"));
    expect(screen.getByTestId("block-editor-closed")).toBeTruthy();
  });

  it("shows one panel: the tiles, or the settings of the selected block with a way back", () => {
    const t = open([{ id: "aaaaaaaaaa", type: "heading", level: 2, text: "Hallo" }]);
    const panel = within(screen.getByTestId("builder-panel"));
    // Three groups of tiles, each tile a block type.
    expect(panel.getAllByRole("heading").map((h) => h.textContent)).toEqual(["tiles_basics", "tiles_layout", "tiles_beam"]);
    const tileTypes = Array.from(screen.getByTestId("block-palette").querySelectorAll("[data-block-type]")).map((el) => el.getAttribute("data-block-type"));
    expect(tileTypes.slice(0, 8)).toEqual(["heading", "text", "image", "button", "divider", "spacer", "columns", "dynamic"]);
    expect(tileTypes).toEqual(expect.arrayContaining(["event", "product", "webinar"]));
    fireEvent.click(t.canvas.getByTestId("canvas-block-heading"));
    expect(panel.queryByTestId("block-palette")).toBeNull();
    expect(panel.getByTestId("block-inspector")).toBeTruthy();
    // Back to the tiles: the block stays selected, so a pressed tile lands right after it.
    fireEvent.click(panel.getByTestId("panel-back"));
    expect(panel.getByTestId("block-palette")).toBeTruthy();
    expect(t.canvas.getByTestId("canvas-block-heading").getAttribute("aria-current")).toBe("true");
    // A press beside the email clears the selection.
    fireEvent.click(screen.getByTestId("builder-workspace"));
    expect(panel.getByTestId("block-palette")).toBeTruthy();
    expect(t.canvas.getByTestId("canvas-block-heading").getAttribute("aria-current")).toBeNull();
  });

  it("types the subject and the preview text in the inbox line, and marks a language that is not complete", () => {
    open([], {
      frame: { sender: "BEAM", footerHtml: { "nl-BE": "<p>Voettekst BEAM</p>" } },
      initial: { subject: { "nl-BE": "Nieuws" }, preheader: {}, document: { schemaVersion: 1, locales: {} }, draftUpdatedAt: "2027-01-01T09:00:00.000Z", completeness: [{ locale: "fr-BE", missing: ["subject"] }], hasDraft: true, hasCurrent: false },
    });
    const inbox = within(screen.getByTestId("inbox-preview"));
    expect(inbox.getByText("BEAM")).toBeTruthy();
    expect(inbox.getByLabelText<HTMLInputElement>("subject").value).toBe("Nieuws");
    fireEvent.change(inbox.getByLabelText("preheader"), { target: { value: "Dit staat erin" } });
    expect(inbox.getByLabelText<HTMLInputElement>("preheader").value).toBe("Dit staat erin");
    expect(screen.getByTestId("email-frame-footer").textContent).toContain("Voettekst BEAM");
    const tab = (locale: string) => screen.getByTestId("builder-topbar").querySelector<HTMLElement>(`[data-locale="${locale}"]`)!;
    expect(["nl-BE", "fr-BE", "en"].map((l) => tab(l).querySelectorAll('[data-testid="locale-incomplete"]').length)).toEqual([0, 1, 0]);
    // Another language: its own canvas, and a note in place of a footer the settings cannot give.
    fireEvent.click(tab("fr-BE"));
    expect(screen.getByTestId("email-frame-footer").textContent).toContain("frame_footer");
  });

  it("renames in the top bar and, in a campaign, saves before the next step", async () => {
    actions.renameTemplate.mockResolvedValue({ ok: true, data: { name: "Lente" } });
    const t = open([], { header: { name: "Nieuwsbrief", status: "Concept", rename: { templateId: "99999999-9999-4999-8999-999999999999" } }, next: { href: "/admin/campaigns/x?step=audience", label: "Volgende" } });
    const name = screen.getByTestId<HTMLInputElement>("builder-name");
    expect(name.value).toBe("Nieuwsbrief");
    expect(screen.getByTestId("builder-topbar").textContent).toContain("Concept");
    fireEvent.change(name, { target: { value: " Lente " } });
    fireEvent.blur(name);
    await waitFor(() => expect(actions.renameTemplate).toHaveBeenCalledWith({ templateId: "99999999-9999-4999-8999-999999999999", name: "Lente" }));
    await waitFor(() => expect(name.value).toBe("Lente"));
    // A campaign has no Publish here: the primary action is the next step, after a save.
    expect(screen.queryByTestId("publish")).toBeNull();
    t.add("divider");
    fireEvent.click(screen.getByTestId("builder-next"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin/campaigns/x?step=audience"));
    expect(actions.saveTemplateDraft).toHaveBeenCalledTimes(1);
  });
});

describe("styling", () => {
  const sheet = () => screen.getByTestId("email-sheet");
  const paper = () => within(sheet()).getByRole("group", { name: "canvas" });
  const savedDoc = () => (actions.saveTemplateDraft.mock.calls.at(-1)![0] as { document: BlockDocument }).document;
  const field = (name: string) => within(screen.getByTestId("builder-panel").querySelector<HTMLElement>(`[data-color-field="${name}"]`)!);

  it("styles the whole email from the Style tab: the canvas follows at once, only what differs from BEAM's look is stored, undo takes it back", async () => {
    const t = open([{ id: "aaaaaaaaaa", type: "button", label: "Boek nu", href: "https://beam.be", style: "primary" }]);
    fireEvent.mouseDown(screen.getByTestId("palette-tab-style"));
    await screen.findByTestId("theme-panel");
    // BEAM's own look to start with: sand page, white content, a gold button with 15 px corners.
    expect(sheet().style.background).toBe("rgb(244, 234, 211)");
    expect(paper().style.background).toBe("rgb(255, 255, 255)");
    const pill = () => t.canvas.getByTestId("canvas-block-button").querySelector<HTMLElement>("span.inline-block")!;
    expect(pill().style.borderRadius).toBe("15px");
    expect(screen.queryByTestId("contrast-warning")).toBeNull();

    // A brand swatch, a typed hex value, a button shape.
    fireEvent.click(field("pageBackground").getByLabelText("swatch_navy #212842"));
    expect(sheet().style.background).toBe("rgb(33, 40, 66)");
    fireEvent.change(field("button").getByLabelText("color_hex"), { target: { value: "212842" } });
    expect(pill().style.background).toBe("rgb(33, 40, 66)");
    fireEvent.click(screen.getByTestId("theme-panel").querySelector('[data-button-shape="pill"]')!);
    expect(pill().style.borderRadius).toBe("999px");
    // Half a colour is not a colour yet: nothing changes until it is one.
    fireEvent.change(field("text").getByLabelText("color_hex"), { target: { value: "#12" } });
    expect(paper().style.color).toBe("rgb(17, 17, 17)");

    // Black on navy, and the grey footer on a navy page: named plainly.
    const warned = Array.from(screen.getByTestId("contrast-warning").querySelectorAll("[data-contrast-pair]")).map((el) => el.getAttribute("data-contrast-pair"));
    expect(warned).toEqual(["button", "footer"]);
    fireEvent.click(field("buttonText").getByLabelText("swatch_cream #fffaef"));
    expect(Array.from(screen.getByTestId("contrast-warning").querySelectorAll("[data-contrast-pair]")).map((el) => el.getAttribute("data-contrast-pair"))).toEqual(["footer"]);

    fireEvent.click(screen.getByTestId("save-draft"));
    await waitFor(() => expect(actions.saveTemplateDraft).toHaveBeenCalledTimes(1));
    expect(savedDoc().theme).toEqual({ pageBackground: "#212842", button: "#212842", buttonText: "#fffaef", buttonShape: "pill" });

    // Undo covers the theme; back at BEAM's look the document carries no theme at all.
    key(window, { key: "z", ctrlKey: true });
    expect(pill().style.color).toBe("rgb(0, 0, 0)");
    fireEvent.click(screen.getByTestId("theme-reset"));
    expect(sheet().style.background).toBe("rgb(244, 234, 211)");
    expect(pill().style.borderRadius).toBe("15px");
    fireEvent.click(screen.getByTestId("save-draft"));
    await waitFor(() => expect(actions.saveTemplateDraft).toHaveBeenCalledTimes(2));
    expect("theme" in savedDoc()).toBe(false);
  });

  it("gives a block its own alignment, spacing and background, and says when its text is hard to read on it", () => {
    const t = open([{ id: "aaaaaaaaaa", type: "heading", level: 2, text: "Hallo" }]);
    const block = () => t.canvas.getByTestId("canvas-block-heading");
    const look = () => block().querySelector<HTMLElement>("[data-look]")!;
    fireEvent.click(block());
    const settings = within(screen.getByTestId("block-look"));
    expect(look().style.cssText).toBe("");

    fireEvent.click(settings.getByLabelText("align_center"));
    expect(look().style.textAlign).toBe("center");
    fireEvent.click(screen.getByTestId("block-look").querySelector('[data-space="spaceAbove"] [data-space-value="l"]')!);
    fireEvent.click(screen.getByTestId("block-look").querySelector('[data-space="spaceBelow"] [data-space-value="none"]')!);
    expect([look().style.paddingTop, look().style.paddingBottom]).toEqual(["32px", "0px"]);
    fireEvent.click(settings.getByLabelText("swatch_cream #fffaef"));
    expect(look().style.background).toBe("rgb(255, 250, 239)");
    expect(screen.queryByTestId("block-contrast-warning")).toBeNull();
    // Black headings on navy do not read.
    fireEvent.click(settings.getByLabelText("swatch_navy #212842"));
    expect(screen.getByTestId("block-contrast-warning").textContent).toContain("contrast_block");

    // Every option can go back to the block type's own: the block is then as it was.
    fireEvent.click(settings.getByLabelText("align_center"));
    fireEvent.click(screen.getByTestId("block-look").querySelector('[data-space="spaceAbove"] [data-space-value="auto"]')!);
    fireEvent.click(screen.getByTestId("block-look").querySelector('[data-space="spaceBelow"] [data-space-value="auto"]')!);
    fireEvent.click(screen.getByTestId("color-none-background"));
    expect(look().style.cssText).toBe("");
  });
});
