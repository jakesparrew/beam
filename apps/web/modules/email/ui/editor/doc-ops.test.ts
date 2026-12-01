/**
 * The pure document operations of the block editor: insert at any place, move across lists and
 * nesting levels under the nesting rules (rule 17), move up and down, duplicate, delete, and the
 * undo history with folded typing. Every result still validates as a block document.
 */
import { describe, expect, it } from "vitest";
import { validateDocument, type Block } from "@beam/core/email";
import {
  allowedIn,
  canMove,
  COALESCE_MS,
  duplicateBlock,
  editorReducer,
  editorState,
  findBlock,
  HISTORY_LIMIT,
  historyOf,
  insertBlock,
  listKind,
  locate,
  moveBlock,
  moveBlockTo,
  newBlock,
  newContentBlock,
  placeAfter,
  pushHistory,
  redoHistory,
  removeBlock,
  replaceBlock,
  ROOT,
  sectionBlockFor,
  sectionContentOf,
  undoHistory,
  type EditorAction,
  type EditorState,
} from "./doc-ops";

const A = "aaaaaaaaaa";
const B = "bbbbbbbbbb";
const COLS = "cccccccccc";
const D = "dddddddddd";
const E = "eeeeeeeeee";
const DYN = "ffffffffff";
const G = "gggggggggg";
const INNER = "hhhhhhhhhh";
const I = "iiiiiiiiii";

/** root: A, B, COLS[c0: D | c1: E], DYN[v0: G, INNER[c0: I | c1: -] | f: -] */
const doc: Block[] = [
  { id: A, type: "heading", level: 1, text: "Hello" },
  { id: B, type: "text", markdown: "Hi" },
  {
    id: COLS,
    type: "columns",
    stackOnMobile: true,
    columns: [
      { width: 50, blocks: [{ id: D, type: "divider" }] },
      { width: 50, blocks: [{ id: E, type: "spacer", height: 24 }] },
    ],
  },
  {
    id: DYN,
    type: "dynamic",
    variants: [
      {
        when: { status: "member" },
        blocks: [
          { id: G, type: "text", markdown: "Members" },
          { id: INNER, type: "columns", stackOnMobile: true, columns: [{ width: 50, blocks: [{ id: I, type: "divider" }] }, { width: 50, blocks: [] }] },
        ],
      },
    ],
    fallback: [],
  },
];
const frozen = JSON.stringify(doc);

const ids = (blocks: readonly Block[], list: string = ROOT): string[] => {
  if (list === ROOT) return blocks.map((b) => b.id);
  const [parent, slot] = list.split(":") as [string, string];
  const block = findBlock(blocks, parent)!;
  if (block.type === "columns") return block.columns[Number(slot.slice(1))]!.blocks.map((b) => b.id);
  if (block.type === "dynamic") return (slot === "f" ? block.fallback : block.variants[Number(slot.slice(1))]!.blocks).map((b) => b.id);
  return [];
};
const valid = (blocks: readonly Block[]) => validateDocument({ schemaVersion: 1, locales: { en: blocks } });

describe("places and nesting rules", () => {
  it("names every list and knows what it may hold", () => {
    expect(locate(doc, A)).toEqual({ list: ROOT, index: 0 });
    expect(locate(doc, E)).toEqual({ list: `${COLS}:c1`, index: 0 });
    expect(locate(doc, INNER)).toEqual({ list: `${DYN}:v0`, index: 1 });
    expect(locate(doc, I)).toEqual({ list: `${INNER}:c0`, index: 0 });
    expect(locate(doc, "zzzzzzzzzz")).toBeNull();
    expect([ROOT, `${COLS}:c0`, `${DYN}:v0`, `${DYN}:f`].map(listKind)).toEqual(["root", "columns", "dynamic", "dynamic"]);
    expect(allowedIn("root", "dynamic") && allowedIn("dynamic", "columns") && allowedIn("columns", "text")).toBe(true);
    expect(allowedIn("columns", "columns") || allowedIn("columns", "dynamic") || allowedIn("dynamic", "dynamic")).toBe(false);
  });
});

