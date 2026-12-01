"use client";
/**
 * The block tiles (email spec rule 16): one entry per block type. The top level offers every
 * type; a `columns` column offers leaf blocks only and a `dynamic` branch leaf blocks and
 * `columns` (rule 17: no columns in columns, no dynamic in anything).
 *
 * The full palette is the "Content" tab of the builder's panel: a grid of three square tiles per
 * row, an icon above a short label, under the headings Basics, Layout and BEAM. Press a tile to
 * add the block after the selected one, or drag it to any place on the canvas. The compact
 * palette is the row of buttons a block's settings show for a column or a dynamic branch.
 */
import type { RefObject } from "react";
import { Button } from "@beam/ui";
import type { BlockType } from "@beam/core/email";
import { PALETTE_TYPES, typesFor } from "./doc-ops";
import { BlockIcon } from "./icons";
import { BEAM_DRAG, lab, type DragPayload, type EditorLabels } from "./shared";

export { PALETTE_TYPES } from "./doc-ops";
export const LEAF_TYPES: readonly BlockType[] = typesFor("columns");
export const IN_DYNAMIC_TYPES: readonly BlockType[] = typesFor("dynamic");

/** The tiles in the order the panel shows them; a type in no group lands under BEAM. */
const TILE_GROUPS: readonly { key: "basics" | "layout" | "beam"; types: readonly BlockType[] }[] = [
  { key: "basics", types: ["heading", "text", "image", "button", "divider", "spacer"] },
  { key: "layout", types: ["columns", "dynamic"] },
  { key: "beam", types: ["event", "product", "webinar", "upcoming", "promotion"] },
];

export type BlockPaletteProps = {
  onAdd: (type: BlockType) => void;
  types?: readonly BlockType[];
  labels: EditorLabels;
  disabled?: boolean;
  /** Compact (inline in a nested list) or the tiles of the panel. */
  compact?: boolean;
  /** Tiles: holds what is being dragged, for the canvas. */
  dragRef?: RefObject<DragPayload | null>;
};

export function BlockPalette({ onAdd, types = PALETTE_TYPES, labels, disabled, compact, dragRef }: BlockPaletteProps) {
  if (compact) {
    return (
      <div className="flex flex-wrap gap-1" role="group" aria-label={lab(labels, "palette")} data-testid="block-palette-inline">
        {types.map((type) => (
          <Button key={type} type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onAdd(type)} data-block-type={type}>
            + {lab(labels, `type_${type}`)}
          </Button>
        ))}
      </div>
    );
  }
  const grouped = new Set(TILE_GROUPS.flatMap((g) => g.types));
  const groups = TILE_GROUPS.map((g) => ({ key: g.key, types: [...g.types, ...(g.key === "beam" ? types.filter((t) => !grouped.has(t)) : [])].filter((t) => types.includes(t)) })).filter((g) => g.types.length);
  return (
    <div className="grid gap-4" data-testid="block-palette" aria-label={lab(labels, "palette")} role="group">
      {groups.map((group) => (
        <section key={group.key} className="grid gap-2" aria-label={lab(labels, `tiles_${group.key}`)}>
          <h3 className="text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">{lab(labels, `tiles_${group.key}`)}</h3>
          <div className="grid grid-cols-3 gap-2">
            {group.types.map((type) => (
              // Not a <button>: Firefox does not start a drag from one.
              <div
                key={type}
                role="button"
                tabIndex={disabled ? -1 : 0}
                aria-disabled={disabled || undefined}
                draggable={!disabled}
                data-block-type={type}
                title={lab(labels, "tile_hint")}
                onClick={() => !disabled && onAdd(type)}
                onKeyDown={(e) => {
                  if (disabled || (e.key !== "Enter" && e.key !== " ")) return;
                  e.preventDefault();
                  onAdd(type);
                }}
                onDragStart={(e) => {
                  e.dataTransfer.setData(BEAM_DRAG, type);
                  e.dataTransfer.effectAllowed = "copy";
                  if (dragRef) dragRef.current = { from: "palette", type };
                }}
                onDragEnd={() => {
                  if (dragRef) dragRef.current = null;
                }}
                className="flex aspect-square cursor-grab flex-col items-center justify-center gap-2 rounded-xl border bg-card px-1 text-center text-xs leading-tight text-foreground select-none hover:border-foreground/30 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              >
                <BlockIcon type={type} className="size-5 shrink-0 text-foreground/80" />
                <span className="line-clamp-2">{lab(labels, `type_${type}`)}</span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
