"use client";
/**
 * The "Sections" tab of the builder's panel: the blocks staff saved with "Save as section" (the
 * bookmark of a selected block's toolbar), shared by everyone with `email.write`. Press a row to
 * place a copy after the selected block, or drag it to any place; a copy always has new ids.
 * The open language's own copy is placed, else the one it was saved from (the row says so). Each
 * row can be renamed in place and deleted after a confirmation.
 */
import { useState, type RefObject } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Input } from "@beam/ui";
import type { Block } from "@beam/core/email";
import type { Locale } from "@beam/core/i18n";
import { sectionBlockFor } from "./doc-ops";
import { BlockIcon, Icon } from "./icons";
import { BEAM_DRAG, lab, type DragPayload, type EditorLabels, type EmailSection } from "./shared";

export type SectionLibraryProps = {
  /** null while loading. */
  sections: readonly EmailSection[] | null;
  failed: boolean;
  onRetry: () => void;
  locale: Locale;
  localeNames: Record<Locale, string>;
  labels: EditorLabels;
  disabled?: boolean;
  dragRef: RefObject<DragPayload | null>;
  /** A row was pressed: place this copy after the selected block. */
  onInsert: (block: Block) => void;
  onRename: (sectionId: string, name: string) => Promise<boolean>;
  onDelete: (sectionId: string) => Promise<boolean>;
};

export function SectionLibrary({ sections, failed, onRetry, locale, localeNames, labels, disabled, dragRef, onInsert, onRename, onDelete }: SectionLibraryProps) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<EmailSection | null>(null);
  const [busy, setBusy] = useState(false);

  async function commitRename() {
    if (!renaming) return;
    const name = renaming.name.trim();
    const before = sections?.find((s) => s.id === renaming.id)?.name;
    setRenaming(null);
    if (name && name !== before) await onRename(renaming.id, name);
  }

  return (
    <div className="grid gap-3" data-testid="section-library">
      <p className="text-xs text-muted-foreground">{lab(labels, "sections_hint")}</p>
      {sections === null && !failed ? <p className="text-xs text-muted-foreground">{lab(labels, "content_loading")}</p> : null}
      {failed ? (
        <div className="grid justify-items-start gap-1">
          <p className="text-xs text-destructive">{lab(labels, "content_error")}</p>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {lab(labels, "content_retry")}
          </Button>
        </div>
      ) : null}
      {sections && !sections.length ? (
        <div className="grid justify-items-center gap-2 rounded-xl border border-dashed p-5 text-center text-xs text-muted-foreground" data-testid="sections-empty">
          <Icon name="bookmark" className="size-5" />
          {lab(labels, "sections_empty")}
        </div>
      ) : null}
      {sections?.length ? (
        <section className="grid gap-2" aria-label={lab(labels, "palette_sections")}>
          <h3 className="flex items-baseline justify-between text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
            {lab(labels, "sections_saved")}
            <span className="font-normal tabular-nums">{sections.length}</span>
          </h3>
          {sections.map((section) => {
            const own = !!section.content[locale];
            const type = (section.content[locale] ?? section.content[section.sourceLocale])?.type ?? "section";
            const fact = own ? lab(labels, `type_${type}`) : `${lab(labels, `type_${type}`)} · ${lab(labels, "section_from", { locale: localeNames[section.sourceLocale] })}`;
            const place = () => {
              const block = sectionBlockFor(section, locale);
              if (block && !disabled) onInsert(block);
            };
            if (renaming?.id === section.id) {
              return (
                <div key={section.id} className="flex min-h-14 items-center gap-2 rounded-xl border bg-card p-2" data-native-undo="">
                  <Input
                    autoFocus
                    value={renaming.name}
                    maxLength={80}
                    aria-label={lab(labels, "section_name")}
                    onChange={(e) => setRenaming({ id: section.id, name: e.target.value })}
                    onBlur={() => void commitRename()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setRenaming(null);
                      }
                    }}
                    className="h-8 text-sm"
                    data-testid="section-rename-input"
                  />
                </div>
              );
            }
            return (
              <div key={section.id} className="group relative" data-section-id={section.id}>
                {/* Not a <button>: Firefox does not start a drag from one. */}
                <div
                  role="button"
                  tabIndex={disabled ? -1 : 0}
                  aria-disabled={disabled || undefined}
                  aria-label={`${section.name}: ${fact}`}
                  draggable={!disabled}
                  title={lab(labels, "content_hint")}
                  onClick={place}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    place();
                  }}
                  onDragStart={(e) => {
                    const block = sectionBlockFor(section, locale);
                    if (!block) return e.preventDefault();
                    e.dataTransfer.setData(BEAM_DRAG, section.id);
                    e.dataTransfer.effectAllowed = "copy";
                    dragRef.current = { from: "section", type: block.type, block };
                  }}
                  onDragEnd={() => {
                    dragRef.current = null;
                  }}
                  className="flex min-h-14 cursor-grab items-center gap-3 rounded-xl border bg-card p-2 pr-10 text-left select-none hover:border-foreground/40 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                  data-testid="section-row"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/80">
                    <BlockIcon type={type} className="size-[18px]" />
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <span className="truncate text-sm leading-snug font-medium">{section.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{fact}</span>
                  </span>
                </div>
                {disabled ? null : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" size="sm" variant="ghost" className="absolute top-1/2 right-1.5 size-7 -translate-y-1/2 p-0" aria-label={lab(labels, "section_actions", { name: section.name })} data-testid="section-more">
                        <Icon name="more" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="admin-theme" align="end">
                      <DropdownMenuItem onSelect={() => setRenaming({ id: section.id, name: section.name })} data-testid="section-rename">
                        {lab(labels, "section_rename")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setDeleting(section)} className="text-destructive" data-testid="section-delete">
                        {lab(labels, "section_delete")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            );
          })}
        </section>
      ) : null}
      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="admin-theme sm:max-w-md" closeLabel={lab(labels, "dismiss")}>
          <DialogHeader>
            <DialogTitle>{lab(labels, "section_delete_title", { name: deleting?.name ?? "" })}</DialogTitle>
            <DialogDescription>{lab(labels, "section_delete_help")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleting(null)}>
              {lab(labels, "cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              data-testid="section-delete-confirm"
              onClick={async () => {
                if (!deleting) return;
                setBusy(true);
                try {
                  if (await onDelete(deleting.id)) setDeleting(null);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {lab(labels, "section_delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