describe("insert", () => {
  it("inserts at any index of any list and leaves the input untouched", () => {
    const block = newBlock("button");
    expect(ids(insertBlock(doc, { list: ROOT, index: 0 }, block))).toEqual([block.id, A, B, COLS, DYN]);
    expect(ids(insertBlock(doc, { list: ROOT, index: 99 }, block))).toEqual([A, B, COLS, DYN, block.id]);
    expect(ids(insertBlock(doc, { list: `${COLS}:c1`, index: 0 }, block), `${COLS}:c1`)).toEqual([block.id, E]);
    expect(ids(insertBlock(doc, { list: `${DYN}:f`, index: 0 }, block), `${DYN}:f`)).toEqual([block.id]);
    const deep = insertBlock(doc, { list: `${INNER}:c1`, index: 0 }, block);
    expect(ids(deep, `${INNER}:c1`)).toEqual([block.id]);
    expect(valid(deep)).toEqual({ ok: true });
    expect(JSON.stringify(doc)).toBe(frozen);
  });

  it("refuses what the nesting rules forbid and unknown lists", () => {
    expect(insertBlock(doc, { list: `${COLS}:c0`, index: 0 }, newBlock("columns"))).toBe(doc);
    expect(insertBlock(doc, { list: `${COLS}:c0`, index: 0 }, newBlock("dynamic"))).toBe(doc);
    expect(insertBlock(doc, { list: `${DYN}:v0`, index: 0 }, newBlock("dynamic"))).toBe(doc);
    expect(insertBlock(doc, { list: "zzzzzzzzzz:c0", index: 0 }, newBlock("text"))).toBe(doc);
    expect(ids(insertBlock(doc, { list: `${DYN}:v0`, index: 0 }, newBlock("columns")), `${DYN}:v0`)).toHaveLength(3);
  });

  it("makes content blocks that already point at the chosen item", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(newContentBlock("event", id)).toMatchObject({ type: "event", sessionId: id });
    expect(newContentBlock("product", id)).toMatchObject({ type: "product", productId: id, showPrice: true });
    expect(newContentBlock("webinar", id)).toMatchObject({ type: "webinar", webinarId: id });
    expect(valid([newContentBlock("event", id), newContentBlock("product", id), newContentBlock("webinar", id)])).toEqual({ ok: true });
  });
});

