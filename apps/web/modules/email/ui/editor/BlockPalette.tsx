"use client";
/**
 * The block palette (email spec rule 16): one entry per block type. The top level offers every
 * type; a `columns` column offers leaf blocks only and a `dynamic` branch leaf blocks and
 * `columns` (rule 17: no columns in columns, no dynamic in anything). The R2 `webinar` block
 * (email-P8) is a leaf block and sits next to `event`.
 *
 * The full palette is the left pane of the editor: press an entry to add the block after the
 * selected one, or drag it to any place on the canvas. With `library` it gets a second tab, "BEAM
 * content" (`ContentLibrary`). The compact palette is the row of buttons the side panel shows for
 * a column or a dynamic branch.
 */
import type { ReactNode, RefObject } from "react";
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "@beam/ui";
import type { BlockType } from "@beam/core/email";
import { PALETTE_TYPES, typesFor } from "./doc-ops";
import { Icon } from "./icons";
import { BEAM_DRAG, lab, type DragPayload, type EditorLabels } from "./shared";

export { PALETTE_TYPES } from "./doc-ops";
export const LEAF_TYPES: readonly BlockType[] = typesFor("columns");
export const IN_DYNAMIC_TYPES: readonly BlockType[] = typesFor("dynamic");

export type BlockPaletteProps = {
  onAdd: (type: BlockType) => void;
  types?: readonly BlockType[];
  labels: EditorLabels;
  disabled?: boolean;
  /** Compact (inline in a nested list) or the full left pane. */
  compact?: boolean;
  /** Full palette: holds what is being dragged, for the canvas. */
  dragRef?: RefObject<DragPayload | null>;
  /** Full palette: the "BEAM content" tab. */
  library?: ReactNode;
};

export function BlockPalette({ onAdd, types = PALETTE_TYPES, labels, disabled, compact, dragRef, library }: BlockPaletteProps) {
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
  const entries = (
    <div className="grid gap-1.5" role="group" aria-label={lab(labels, "palette")}>
      {types.map((type) => (
        // Not a <button>: Firefox does not start a drag from one.
        <div
          key={type}
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled || undefined}
          draggable={!disabled}
          data-block-type={type}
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
          className="flex cursor-grab items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 text-sm select-none hover:border-foreground/40 hover:bg-muted/60 active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          <Icon name="grip" className="shrink-0 text-muted-foreground" />
          <span className="truncate">{lab(labels, `type_${type}`)}</span>
        </div>
      ))}
    </div>
  );
  return (
    <div className="grid gap-2" data-testid="block-palette">
      <h2 className="text-sm font-semibold">{lab(labels, "palette")}</h2>
      {library ? (
        <Tabs defaultValue="blocks">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="blocks" data-testid="palette-tab-blocks">
              {lab(labels, "palette_blocks")}
            </TabsTrigger>
            <TabsTrigger value="content" data-testid="palette-tab-content">
              {lab(labels, "palette_content")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="blocks">{entries}</TabsContent>
          <TabsContent value="content">{library}</TabsContent>
        </Tabs>
      ) : (
        entries
      )}
    </div>
  );
}
