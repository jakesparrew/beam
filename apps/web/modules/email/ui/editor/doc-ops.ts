/**
 * Pure operations of the block editor on one locale's block list. Every block id is unique within
 * a locale, so blocks are found, replaced, moved, duplicated and removed by id at any depth.
 *
 * A place in the tree is a list plus an index. A list is named by a `ListKey`: `root`, a column of
 * a `columns` block (`<blockId>:c<n>`), a variant of a `dynamic` block (`<blockId>:v<n>`) or its
 * fallback (`<blockId>:f`). The nesting rules of the document (email spec rule 17) hold in every
 * operation: a column holds leaf blocks only and a dynamic branch holds no `dynamic` block; an
 * operation that would break them returns the list it was given.
 *
 * Also the undo history of the editor: a past, a present and a future, where quick changes with
 * the same tag (typing in one field) fold into one step.
 */
import { newBlockId, type Block, type BlockType, type LeafBlock } from "@beam/core/email";

export const ROOT = "root";
export type ListKey = string;
export type ListKind = "root" | "columns" | "dynamic";
export type Place = { list: ListKey; index: number };

/** The placeholder id of a new image, product, event or webinar block ("nothing chosen yet"). */
export const PLACEHOLDER_ID = "00000000-0000-4000-8000-000000000000";

/** A new block of `type` with editable defaults. */
export function newBlock(type: BlockType): Block {
  const id = newBlockId();
  switch (type) {
    case "heading":
      return { id, type, level: 2, text: "" };
    case "text":
      return { id, type, markdown: "" };
    case "image":
      return { id, type, fileId: PLACEHOLDER_ID, alt: "", width: 600 };
    case "button":
      return { id, type, label: "", href: "https://beam.be", style: "primary" };
    case "divider":
      return { id, type };
    case "spacer":
      return { id, type, height: 24 };
    case "columns":
      return { id, type, stackOnMobile: true, columns: [{ width: 50, blocks: [] }, { width: 50, blocks: [] }] };
    case "product":
      return { id, type, productId: PLACEHOLDER_ID, showPrice: true, ctaLabel: "" };
    case "event":
      return { id, type, sessionId: PLACEHOLDER_ID, ctaLabel: "" };
    case "webinar":
      return { id, type, webinarId: PLACEHOLDER_ID, ctaLabel: "" };
    case "dynamic":
      return { id, type, variants: [{ when: { status: "member" }, blocks: [] }], fallback: [] };
  }
}

/** A `product`, `event` or `webinar` block that already points at `id` (a row of the BEAM content library). */
export function newContentBlock(kind: "product" | "event" | "webinar", id: string): Block {
  const block = newBlock(kind);
  if (block.type === "product") return { ...block, productId: id };
  if (block.type === "event") return { ...block, sessionId: id };
  if (block.type === "webinar") return { ...block, webinarId: id };
  return block;
}

/** A deep copy with fresh ids (copying a locale's structure to another locale keeps ids unique there). */
export function cloneWithNewIds<B extends Block>(block: B): B {
  const copy = structuredClone(block) as Block;
  copy.id = newBlockId();
  if (copy.type === "columns") copy.columns = copy.columns.map((c) => ({ ...c, blocks: c.blocks.map((b) => cloneWithNewIds(b)) }));
  if (copy.type === "dynamic") {
    copy.variants = copy.variants.map((v) => ({ ...v, blocks: v.blocks.map((b) => cloneWithNewIds(b)) }));
    copy.fallback = copy.fallback.map((b) => cloneWithNewIds(b));
  }
  return copy as B;
}

/** The lists a block holds, in document order. */
export function listsOf(block: Block): { key: ListKey; blocks: readonly Block[] }[] {
  if (block.type === "columns") return block.columns.map((c, i) => ({ key: `${block.id}:c${i}`, blocks: c.blocks }));
  if (block.type === "dynamic") return [...block.variants.map((v, i) => ({ key: `${block.id}:v${i}`, blocks: v.blocks })), { key: `${block.id}:f`, blocks: block.fallback }];
  return [];
}

export const listKind = (key: ListKey): ListKind => (key === ROOT ? "root" : key.includes(":c") ? "columns" : "dynamic");

/** Whether a list of `kind` may hold a block of `type` (rule 17). */
export function allowedIn(kind: ListKind, type: BlockType): boolean {
  return kind === "root" || (type !== "dynamic" && (kind === "dynamic" || type !== "columns"));
}

/** Applies `fn` to every list of the tree (the top list and every nested list) with its key. */
function mapLists(list: readonly Block[], fn: (list: Block[], key: ListKey) => Block[], key: ListKey = ROOT): Block[] {
  return fn([...list], key).map((b) => {
    if (b.type === "columns") return { ...b, columns: b.columns.map((c, i) => ({ ...c, blocks: mapLists(c.blocks, fn, `${b.id}:c${i}`) as LeafBlock[] })) };
    if (b.type === "dynamic") {
      type Branch = typeof b.fallback;
      return { ...b, variants: b.variants.map((v, i) => ({ ...v, blocks: mapLists(v.blocks, fn, `${b.id}:v${i}`) as Branch })), fallback: mapLists(b.fallback, fn, `${b.id}:f`) as Branch };
    }
    return b;
  });
}

