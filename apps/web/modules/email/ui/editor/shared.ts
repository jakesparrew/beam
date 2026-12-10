/**
 * What every pane of the block editor shares: the label lookup, what a drag carries, and the
 * shape of a row of the "BEAM content" library.
 */
import type { Block, BlockType, UpcomingBlock } from "@beam/core/email";
import type { ContentItem } from "../../server/content-library";

export type { ContentItem } from "../../server/content-library";
export type { EmailSection } from "../../server/sections";
export type ContentKind = ContentItem["kind"];

export type EditorLabels = Readonly<Record<string, string>>;

/** A label, or the key while the catalogue lacks it (never throws in the client). */
export const lab = (labels: EditorLabels, key: string, params: Record<string, string | number> = {}): string =>
  (labels[key] ?? key).replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));

/** The drag type of everything the editor drags onto the canvas (browsers want some data on a drag). */
export const BEAM_DRAG = "application/x-beam-email-block";

/**
 * What is being dragged: a block type from the palette, a row of the BEAM content library, a
 * saved section (its block for the open language, already with new ids), or a block of the
 * canvas. Kept in a ref of the editor for the length of the drag, because a `dragover` may not
 * read the data of the drag.
 */
export type DragPayload =
  | { from: "palette"; type: BlockType }
  | { from: "content"; item: ContentItem }
  | { from: "section"; type: BlockType; block: Block }
  | { from: "canvas"; id: string; type: BlockType };

export const dragType = (drag: DragPayload): BlockType => (drag.from === "content" ? drag.item.kind : drag.type);

/** The cards of the products, sessions, webinars and promotions the open locale points at: `<kind>:<id>` to the row, or null when there is none. */
export type ContentCards = Readonly<Record<string, ContentItem | null>>;
export const cardKey = (kind: ContentKind, id: string) => `${kind}:${id}`;

/** One row of an `upcoming` block as the canvas draws it (`previewUpcomingList`). */
export type UpcomingPreview = { id: string; title: string; startsAt: string; location?: string | null };
/** What an `upcoming` block lists right now, by `upcomingKey`: the rows, null when they could not be read; absent while loading. */
export type UpcomingLists = Readonly<Record<string, readonly UpcomingPreview[] | null>>;
/** Blocks with the same rule in the same language show the same rows. */
export const upcomingKey = (locale: string, rule: Pick<UpcomingBlock, "kind" | "count" | "withinDays">) => `${locale}|${rule.kind}|${rule.count}|${rule.withinDays ?? ""}`;
