// @vitest-environment jsdom
/**
 * The canvas in a DOM: a block type from the palette, a row of the BEAM content library or a
 * block of the canvas can be dropped at any place of any list that may hold it, with an insertion
 * line where it will land; a list that may not hold it hands the drop to the list around it; the
 * toolbar, the keyboard and typing in place change the document through `onChange`.
 */
import { cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "@beam/core/email";
import { BlockCanvas, type BlockCanvasProps, type CanvasChange } from "./BlockCanvas";
import { findBlock, locate, ROOT } from "./doc-ops";
import { BEAM_DRAG, type ContentItem, type DragPayload } from "./shared";

const A = "aaaaaaaaaa";
const B = "bbbbbbbbbb";
const C = "cccccccccc";
const COLS = "dddddddddd";
const E = "eeeeeeeeee";
const F = "ffffffffff";
const blocks: Block[] = [
  { id: A, type: "heading", level: 1, text: "Hello" },
  { id: B, type: "divider" },
  { id: C, type: "button", label: "Book now", href: "https://beam.be", style: "primary" },
  {
    id: COLS,
    type: "columns",
    stackOnMobile: true,
    columns: [
      { width: 50, blocks: [{ id: E, type: "divider" }] },
      { width: 50, blocks: [{ id: F, type: "spacer", height: 24 }] },
    ],
  },
];

afterEach(cleanup);

function setup(props: Partial<BlockCanvasProps> = {}) {
  const dragRef: { current: DragPayload | null } = { current: null };
  const onChange = vi.fn<(blocks: readonly Block[], change?: CanvasChange) => void>();
  const onSelect = vi.fn<(id: string | null) => void>();
  const view = render(<BlockCanvas blocks={blocks} selectedId={null} onSelect={onSelect} onChange={onChange} dragRef={dragRef} cards={{}} locale="en" mergeFields={[]} warnedIds={new Set()} labels={{}} width={600} {...props} />);
  // Every block is 100 px high, stacked from the top of its list.
  view.container.querySelectorAll<HTMLElement>("[data-list]").forEach((list) => {
    list.querySelectorAll<HTMLElement>(":scope > [data-block-id]").forEach((el, i) => {
      el.getBoundingClientRect = () => ({ top: i * 100, height: 100, bottom: i * 100 + 100, left: 0, right: 600, width: 600, x: 0, y: i * 100, toJSON: () => ({}) });
    });
  });
  const list = (key: string) => view.container.querySelector<HTMLElement>(`[data-list="${key}"]`)!;
  const block = (id: string) => view.container.querySelector<HTMLElement>(`[data-block-id="${id}"]`)!;
  const drag = (type: "dragOver" | "drop", target: HTMLElement, clientY = 0, types: string[] = [BEAM_DRAG]) => {
    const event = createEvent[type](target, { dataTransfer: { types, dropEffect: "none", effectAllowed: "all" } });
    Object.defineProperty(event, "clientY", { value: clientY });
    fireEvent(target, event);
    return event;
  };
  const line = () => view.container.querySelector('[data-testid="insertion-line"]');
  const last = () => onChange.mock.calls.at(-1)!;
  return { dragRef, onChange, onSelect, list, block, drag, line, last, view };
}

const rootIds = (list: readonly Block[]) => list.map((b) => b.id);

describe("drag anywhere", () => {
  it("a block type from the palette lands where the line shows", () => {
    const t = setup();
    t.dragRef.current = { from: "palette", type: "text" };
    expect(t.line()).toBeNull();
    const over = t.drag("dragOver", t.list(ROOT), 120);
    expect(over.defaultPrevented).toBe(true);
    // Below the middle of the first block, above the middle of the second: between them.
    expect(t.line()).not.toBeNull();
    expect(t.line()!.parentElement!.nextElementSibling).toBe(t.block(B));
    t.drag("drop", t.list(ROOT), 120);
    const [next, change] = t.last();
    expect(rootIds(next).filter((id) => id !== change!.select)).toEqual([A, B, C, COLS]);
    expect(next[1]).toMatchObject({ type: "text", markdown: "", id: change!.select });
    expect(change).toMatchObject({ focus: true });
    expect(t.dragRef.current).toBeNull();
    expect(t.line()).toBeNull();
  });

  it("a row of the BEAM content library lands in a column as a block that points at the item", () => {
    const t = setup();
    const item: ContentItem = { kind: "event", group: "events", id: "11111111-1111-4111-8111-111111111111", title: "Sound concert", startsAt: "2099-05-01T18:00:00.000Z", priceCents: null, imageUrl: null };
    t.dragRef.current = { from: "content", item };
    t.drag("dragOver", t.list(`${COLS}:c0`), 500);
    t.drag("drop", t.list(`${COLS}:c0`), 500);
    const [next, change] = t.last();
    expect(locate(next, change!.select!)).toEqual({ list: `${COLS}:c0`, index: 1 });
    expect(findBlock(next, change!.select!)).toMatchObject({ type: "event", sessionId: item.id });
    expect(rootIds(next)).toEqual([A, B, C, COLS]);
  });

  it("a block of the canvas moves across nesting levels and stays selected", () => {
    const t = setup();
    t.dragRef.current = { from: "canvas", id: A, type: "heading" };
    t.drag("dragOver", t.list(`${COLS}:c1`), 10);
    t.drag("drop", t.list(`${COLS}:c1`), 10);
    const [next, change] = t.last();
    expect(rootIds(next)).toEqual([B, C, COLS]);
    expect(locate(next, A)).toEqual({ list: `${COLS}:c1`, index: 0 });
    expect(change).toEqual({ select: A });
    // And out again, to the end of the email.
    const back = setup();
    back.dragRef.current = { from: "canvas", id: E, type: "divider" };
    back.drag("dragOver", back.list(ROOT), 999);
    back.drag("drop", back.list(ROOT), 999);
    expect(rootIds(back.last()[0])).toEqual([A, B, C, COLS, E]);
  });

  it("a list that may not hold the block hands the drop to the list around it", () => {
    const t = setup();
    t.dragRef.current = { from: "palette", type: "columns" };
    // Over a column: columns cannot hold columns, so the top list takes it, after the last block.
    t.drag("dragOver", t.list(`${COLS}:c0`), 999);
    expect(t.line()!.closest("[data-list]")).toBe(t.list(ROOT));
    t.drag("drop", t.list(`${COLS}:c0`), 999);
    const [next, change] = t.last();
    expect(locate(next, change!.select!)).toEqual({ list: ROOT, index: 4 });
  });

  it("shows no line and changes nothing when the block would not move, or the drag is not the editor's", () => {
    const t = setup();
    t.dragRef.current = { from: "canvas", id: A, type: "heading" };
    t.drag("dragOver", t.list(ROOT), 10);
    expect(t.line()).toBeNull();
    t.drag("dragOver", t.list(ROOT), 120);
    expect(t.line()).toBeNull();
    t.drag("drop", t.list(ROOT), 120);
    expect(t.onChange).not.toHaveBeenCalled();
    // A file from the desktop, or a drag with no payload.
    const file = t.drag("dragOver", t.list(ROOT), 250, ["Files"]);
    expect(file.defaultPrevented).toBe(false);
    t.dragRef.current = null;
    expect(t.drag("dragOver", t.list(ROOT), 250).defaultPrevented).toBe(false);
    expect(t.line()).toBeNull();
    // Locked (a conflict): nothing can be dropped.
    const locked = setup({ disabled: true });
    locked.dragRef.current = { from: "palette", type: "text" };
    expect(locked.drag("dragOver", locked.list(ROOT), 250).defaultPrevented).toBe(false);
  });

  it("a block starts its drag from the handle with itself as the payload", () => {
    const t = setup({ selectedId: C });
    const handle = within(t.block(C)).getByTestId("drag-handle");
    const setData = vi.fn();
    const setDragImage = vi.fn();
    fireEvent.dragStart(handle, { dataTransfer: { setData, setDragImage, effectAllowed: "none" } });
    expect(t.dragRef.current).toEqual({ from: "canvas", id: C, type: "button" });
    expect(setData).toHaveBeenCalledWith(BEAM_DRAG, C);
    expect(setDragImage).toHaveBeenCalledWith(t.block(C), 24, 16);
  });
});

describe("without dragging", () => {
  it("the toolbar moves, duplicates and deletes the selected block", () => {
    const t = setup({ selectedId: B });
    const bar = within(within(t.block(B)).getByTestId("block-toolbar"));
    fireEvent.click(bar.getByLabelText("move_down"));
    expect(rootIds(t.last()[0])).toEqual([A, C, B, COLS]);
    fireEvent.click(bar.getByLabelText("move_up"));
    expect(rootIds(t.last()[0])).toEqual([B, A, C, COLS]);
    fireEvent.click(bar.getByLabelText("duplicate"));
    const [copied, change] = t.last();
    expect(rootIds(copied)).toEqual([A, B, change!.select, C, COLS]);
    expect(findBlock(copied, change!.select!)).toMatchObject({ type: "divider" });
    fireEvent.click(bar.getByLabelText("remove"));
    expect(rootIds(t.last()[0])).toEqual([A, C, COLS]);
    expect(t.last()[1]).toEqual({ select: null });
    // A toolbar press is not a press on the canvas behind it.
    expect(t.onSelect).not.toHaveBeenCalledWith(null);
  });

  it("a press selects a block, a press beside the email clears the selection, hovering shows the outline and the handle", () => {
    const t = setup();
    fireEvent.click(t.block(E));
    expect(t.onSelect.mock.calls).toEqual([[E]]);
    fireEvent.click(screen.getByTestId("email-canvas"));
    expect(t.onSelect).toHaveBeenLastCalledWith(null);
    // The header and the footer of the email are beside the blocks too.
    fireEvent.click(screen.getByTestId("email-sheet"));
    expect(t.onSelect).toHaveBeenCalledTimes(3);
    const handle = () => within(t.block(E)).getByTestId("drag-handle");
    expect(handle().className).toContain("opacity-0");
    fireEvent.mouseOver(t.block(E));
    expect(t.block(E).className).toContain("outline-1");
    expect(handle().className).toContain("opacity-100");
    // The toolbar belongs to the selected block only.
    expect(screen.queryByTestId("block-toolbar")).toBeNull();
  });

  it("draws the frame of every BEAM email around the blocks, and an invitation in an empty email", () => {
    const t = setup({ blocks: [], footerHtml: "<p>BEAM Vitality Center, Gent</p>", emptySlot: <button type="button">copy</button> });
    const sheet = within(screen.getByTestId("email-sheet"));
    expect(sheet.getByRole("img", { name: "frame_header" }).querySelector("img")!.getAttribute("src")).toBe("/brand/email/logo-header.png");
    const footer = screen.getByTestId("email-frame-footer");
    expect(footer.textContent).toContain("BEAM Vitality Center, Gent");
    expect(footer.hasAttribute("inert")).toBe(true);
    const empty = within(screen.getByTestId("canvas-drop-end"));
    expect(empty.getByText("canvas_empty_title")).toBeTruthy();
    expect(empty.getByText("copy")).toBeTruthy();
    expect(t.view.container.querySelectorAll("[data-block-id]")).toHaveLength(0);
  });

  it("offers the selected block's extra action when the editor gives one", () => {
    const onSaveSection = vi.fn();
    const t = setup({ selectedId: COLS, onSaveSection });
    fireEvent.click(within(t.block(COLS)).getAllByLabelText("save_section")[0]!);
    expect(onSaveSection).toHaveBeenCalledWith(expect.objectContaining({ id: COLS, type: "columns" }));
  });

  it("Alt+Arrow moves the focused block, also out of its column; Delete removes it", () => {
    const t = setup({ selectedId: B });
    fireEvent.keyDown(t.block(B), { key: "ArrowDown", altKey: true });
    expect(rootIds(t.last()[0])).toEqual([A, C, B, COLS]);
    fireEvent.keyDown(t.block(E), { key: "ArrowUp", altKey: true });
    expect(rootIds(t.last()[0])).toEqual([A, B, C, E, COLS]);
    expect(t.onChange).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(t.block(B), { key: "Delete" });
    expect(rootIds(t.last()[0])).toEqual([A, C, COLS]);
  });

  it("typing in a heading or a button changes its text, and the keys of the text stay in the text", () => {
    const t = setup();
    const heading = within(t.block(A)).getByRole("textbox");
    heading.textContent = "Hello world";
    fireEvent.input(heading);
    expect(findBlock(t.last()[0], A)).toMatchObject({ text: "Hello world" });
    expect(t.last()[1]).toEqual({ tag: `${A}:text` });
    const label = within(t.block(C)).getByRole("textbox");
    label.textContent = "Reserve";
    fireEvent.input(label);
    expect(findBlock(t.last()[0], C)).toMatchObject({ label: "Reserve" });
    t.onChange.mockClear();
    // Backspace, Delete and Alt+Arrow in a text edit the text, not the block.
    for (const key of ["Backspace", "Delete"]) fireEvent.keyDown(heading, { key });
    fireEvent.keyDown(heading, { key: "ArrowUp", altKey: true });
    expect(t.onChange).not.toHaveBeenCalled();
    // Enter does not break a one-line text.
    expect(fireEvent.keyDown(heading, { key: "Enter" })).toBe(false);
  });
});
