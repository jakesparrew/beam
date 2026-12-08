"use client";
/**
 * One block of the visual builder's canvas (automation-P10, spec 5): the block's name and a
 * one-line summary (its step key is in the side panel), a validation badge, the "skipped when" badge of a step's `unless`,
 * and the accessible alternatives to dragging: "Move up" / "Move down" buttons and Alt+Arrow
 * keys on the focused block. Pressing the block's main button selects it for the side panel
 * (the controls sit beside it, never inside it, so no button nests in another). Every string
 * arrives through `l`.
 */
import type { DragEvent, KeyboardEvent } from "react";
import { Badge, Button } from "@beam/ui";
import { blockOfStepType, type BuilderBlock, type BuilderNode } from "@beam/core/automation";
import { predicateOf, type CondJson } from "../condition-builder";
import { fill, type Labels, str } from "../outcome-badge";

/** The block of a node (Condition and Branch are both `condition` steps). */
export function blockOf(node: BuilderNode): BuilderBlock {
  if (node.kind !== "step") return node.kind;
  return blockOfStepType(node.step.type);
}

const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The one-line summary of a node's settings. */
export function blockSummary(node: BuilderNode, l: Labels): string {
  const s = node.step as unknown as Record<string, unknown>;
  if (node.kind !== "step") {
    const p = predicateOf((s.if ?? {}) as CondJson);
    return p ? (l[`editor.predicate.${p}`] ?? p) : "";
  }
  switch (node.step.type) {
    case "wait":
      return `${str(s.minutes, 0)} min`;
    case "email":
      // The pages add `template.<slug>` with the mail's name; an unpublished mail shows its slug.
      return l[`template.${str(s.template)}`] ?? str(s.template);
    case "task":
      return short(str(s.title));
    case "tag":
      return `+ ${str(s.tag)}`;
    case "untag":
      return `− ${str(s.tag)}`;
    case "status_override":
      return s.value === null ? (l["editor.status_value_none"] ?? "") : (l[`editor.person_status.${str(s.value)}`] ?? str(s.value));
    case "enrol":
      return `${l["editor.step_type.enrol"] ?? ""}: ${str(s.automation)}`;
    case "exit":
      return `${l["editor.step_type.exit"] ?? ""}: ${s.automation === undefined ? (l["editor.exit_target_self"] ?? "") : str(s.automation)}`;
    case "notify_slack":
      return short(str(s.text));
    case "set_field":
      return l[`editor.channel.${str(s.value)}`] ?? str(s.value);
    case "webhook":
      return short(str(s.url));
  }
}

export const ACCENT: Record<BuilderBlock, string> = {
  trigger: "border-l-primary",
  condition: "border-l-amber-500",
  branch: "border-l-amber-500",
  delay: "border-l-slate-400",
  email: "border-l-sky-500",
  task: "border-l-violet-500",
  tag: "border-l-emerald-500",
  status: "border-l-emerald-500",
  sequence: "border-l-indigo-500",
  notify: "border-l-pink-500",
  field: "border-l-emerald-500",
  webhook: "border-l-orange-500",
};

export function BlockCard({
  block,
  title,
  stepKey,
  summary,
  issueCount,
  skipWhen,
  selected,
  readOnly,
  canMoveUp,
  canMoveDown,
  onSelect,
  onMove,
  onRemove,
  onDragStart,
  onDragOver,
  onDrop,
  l,
}: {
  block: BuilderBlock;
  title: string;
  stepKey?: string;
  summary: string;
  issueCount: number;
  skipWhen?: boolean;
  selected: boolean;
  readOnly: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onSelect: () => void;
  onMove?: (by: -1 | 1) => void;
  onRemove?: () => void;
  onDragStart?: (e: DragEvent<HTMLDivElement>) => void;
  onDragOver?: (e: DragEvent<HTMLDivElement>) => void;
  onDrop?: (e: DragEvent<HTMLDivElement>) => void;
  l: Labels;
}) {
  const movable = !readOnly && !!onMove;
  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (!e.altKey || !movable || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && canMoveUp) onMove(-1);
    if (e.key === "ArrowDown" && canMoveDown) onMove(1);
  }
  const keySuffix = stepKey ? ` ${stepKey}` : "";
  return (
    <div
      draggable={movable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      data-testid={`builder-block-${stepKey ?? block}`}
      data-block={block}
      data-selected={selected ? "true" : undefined}
      className={`flex w-full items-start gap-2 rounded-md border border-l-4 bg-card px-3 py-2.5 text-sm shadow-sm ${ACCENT[block]} ${selected ? "ring-2 ring-primary" : ""} ${movable ? "cursor-grab" : ""}`}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${fill(l["builder.blocks_label"], { name: title })}${keySuffix}`}
        aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
        onClick={onSelect}
        onKeyDown={onKeyDown}
        data-testid={`builder-select-${stepKey ?? block}`}
        className="grid min-w-0 flex-1 gap-0.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">{title}</span>
          <span className="flex flex-wrap items-center gap-1">
            {skipWhen ? <Badge variant="outline">{l["builder.skip_when"]}</Badge> : null}
            {issueCount > 0 ? (
              <Badge variant="destructive" data-testid="builder-block-issues">
                {fill(l["builder.issues_badge"], { count: issueCount })}
              </Badge>
            ) : null}
          </span>
        </span>
        {summary ? <span className="text-muted-foreground">{summary}</span> : null}
      </button>
      {movable || (!readOnly && onRemove) ? (
        <div className="-my-0.5 -mr-1 flex shrink-0 text-muted-foreground">
          {movable ? (
            <>
              <Button type="button" variant="ghost" size="sm" className="size-7 p-0" disabled={!canMoveUp} onClick={() => onMove(-1)} title={l["builder.move_up"]} aria-label={`${l["builder.move_up"]}${keySuffix}`} data-testid={`builder-up-${stepKey ?? block}`}>
                ↑
              </Button>
              <Button type="button" variant="ghost" size="sm" className="size-7 p-0" disabled={!canMoveDown} onClick={() => onMove(1)} title={l["builder.move_down"]} aria-label={`${l["builder.move_down"]}${keySuffix}`} data-testid={`builder-down-${stepKey ?? block}`}>
                ↓
              </Button>
            </>
          ) : null}
          {!readOnly && onRemove ? (
            <Button type="button" variant="ghost" size="sm" className="size-7 p-0" onClick={onRemove} title={l["builder.remove"]} aria-label={`${l["builder.remove"]}${keySuffix}`} data-testid={`builder-remove-${stepKey ?? block}`}>
              ×
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