describe("move", () => {
  it("reorders within a list: the index is the gap in the list as shown", () => {
    expect(ids(moveBlockTo(doc, A, { list: ROOT, index: 2 }))).toEqual([B, A, COLS, DYN]);
    expect(ids(moveBlockTo(doc, A, { list: ROOT, index: 4 }))).toEqual([B, COLS, DYN, A]);
    expect(ids(moveBlockTo(doc, DYN, { list: ROOT, index: 0 }))).toEqual([DYN, A, B, COLS]);
    // Dropping a block on the gap before or after itself changes nothing.
    expect(moveBlockTo(doc, B, { list: ROOT, index: 1 })).toBe(doc);
    expect(moveBlockTo(doc, B, { list: ROOT, index: 2 })).toBe(doc);
  });

  it("moves across lists and nesting levels", () => {
    const intoColumn = moveBlockTo(doc, A, { list: `${COLS}:c0`, index: 1 });
    expect(ids(intoColumn)).toEqual([B, COLS, DYN]);
    expect(ids(intoColumn, `${COLS}:c0`)).toEqual([D, A]);

    const columnToColumn = moveBlockTo(doc, D, { list: `${COLS}:c1`, index: 0 });
    expect(ids(columnToColumn, `${COLS}:c0`)).toEqual([]);
    expect(ids(columnToColumn, `${COLS}:c1`)).toEqual([D, E]);

    const outToRoot = moveBlockTo(doc, I, { list: ROOT, index: 0 });
    expect(ids(outToRoot)).toEqual([I, A, B, COLS, DYN]);
    expect(ids(outToRoot, `${INNER}:c0`)).toEqual([]);

    const intoFallback = moveBlockTo(doc, COLS, { list: `${DYN}:f`, index: 0 });
    expect(ids(intoFallback)).toEqual([A, B, DYN]);
    expect(ids(intoFallback, `${DYN}:f`)).toEqual([COLS]);
    expect(ids(intoFallback, `${COLS}:c1`)).toEqual([E]);

    const deep = moveBlockTo(doc, B, { list: `${INNER}:c1`, index: 0 });
    expect(ids(deep, `${INNER}:c1`)).toEqual([B]);
    for (const result of [intoColumn, columnToColumn, outToRoot, intoFallback, deep]) expect(valid(result)).toEqual({ ok: true });
    expect(JSON.stringify(doc)).toBe(frozen);
  });

  it("refuses moves the nesting rules forbid, into itself, or of unknown blocks", () => {
    expect(moveBlockTo(doc, COLS, { list: `${INNER}:c1`, index: 0 })).toBe(doc);
    expect(moveBlockTo(doc, INNER, { list: `${COLS}:c0`, index: 0 })).toBe(doc);
    expect(moveBlockTo(doc, DYN, { list: `${COLS}:c0`, index: 0 })).toBe(doc);
    expect(moveBlockTo(doc, DYN, { list: `${DYN}:f`, index: 0 })).toBe(doc);
    expect(moveBlockTo(doc, COLS, { list: `${COLS}:c0`, index: 0 })).toBe(doc);
    expect(moveBlockTo(doc, "zzzzzzzzzz", { list: ROOT, index: 0 })).toBe(doc);
    expect(moveBlockTo(doc, A, { list: "zzzzzzzzzz:c0", index: 0 })).toBe(doc);
  });

  it("moves up and down, and out of a nested list at its edge", () => {
    expect(ids(moveBlock(doc, B, -1))).toEqual([B, A, COLS, DYN]);
    expect(ids(moveBlock(doc, B, 1))).toEqual([A, COLS, B, DYN]);
    expect(moveBlock(doc, A, -1)).toBe(doc);
    expect(moveBlock(doc, DYN, 1)).toBe(doc);
    expect([canMove(doc, A, -1), canMove(doc, A, 1), canMove(doc, DYN, 1)]).toEqual([false, true, false]);
    expect(ids(moveBlock(doc, G, 1), `${DYN}:v0`)).toEqual([INNER, G]);
    // D is alone in its column: up lands before the columns block, down after it.
    expect(ids(moveBlock(doc, D, -1))).toEqual([A, B, D, COLS, DYN]);
    expect(ids(moveBlock(doc, D, 1))).toEqual([A, B, COLS, D, DYN]);
    // Out of a column inside a dynamic branch: into that branch.
    expect(ids(moveBlock(doc, I, 1), `${DYN}:v0`)).toEqual([G, INNER, I]);
    // Out of a dynamic branch: into the top list, before the dynamic block.
    expect(ids(moveBlock(doc, G, -1))).toEqual([A, B, COLS, G, DYN]);
  });
});

describe("duplicate, replace and delete", () => {
  it("duplicates a block right after it with fresh ids at every depth", () => {
    const { blocks, copyId } = duplicateBlock(doc, DYN);
    expect(ids(blocks)).toEqual([A, B, COLS, DYN, copyId]);
    const copy = findBlock(blocks, copyId!)!;
    expect(copy).toMatchObject({ type: "dynamic", variants: [{ when: { status: "member" }, blocks: [{ type: "text", markdown: "Members" }, { type: "columns" }] }] });
    expect(valid(blocks)).toEqual({ ok: true });
    const nested = duplicateBlock(doc, D);
    expect(ids(nested.blocks, `${COLS}:c0`)).toEqual([D, nested.copyId]);
    expect(duplicateBlock(doc, "zzzzzzzzzz")).toEqual({ blocks: doc, copyId: null });
  });

  it("replaces and removes at any depth", () => {
    expect(findBlock(replaceBlock(doc, I, { id: I, type: "spacer", height: 16 }), I)).toEqual({ id: I, type: "spacer", height: 16 });
    const removed = removeBlock(doc, INNER);
    expect(findBlock(removed, INNER)).toBeNull();
    expect(findBlock(removed, I)).toBeNull();
    expect(ids(removeBlock(doc, A))).toEqual([B, COLS, DYN]);
    expect(JSON.stringify(doc)).toBe(frozen);
  });
});