/** Every list of the tree with its key, in document order (the top list first). */
export function allLists(list: readonly Block[]): { key: ListKey; blocks: readonly Block[] }[] {
  const out = [{ key: ROOT, blocks: list }];
  const visit = (blocks: readonly Block[]) => {
    for (const b of blocks) {
      for (const nested of listsOf(b)) {
        out.push(nested);
        visit(nested.blocks);
      }
    }
  };
  visit(list);
  return out;
}

export function findBlock(list: readonly Block[], id: string): Block | null {
  for (const l of allLists(list)) {
    const hit = l.blocks.find((b) => b.id === id);
    if (hit) return hit;
  }
  return null;
}

/** Where block `id` sits. */
export function locate(list: readonly Block[], id: string): Place | null {
  for (const l of allLists(list)) {
    const index = l.blocks.findIndex((b) => b.id === id);
    if (index !== -1) return { list: l.key, index };
  }
  return null;
}

export function replaceBlock(list: readonly Block[], id: string, next: Block): Block[] {
  return mapLists(list, (l) => l.map((b) => (b.id === id ? next : b)));
}

export function removeBlock(list: readonly Block[], id: string): Block[] {
  return mapLists(list, (l) => l.filter((b) => b.id !== id));
}

/** Inserts `block` at `at` (the index is clamped). Unchanged when the list is missing or may not hold the block. */
export function insertBlock(list: readonly Block[], at: Place, block: Block): readonly Block[] {
  if (!allowedIn(listKind(at.list), block.type) || !allLists(list).some((l) => l.key === at.list)) return list;
  return mapLists(list, (l, key) => {
    if (key !== at.list) return l;
    const index = Math.max(0, Math.min(at.index, l.length));
    return [...l.slice(0, index), block, ...l.slice(index)];
  });
}

/**
 * Moves block `id` to `at`, at any nesting level. `at.index` counts in the target list as it is
 * now, with the block still in place (the gap the insertion line shows). Unchanged when the block
 * or the list is missing, the list may not hold the block, or the block would not move.
 */
export function moveBlockTo(list: readonly Block[], id: string, at: Place): readonly Block[] {
  const from = locate(list, id);
  const block = findBlock(list, id);
  if (!from || !block) return list;
  // A block cannot land in one of its own lists; the nesting rules already forbid it, this is the guard.
  if (at.list.startsWith(`${id}:`)) return list;
  if (from.list === at.list && (at.index === from.index || at.index === from.index + 1)) return list;
  const index = from.list === at.list && at.index > from.index ? at.index - 1 : at.index;
  const moved = insertBlock(removeBlock(list, id), { list: at.list, index }, block);
  return findBlock(moved, id) ? moved : list;
}

/**
 * Moves block `id` one place up or down in its list (the toolbar and Alt+Arrow). At the edge of a
 * nested list the block leaves it and lands before or after its container.
 */
export function moveBlock(list: readonly Block[], id: string, delta: -1 | 1): readonly Block[] {
  const from = locate(list, id);
  if (!from) return list;
  const size = allLists(list).find((l) => l.key === from.list)?.blocks.length ?? 0;
  const next = from.index + delta;
  if (next >= 0 && next < size) return moveBlockTo(list, id, { list: from.list, index: delta === 1 ? next + 1 : next });
  if (from.list === ROOT) return list;
  const parent = locate(list, from.list.slice(0, from.list.indexOf(":")));
  return parent ? moveBlockTo(list, id, { list: parent.list, index: parent.index + (delta === 1 ? 1 : 0) }) : list;
}

/** Whether `moveBlock` would move the block. */
export function canMove(list: readonly Block[], id: string, delta: -1 | 1): boolean {
  return moveBlock(list, id, delta) !== list;
}

/** A copy of block `id` (fresh ids) right after it. */
export function duplicateBlock(list: readonly Block[], id: string): { blocks: readonly Block[]; copyId: string | null } {
  const from = locate(list, id);
  const block = findBlock(list, id);
  if (!from || !block) return { blocks: list, copyId: null };
  const copy = cloneWithNewIds(block);
  return { blocks: insertBlock(list, { list: from.list, index: from.index + 1 }, copy), copyId: copy.id };
}

// ---------------------------------------------------------------------------
// Undo history
// ---------------------------------------------------------------------------

/** Steps kept; older ones fall off. */
export const HISTORY_LIMIT = 100;
/** Changes with the same tag closer together than this fold into one step. */
export const COALESCE_MS = 1000;

export type History<T> = { past: T[]; present: T; future: T[]; tag: string | null; at: number };

export const historyOf = <T,>(present: T): History<T> => ({ past: [], present, future: [], tag: null, at: 0 });

/** Records `next` as the present. A change tagged like the previous one within `COALESCE_MS` replaces it instead of adding a step. */
export function pushHistory<T>(h: History<T>, next: T, opts: { tag?: string; now: number }): History<T> {
  if (next === h.present) return h;
  const tag = opts.tag ?? null;
  const fold = tag !== null && tag === h.tag && opts.now - h.at <= COALESCE_MS;
  return { past: fold ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [], tag, at: opts.now };
}

export function undoHistory<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future], tag: null, at: 0 };
}

export function redoHistory<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1), tag: null, at: 0 };
}