describe("undo history", () => {
  it("undoes and redoes whole document states, a delete included", () => {
    let h = historyOf<readonly Block[]>(doc);
    h = pushHistory(h, removeBlock(h.present, COLS), { now: 1 });
    h = pushHistory(h, moveBlock(h.present, B, -1), { now: 2 });
    expect(ids(h.present)).toEqual([B, A, DYN]);
    h = undoHistory(h);
    expect(ids(h.present)).toEqual([A, B, DYN]);
    h = undoHistory(h);
    expect(h.present).toBe(doc);
    expect(undoHistory(h)).toBe(h);
    h = redoHistory(redoHistory(h));
    expect(ids(h.present)).toEqual([B, A, DYN]);
    expect(redoHistory(h)).toBe(h);
  });

  it("drops the redo steps after a new change and ignores a change to the same state", () => {
    let h = pushHistory(historyOf("a"), "b", { now: 1 });
    expect(pushHistory(h, "b", { now: 2 })).toBe(h);
    h = pushHistory(undoHistory(h), "c", { now: 3 });
    expect(h).toMatchObject({ past: ["a"], present: "c", future: [] });
  });

  it("folds quick changes with the same tag into one step", () => {
    let h = historyOf("");
    h = pushHistory(h, "h", { tag: "text:1", now: 1000 });
    h = pushHistory(h, "he", { tag: "text:1", now: 1400 });
    h = pushHistory(h, "hey", { tag: "text:1", now: 1400 + COALESCE_MS });
    expect(h.past).toEqual([""]);
    // A pause, another field or an untagged change starts a new step.
    h = pushHistory(h, "hey!", { tag: "text:1", now: 1400 + 2 * COALESCE_MS + 1 });
    h = pushHistory(h, "hey!?", { tag: "text:2", now: 1400 + 2 * COALESCE_MS + 2 });
    h = pushHistory(h, "x", { now: 1400 + 2 * COALESCE_MS + 3 });
    h = pushHistory(h, "y", { now: 1400 + 2 * COALESCE_MS + 4 });
    expect(h.past).toEqual(["", "hey", "hey!", "hey!?", "x"]);
    // Typing again after an undo does not fold into the step before the undo.
    h = pushHistory(undoHistory(h), "z", { tag: "text:2", now: 1400 + 2 * COALESCE_MS + 5 });
    expect(h.past).toEqual(["", "hey", "hey!", "hey!?", "x"]);
    expect(h.present).toBe("z");
  });

  it("keeps a bounded past", () => {
    let h = historyOf(0);
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) h = pushHistory(h, i, { now: i });
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]).toBe(20);
  });
});

describe("editor state", () => {
  const start = () => editorState({ subject: { "nl-BE": "Onderwerp" }, preheader: {}, document: { schemaVersion: 1, locales: { "nl-BE": doc } } }, "nl-BE");
  const nl = (s: EditorState) => s.history.present.document.locales["nl-BE"]!;
  const run = (s: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);

  it("undoes blocks, subject and preview text of every language as one history", () => {
    const first = start();
    const s = run(
      first,
      { type: "blocks", blocks: removeBlock(doc, COLS), select: null, now: 1 },
      { type: "text", field: "subject", value: "Nieuw onderwerp", now: 5000 },
      { type: "locale", locale: "fr-BE" },
      { type: "text", field: "preheader", value: "Aperçu", now: 9000 },
      { type: "blocks", blocks: [newBlock("heading")], select: "x", focus: true, now: 13_000 },
    );
    expect(s.history.present).toMatchObject({ subject: { "nl-BE": "Nieuw onderwerp" }, preheader: { "fr-BE": "Aperçu" } });
    expect(s.history.present.document.locales["fr-BE"]).toHaveLength(1);
    expect(s).toMatchObject({ locale: "fr-BE", selectedId: "x", focusId: "x" });
    const back = run(s, { type: "undo" }, { type: "undo" }, { type: "undo" }, { type: "undo" });
    expect(back.history.present).toBe(first.history.present);
    expect(run(back, { type: "undo" })).toBe(back);
    // Redo brings everything back, the deleted block's absence included.
    const again = run(back, { type: "redo" }, { type: "redo" }, { type: "redo" }, { type: "redo" });
    expect(again.history.present).toBe(s.history.present);
    expect(ids(nl(again))).toEqual([A, B, DYN]);
    expect(run(again, { type: "redo" })).toBe(again);
  });

  it("opens the language tab a change was made in when it is undone or redone", () => {
    const s = run(start(), { type: "blocks", blocks: moveBlock(doc, B, -1), now: 1 }, { type: "locale", locale: "en" });
    expect(s.locale).toBe("en");
    const undone = run(s, { type: "undo" });
    expect(undone.locale).toBe("nl-BE");
    expect(ids(nl(undone))).toEqual([A, B, COLS, DYN]);
    expect(run(undone, { type: "locale", locale: "fr-BE" }, { type: "redo" }).locale).toBe("nl-BE");
  });

  it("folds typing in one field into one step, and keeps the selection out of the history", () => {
    const typed = (text: string, now: number): EditorAction => ({ type: "blocks", blocks: replaceBlock(doc, A, { id: A, type: "heading", level: 1, text }), tag: `${A}:text`, now });
    const s = run(start(), { type: "select", id: A }, typed("H", 1000), typed("Hi", 1300), typed("Hi!", 1600));
    expect(s.history.past).toHaveLength(1);
    expect(s.selectedId).toBe(A);
    expect(findBlock(nl(run(s, { type: "undo" })), A)).toMatchObject({ text: "Hello" });
    // A change that changes nothing (a move at the edge) adds no step.
    const same = run(s, { type: "blocks", blocks: nl(s), now: 9000 });
    expect(same.history).toBe(s.history);
    // Switching the tab clears the selection and is not a step either.
    expect(run(s, { type: "locale", locale: "en" })).toMatchObject({ selectedId: null, history: s.history });
  });

  it("places a pressed palette entry after the selected block, where the list allows it", () => {
    expect(placeAfter(doc, null, "text")).toEqual({ list: ROOT, index: 4 });
    expect(placeAfter(doc, A, "dynamic")).toEqual({ list: ROOT, index: 1 });
    expect(placeAfter(doc, D, "text")).toEqual({ list: `${COLS}:c0`, index: 1 });
    // A column cannot hold columns or a dynamic block: after the block around it.
    expect(placeAfter(doc, D, "columns")).toEqual({ list: ROOT, index: 3 });
    expect(placeAfter(doc, I, "dynamic")).toEqual({ list: ROOT, index: 4 });
    expect(placeAfter(doc, G, "columns")).toEqual({ list: `${DYN}:v0`, index: 1 });
    expect(placeAfter(doc, "zzzzzzzzzz", "text")).toEqual({ list: ROOT, index: 4 });
  });
});

describe("saved sections", () => {
  const cols = (text: string): Block => ({ id: COLS, type: "columns", stackOnMobile: true, columns: [{ width: 50, blocks: [{ id: A, type: "text", markdown: text }] }, { width: 50, blocks: [] }] });

  it("keep the block of every language that holds one with the same id and type", () => {
    const doc = { schemaVersion: 1 as const, locales: { "nl-BE": [cols("Hallo")], "fr-BE": [{ id: COLS, type: "divider" as const }], en: [cols("Hello")] } };
    expect(sectionContentOf(doc, "nl-BE", cols("Hallo"))).toEqual({ "nl-BE": cols("Hallo"), en: cols("Hello") });
  });

  it("place the open language's copy, else the one saved from, always with new ids", () => {
    const section = { sourceLocale: "nl-BE" as const, content: { "nl-BE": cols("Hallo"), en: cols("Hello") } };
    const en = sectionBlockFor(section, "en")!;
    const fr = sectionBlockFor(section, "fr-BE")!;
    expect(en.type === "columns" && en.columns[0]!.blocks[0]).toMatchObject({ type: "text", markdown: "Hello" });
    expect(fr.type === "columns" && fr.columns[0]!.blocks[0]).toMatchObject({ type: "text", markdown: "Hallo" });
    for (const copy of [en, fr]) {
      expect(copy.id).not.toBe(COLS);
      expect(copy.type === "columns" && copy.columns[0]!.blocks[0]!.id).not.toBe(A);
    }
    // Twice in one email: the two copies do not share an id.
    const again = sectionBlockFor(section, "fr-BE")!;
    expect(validateDocument({ schemaVersion: 1, locales: { "fr-BE": [fr, again] } }).ok).toBe(true);
    // The stored section is not touched.
    expect(section.content["nl-BE"]).toEqual(cols("Hallo"));
  });
});
