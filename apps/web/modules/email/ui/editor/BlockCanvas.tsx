"use client";
/**
 * The canvas of the block editor (email spec section 5, `/admin/templates/[id]` and the campaign
 * editor; owner's review: "fully buildable like Mailchimp, with input from the platform"): the
 * blocks of the open locale drawn as the email, at desktop or mobile width, and built in place.
 *
 * - Type in place: heading text, button labels and card buttons are plain text on the canvas
 *   (`InlineText`); a text block is a Tiptap editor on its Markdown (`RichTextBlock`).
 * - Drag anywhere: a block type from the palette, a row of the BEAM content library or a block's
 *   own handle can be dropped at any place of any list (the top list, a column, a variant or the
 *   fallback of a dynamic block) that may hold it; a gold line shows where it will land.
 * - Without dragging: a "+" between blocks opens the block list; the toolbar of the hovered or
 *   selected block moves it up or down (Alt+Arrow too), moves it to another list, duplicates it
 *   or deletes it. Every change goes through `onChange`, so the editor can undo it.
 * - Product, event and webinar blocks draw the card of the item they point at.
 */
import { Fragment, useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Badge, Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@beam/ui";
import { BUTTON_RADIUS, EMAIL_FONTS, promotionLastMoment, resolveTheme, SPACE_SCALE, type Block, type BlockAlign, type BlockStyle, type BlockType, type DynamicCondition, type EmailTheme, type PromotionBlock, type UpcomingBlock } from "@beam/core/email";
import { dateParts, formatDate, formatDateTime, formatMoney, type Locale } from "@beam/core/i18n";
import {
  allLists,
  allowedIn,
  canMove,
  duplicateBlock,
  insertBlock,
  listKind,
  listsOf,
  locate,
  moveBlock,
  moveBlockTo,
  newBlock,
  newContentBlock,
  PLACEHOLDER_ID,
  removeBlock,
  replaceBlock,
  ROOT,
  typesFor,
  type ListKey,
  type Place,
} from "./doc-ops";
import { BlockIcon, Icon } from "./icons";
import { InlineText } from "./InlineText";
import { isRoundTripSafe, markdownToDoc, type RichInline, type RichParagraph } from "./markdown-doc";
import { RICH_TEXT_CLASS, RichTextBlock } from "./RichTextBlock";
import { BEAM_DRAG, cardKey, dragType, lab, upcomingKey, type ContentCards, type ContentKind, type DragPayload, type EditorLabels, type UpcomingLists } from "./shared";

/** How the email looks on the canvas: the colours, font and button shape the compiled email uses. */
export type Paper = { link: string; button: string; buttonText: string; buttonRadius: number; text: string; heading: string; background: string; surface: string; border: string; font: string };

/** The look of an email with `theme` (the document's overrides on BEAM's own look), as `themedBrand` of `@beam/email` gives the compiler. */
export function paperOf(theme?: Partial<EmailTheme> | null): Paper {
  const t = resolveTheme(theme);
  return {
    link: t.link,
    button: t.button,
    buttonText: t.buttonText,
    buttonRadius: BUTTON_RADIUS[t.buttonShape],
    text: t.text,
    heading: t.heading,
    background: t.pageBackground,
    surface: t.contentBackground,
    // `BRAND.border` (dividers): not part of the theme.
    border: "#eadfc4",
    font: EMAIL_FONTS[t.font],
  };
}

/** BEAM's own email look. */
export const DEFAULT_PAPER: Paper = paperOf();

/** A block's own look as the compiled email shows it: space above and below, background, alignment (`look()` of `to-mjml.ts`). */
function lookStyle(block: Block): CSSProperties {
  if (block.type === "dynamic") return {};
  const b: BlockStyle & { align?: BlockAlign } = block;
  return {
    ...(b.spaceAbove ? { paddingTop: SPACE_SCALE[b.spaceAbove] } : {}),
    ...(b.spaceBelow ? { paddingBottom: SPACE_SCALE[b.spaceBelow] } : {}),
    ...(b.background ? { background: b.background } : {}),
    ...(b.align ? { textAlign: b.align } : {}),
  };
}

/** The fixed frame of every BEAM email (`marketing-shell.ts`): the images the compiled email uses, served by this app. */
const FRAME = { header: "#000000", logo: "/brand/email/logo-header.png", goldLine: "/brand/email/gold-line.png", footerLogo: "/brand/email/logo-footer-dark.png", footerText: "#5c5c5c", accent: "#d1a64a" };

export type CanvasChange = {
  /** Quick changes with the same tag are one undo step (typing in one field). */
  tag?: string;
  /** The block to select afterwards; null clears the selection. */
  select?: string | null;
  /** Also put the caret in the selected block (a block that was just added). */
  focus?: boolean;
};

export type BlockCanvasProps = {
  blocks: readonly Block[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (blocks: readonly Block[], change?: CanvasChange) => void;
  /** What is being dragged: set by the palette, the library or a block's handle. */
  dragRef: RefObject<DragPayload | null>;
  /** The cards of the products, sessions, webinars and promotions the blocks point at. */
  cards: ContentCards;
  /** What the `upcoming` blocks list right now, by `upcomingKey`. */
  lists?: UpcomingLists;
  /** The open locale: dates and prices on cards read as the email will. */
  locale: Locale;
  mergeFields: readonly string[];
  /** A block that was just added and should get the caret. */
  focusId?: string | null;
  /** Block ids with an accessibility or card warning. */
  warnedIds: ReadonlySet<string>;
  labels: EditorLabels;
  disabled?: boolean;
  /** Width of the email: desktop 600 px or mobile 375 px (columns stack when they may). */
  width?: 600 | 375;
  /** The email's colours, font and button shape; BEAM's own when absent. */
  paper?: Paper;
  /** The legal footer of the open locale as the email shows it (not editable); a short note when absent. */
  footerHtml?: string | null;
  /** Shown in the empty email, under the invitation to drag a block in (copy another language, starter templates). */
  emptySlot?: ReactNode;
  /** Extra actions of the selected block's toolbar (save as section). */
  onSaveSection?: (block: Block) => void;
};

type Ctx = Omit<BlockCanvasProps, "paper"> & {
  paper: Paper;
  hoverId: string | null;
  setHover: (id: string | null) => void;
  /** Where the dragged thing will land. */
  drop: Place | null;
  /** The moment the canvas was opened: a session that started before it is past. */
  now: number;
  insert: (type: BlockType, at: Place) => void;
  over: (e: DragEvent<HTMLElement>, list: ListKey, container: HTMLElement) => void;
};

/** Notes and dashed boxes of the editor inside the email: a tint of the email's own text colour, so they read on any background. */
const muted = { color: "color-mix(in srgb, currentColor 62%, transparent)", borderColor: "color-mix(in srgb, currentColor 24%, transparent)" };

/** A text block that is not being edited (before the editor mounts, or when it must stay Markdown): the same look, read with the same grammar. */
function StaticText({ markdown, empty }: { markdown: string; empty: string }) {
  if (!markdown.trim()) return <p style={{ opacity: 0.45 }}>{empty}</p>;
  const inline = (nodes: RichInline[] = []) =>
    nodes.map((n, i) =>
      n.type === "hardBreak" ? (
        <br key={i} />
      ) : (
        <Fragment key={i}>{(n.marks ?? []).reduce<ReactNode>((child, m) => (m.type === "bold" ? <strong>{child}</strong> : m.type === "italic" ? <em>{child}</em> : <a>{child}</a>), n.text)}</Fragment>
      ),
    );
  const para = (p: RichParagraph | undefined) => inline(p?.content);
  return (
    <div className={RICH_TEXT_CLASS}>
      {markdownToDoc(markdown).content.map((node, i) => {
        if (node.type === "paragraph") return <p key={i}>{para(node)}</p>;
        const List = node.type === "bulletList" ? "ul" : "ol";
        return (
          <List key={i}>
            {node.content.map((item, j) => (
              <li key={j}>
                <p>{para(item.content[0])}</p>
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

const contentRef = (block: Block): { kind: ContentKind; id: string } | null =>
  block.type === "product"
    ? { kind: "product", id: block.productId }
    : block.type === "event"
      ? { kind: "event", id: block.sessionId }
      : block.type === "webinar"
        ? { kind: "webinar", id: block.webinarId }
        : block.type === "promotion"
          ? { kind: "promotion", id: block.promotionId }
          : null;

/** A one-line summary of a block: its accessible name on the canvas. */
function summary(block: Block, ctx: Pick<Ctx, "labels" | "cards">): string {
  const { labels } = ctx;
  switch (block.type) {
    case "heading":
      return block.text || lab(labels, "empty_text");
    case "text":
      return block.markdown.slice(0, 120) || lab(labels, "empty_text");
    case "button":
      return `${block.label || lab(labels, "empty_text")} → ${block.href}`;
    case "image":
      return block.alt ? block.alt : lab(labels, "decorative_image");
    case "spacer":
      return `${block.height} px`;
    case "columns":
      return block.columns.map((c) => `${c.width}%`).join(" | ");
    case "dynamic":
      return lab(labels, "dynamic_summary", { count: block.variants.length });
    case "product":
    case "event":
    case "webinar": {
      const ref = contentRef(block)!;
      return ctx.cards[cardKey(ref.kind, ref.id)]?.title ?? block.ctaLabel;
    }
    case "upcoming":
      return lab(labels, "upcoming_summary", { count: block.count, kind: lab(labels, `upcoming_kind_${block.kind}`) });
    case "promotion":
      return ctx.cards[cardKey("promotion", block.promotionId)]?.title ?? block.text;
    default:
      return "";
  }
}

const conditionText = (when: DynamicCondition, labels: EditorLabels) => ("status" in when ? lab(labels, `persona_${when.status}`) : `${lab(labels, "condition_assessment")}: ${when.assessmentOutcome.formSlug}`);

/** The "+" that opens the block list for one place. */
function InsertMenu({ at, ctx, className }: { at: Place; ctx: Ctx; className?: string }) {
  const { labels } = ctx;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={lab(labels, "add_here")}
          title={lab(labels, "add_here")}
          data-testid="insert-here"
          className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border bg-card font-sans text-foreground shadow-xs transition-opacity hover:border-foreground/50 focus-visible:outline-2 focus-visible:outline-ring", className)}
        >
          <Icon name="plus" className="size-3" />
        </button>
      </DropdownMenuTrigger>
      {/* The new block takes the focus, not the "+" that opened the list; a click in the list is not a click on the block around it. */}
      <DropdownMenuContent className="admin-theme" onCloseAutoFocus={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel>{lab(labels, "palette")}</DropdownMenuLabel>
        {typesFor(listKind(at.list)).map((type) => (
          <DropdownMenuItem key={type} data-block-type={type} onSelect={() => ctx.insert(type, at)}>
            {lab(labels, `type_${type}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const InsertionLine = () => <div className="pointer-events-none absolute inset-x-1 -top-[1.5px] z-30 h-[3px] rounded-full bg-ring" data-testid="insertion-line" />;

const isDropAt = (ctx: Ctx, at: Place) => ctx.drop?.list === at.list && ctx.drop.index === at.index;

/**
 * The place between two blocks: the insertion line while dragging, and a "+" that shows when one
 * of the two blocks is hovered or selected, when the pointer is on it, or when it has the focus.
 */
function Gap({ at, ctx, beside }: { at: Place; ctx: Ctx; beside: readonly (Block | undefined)[] }) {
  const near = beside.some((b) => b && (b.id === ctx.hoverId || b.id === ctx.selectedId));
  return (
    <div className="relative z-10 h-0" data-gap="">
      {isDropAt(ctx, at) ? <InsertionLine /> : null}
      {ctx.disabled ? null : (
        // Only the "+" itself takes the pointer: the blocks on both sides stay fully clickable.
        <div className="pointer-events-none absolute inset-x-0 -top-2.5 flex h-5 items-center justify-center">
          <InsertMenu at={at} ctx={ctx} className={cn("pointer-events-auto hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100", near ? "opacity-100" : "opacity-0")} />
        </div>
      )}
    </div>
  );
}

function BlockList({ list, blocks, ctx }: { list: ListKey; blocks: readonly Block[]; ctx: Ctx }) {
  const { labels, disabled } = ctx;
  const end = { list, index: blocks.length };
  return (
    <div data-list={list} className="relative" onDragOver={(e) => ctx.over(e, list, e.currentTarget)}>
      {blocks.map((b, index) => (
        <Fragment key={b.id}>
          <Gap at={{ list, index }} ctx={ctx} beside={[blocks[index - 1], b]} />
          <BlockView block={b} at={{ list, index }} ctx={ctx} />
        </Fragment>
      ))}
      {list === ROOT ? (
        disabled ? (
          blocks.length ? null : (
            <p className="p-6 text-center text-sm" style={muted}>
              {lab(labels, "canvas_empty")}
            </p>
          )
        ) : (
          <div className="relative px-10 pt-4 pb-2">
            {isDropAt(ctx, end) ? <InsertionLine /> : null}
            {blocks.length ? (
              <div data-testid="canvas-drop-end" className="flex items-center justify-center gap-2 rounded-md border border-dashed px-3 py-3 text-center font-sans text-sm" style={muted}>
                <InsertMenu at={end} ctx={ctx} />
                {lab(labels, "drop_here")}
              </div>
            ) : (
              // The empty email: an invitation, the "+" and whatever the editor offers to start from.
              <div data-testid="canvas-drop-end" className="grid justify-items-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center font-sans" style={muted}>
                <BlockIcon type="section" className="size-8" />
                <p className="text-base font-medium">{lab(labels, "canvas_empty_title")}</p>
                <p className="max-w-sm text-sm">{lab(labels, "canvas_empty")}</p>
                <InsertMenu at={end} ctx={ctx} />
                {ctx.emptySlot}
              </div>
            )}
          </div>
        )
      ) : blocks.length ? (
        <Gap at={end} ctx={ctx} beside={[blocks[blocks.length - 1]]} />
      ) : (
        <div className={cn("flex min-h-10 items-center justify-center gap-1.5 rounded-xs border border-dashed px-2 py-2 font-sans text-xs", isDropAt(ctx, end) && "border-ring bg-ring/10")} style={isDropAt(ctx, end) ? { color: muted.color } : muted}>
          {disabled ? null : <InsertMenu at={end} ctx={ctx} />}
          {lab(labels, disabled ? "empty_list" : "drop_in_list")}
        </div>
      )}
    </div>
  );
}

/** The other lists block `block` may move to, named for the "Move to" menu. */
function moveTargets(ctx: Ctx, block: Block, at: Place): { key: ListKey; size: number; label: string }[] {
  const { labels, blocks } = ctx;
  const lists = allLists(blocks);
  const names = new Map<string, string>();
  const seen: Partial<Record<BlockType, number>> = {};
  for (const l of lists) {
    for (const b of l.blocks) {
      if (b.type !== "columns" && b.type !== "dynamic") continue;
      seen[b.type] = (seen[b.type] ?? 0) + 1;
      names.set(b.id, `${lab(labels, `type_${b.type}`)} ${seen[b.type]}`);
    }
  }
  return lists
    .filter((l) => l.key !== at.list && allowedIn(listKind(l.key), block.type) && !l.key.startsWith(`${block.id}:`))
    .map((l) => {
      if (l.key === ROOT) return { key: l.key, size: l.blocks.length, label: lab(labels, "move_to_root") };
      const [parent, slot] = l.key.split(":") as [string, string];
      const part = slot === "f" ? lab(labels, "fallback") : lab(labels, slot.startsWith("c") ? "column_n" : "variant_n", { n: Number(slot.slice(1)) + 1 });
      return { key: l.key, size: l.blocks.length, label: `${names.get(parent) ?? ""} › ${part}` };
    });
}

function Toolbar({ block, at, ctx }: { block: Block; at: Place; ctx: Ctx }) {
  const { labels, blocks, onChange } = ctx;
  const targets = moveTargets(ctx, block, at);
  const tool = (icon: "up" | "down" | "copy" | "trash" | "bookmark", label: string, run: () => void, off = false) => (
    <Button type="button" size="sm" variant="ghost" className="size-7 p-0" aria-label={lab(labels, label)} title={lab(labels, label)} disabled={off} onClick={run} data-tool={label}>
      <Icon name={icon} />
    </Button>
  );
  const saveSection = ctx.onSaveSection;
  return (
    <div
      // Attached to the top right corner of the selected block's outline.
      className="absolute -right-0.5 bottom-full z-20 flex items-center gap-0.5 rounded-t-md border border-b-0 border-ring bg-card p-0.5 font-sans text-sm text-foreground shadow-sm"
      role="toolbar"
      aria-label={lab(labels, "block_toolbar")}
      data-testid="block-toolbar"
      onClick={(e) => e.stopPropagation()}
    >
      {tool("up", "move_up", () => onChange(moveBlock(blocks, block.id, -1)), !canMove(blocks, block.id, -1))}
      {tool("down", "move_down", () => onChange(moveBlock(blocks, block.id, 1)), !canMove(blocks, block.id, 1))}
      {targets.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" variant="ghost" className="size-7 p-0" aria-label={lab(labels, "move_to")} title={lab(labels, "move_to")} data-testid="move-to">
              <Icon name="move" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="admin-theme" align="end">
            <DropdownMenuLabel>{lab(labels, "move_to")}</DropdownMenuLabel>
            {targets.map((t) => (
              <DropdownMenuItem key={t.key} onSelect={() => onChange(moveBlockTo(blocks, block.id, { list: t.key, index: t.size }), { select: block.id })}>
                {t.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {tool("copy", "duplicate", () => {
        const { blocks: next, copyId } = duplicateBlock(blocks, block.id);
        onChange(next, { select: copyId });
      })}
      {saveSection && block.type !== "dynamic" ? tool("bookmark", "save_section", () => saveSection(block)) : null}
      {tool("trash", "remove", () => onChange(removeBlock(blocks, block.id), { select: null }))}
    </div>
  );
}

/** The button of a button block or of a card, with its text typed in place. */
function Pill({ value, onChange, primary, ctx, align = "center" }: { value: string; onChange: (v: string) => void; primary: boolean; ctx: Ctx; align?: "left" | "center" | "right" }) {
  const { paper } = ctx;
  return (
    <div style={{ textAlign: align }}>
      <span className="inline-block max-w-full px-[30px] py-[14px] font-semibold" style={{ borderRadius: paper.buttonRadius, ...(primary ? { background: paper.button, color: paper.buttonText } : { background: paper.surface, color: paper.text, border: `2px solid ${paper.text}` }) }}>
        <InlineText value={value} onChange={onChange} label={lab(ctx.labels, "field_label")} placeholder={lab(ctx.labels, "button_placeholder")} disabled={ctx.disabled} className="inline-block" />
      </span>
    </div>
  );
}

/** A product, event or webinar block as the card the email shows: title, date or price, button; the artwork is a thumbnail for the editor. */
/** A block that points at nothing the email can show: nothing chosen yet, gone, or still loading. */
function CardEmpty({ block, ctx }: { block: Extract<Block, { type: "product" | "event" | "webinar" | "promotion" }>; ctx: Ctx }) {
  const { labels } = ctx;
  const ref = contentRef(block)!;
  const card = ref.id === PLACEHOLDER_ID ? null : ctx.cards[cardKey(ref.kind, ref.id)];
  return (
    <div className="grid gap-1 rounded-md border border-dashed p-4 text-center font-sans text-sm" style={muted} data-testid="content-card-empty">
      <span className="font-semibold">{lab(labels, `type_${block.type}`)}</span>
      <span>{lab(labels, ref.id === PLACEHOLDER_ID ? "card_choose" : card === null ? "card_missing" : "content_loading")}</span>
    </div>
  );
}

/** An `upcoming` block as the email shows it today: one row per item (title, date, the block's button). With nothing to list the email leaves it out, and the canvas says so. */
function UpcomingList({ block, onCta, ctx }: { block: UpcomingBlock; onCta: (v: string) => void; ctx: Ctx }) {
  const { labels, locale } = ctx;
  const rows = ctx.lists?.[upcomingKey(locale, block)];
  const rule = lab(labels, "upcoming_summary", { count: block.count, kind: lab(labels, `upcoming_kind_${block.kind}`) });
  if (!rows?.length) {
    return (
      <div className="grid gap-1 rounded-md border border-dashed p-4 text-center font-sans text-sm" style={muted} data-testid="upcoming-empty">
        <span className="font-semibold">{rule}</span>
        <span>{lab(labels, rows === undefined ? "content_loading" : rows === null ? "content_error" : "upcoming_empty")}</span>
      </div>
    );
  }
  return (
    <div className="grid" data-testid="upcoming-list">
      <p className="pb-1 font-sans text-xs" style={{ color: muted.color }}>
        {rule} · {lab(labels, "upcoming_live")}
      </p>
      {rows.slice(0, block.count).map((row, i) => {
        const p = dateParts(row.startsAt, locale);
        return (
          <div key={row.id} data-upcoming-id={row.id} className="flex gap-3 py-3.5" style={i ? { borderTop: `1px solid ${ctx.paper.border}` } : undefined}>
            <div className="w-[52px] shrink-0 rounded-[10px] py-1.5 text-center" style={{ border: `1px solid ${ctx.paper.border}` }}>
              <div className="text-[11px] leading-tight font-bold tracking-[0.06em] uppercase" style={{ color: ctx.paper.link }}>
                {p.month}
              </div>
              <div className="text-xl leading-tight font-bold">{p.day}</div>
            </div>
            <div className="min-w-0">
              <p className="font-bold">{row.title}</p>
              <p className="mt-0.5 text-sm" style={{ color: muted.color }}>
                {[`${p.weekday} ${p.time}`, row.location].filter(Boolean).join(" · ")}
              </p>
              {/* The button text is shared by every row: typed once, here on the first. */}
              <p className="mt-1.5 font-bold" style={{ color: ctx.paper.link }}>
                {i === 0 ? <InlineText value={block.ctaLabel} onChange={onCta} label={lab(labels, "field_cta")} placeholder={lab(labels, "button_placeholder")} disabled={ctx.disabled} className="inline-block" /> : block.ctaLabel} →
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A `promotion` block as the email shows it: the line of text (typed in place), the code and its end date. */
function PromotionCode({ block, onText, ctx }: { block: PromotionBlock; onText: (v: string) => void; ctx: Ctx }) {
  const { labels, locale } = ctx;
  const card = block.promotionId === PLACEHOLDER_ID ? null : ctx.cards[cardKey("promotion", block.promotionId)];
  if (!card) return <CardEmpty block={block} ctx={ctx} />;
  return (
    <div className="text-center" data-testid="content-card" data-content-id={card.id}>
      <InlineText value={block.text} onChange={onText} label={lab(labels, "promotion_text")} placeholder={lab(labels, "promotion_text_placeholder")} disabled={ctx.disabled} className="block" />
      <p className="mt-3">
        <strong className="inline-block" style={{ padding: "10px 24px", border: `2px dashed ${FRAME.accent}`, borderRadius: 10, fontSize: 24, lineHeight: 1.2, letterSpacing: "0.12em" }}>
          {card.title}
        </strong>
      </p>
      {card.endsAt ? (
        <p className="mt-3 text-sm" style={{ color: FRAME.footerText }}>
          {lab(labels, "promotion_until", { date: formatDate(promotionLastMoment(card.endsAt), locale, "long") })}
        </p>
      ) : null}
    </div>
  );
}

function Card({ block, ctaLabel, onCta, ctx }: { block: Extract<Block, { type: "product" | "event" | "webinar" }>; ctaLabel: string; onCta: (v: string) => void; ctx: Ctx }) {
  const { labels, locale } = ctx;
  const ref = contentRef(block)!;
  const card = ref.id === PLACEHOLDER_ID ? null : ctx.cards[cardKey(ref.kind, ref.id)];
  if (!card) return <CardEmpty block={block} ctx={ctx} />;
  const fact = block.type === "product" ? (block.showPrice && card.priceCents !== null ? formatMoney(card.priceCents, locale) : "") : card.startsAt ? formatDateTime(card.startsAt, locale, "long") : "";
  const past = block.type === "event" && !!card.startsAt && new Date(card.startsAt).getTime() <= ctx.now;
  // As the email: the artwork of an event or product on top, then name, date or price, and place.
  const image = block.type === "webinar" ? null : card.imageUrl;
  return (
    <div data-testid="content-card" data-content-id={card.id}>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- the artwork of the event or product, from the files route
        <img src={image} alt="" draggable={false} className="mb-3 w-full rounded-xl object-cover" />
      ) : null}
      <p className="font-bold">{card.title}</p>
      {fact ? <p className="mt-1">{fact}</p> : null}
      {block.type === "event" && card.location ? (
        <p className="mt-1" style={{ color: muted.color }}>
          {card.location}
        </p>
      ) : null}
      {past ? (
        <p className="mt-1 font-sans text-sm" style={{ color: "#b4380a" }}>
          {lab(labels, "card_past")}
        </p>
      ) : null}
      <div className="pt-5 pb-1">
        <Pill value={ctaLabel} onChange={onCta} primary ctx={ctx} />
      </div>
    </div>
  );
}

/** How a leaf block looks in the email, editable in place (the live preview below renders the real MJML). */
function Leaf({ block, selected, ctx }: { block: Block; selected: boolean; ctx: Ctx }) {
  const { labels, blocks, onChange, disabled } = ctx;
  const edit = (next: Block, field: string) => onChange(replaceBlock(blocks, block.id, next), { tag: `${block.id}:${field}` });
  switch (block.type) {
    case "heading": {
      const size = block.level === 1 ? 26 : block.level === 2 ? 21 : 18;
      return (
        <InlineText
          value={block.text}
          onChange={(text) => edit({ ...block, text }, "text")}
          label={lab(labels, "field_text")}
          placeholder={lab(labels, "heading_placeholder")}
          disabled={disabled}
          className="block font-medium"
          style={{ fontSize: size, lineHeight: 1.3, color: ctx.paper.heading }}
        />
      );
    }
    case "text": {
      const fallback = <StaticText markdown={block.markdown} empty={lab(labels, "text_placeholder")} />;
      if (!isRoundTripSafe(block.markdown)) {
        return (
          <div data-testid="markdown-only">
            {fallback}
            <p className="mt-1 rounded-sm border border-dashed px-2 py-1 font-sans text-xs" style={muted}>
              {lab(labels, "markdown_only")}
            </p>
          </div>
        );
      }
      return (
        <RichTextBlock
          markdown={block.markdown}
          // A new empty paragraph changes the editor but not the Markdown: not a change of the draft.
          onChange={(markdown) => markdown !== block.markdown && edit({ ...block, markdown }, "markdown")}
          active={selected}
          labels={labels}
          mergeFields={ctx.mergeFields}
          disabled={disabled}
          fallback={fallback}
        />
      );
    }
    case "image":
      return block.fileId === PLACEHOLDER_ID ? (
        <div className="flex h-32 items-center justify-center rounded-md border border-dashed text-sm" style={muted}>
          {lab(labels, "type_image")}
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- an email image, shown as the email shows it
        <img
          src={`/api/public/files/${block.fileId}`}
          alt={block.alt}
          draggable={false}
          className="block h-auto max-w-full"
          // Centred unless the block says otherwise, as `mj-image` is.
          style={{ width: block.width ?? 600, marginLeft: block.align === "left" ? 0 : "auto", marginRight: block.align === "right" ? 0 : "auto" }}
        />
      );
    case "button":
      return <Pill value={block.label} onChange={(label) => edit({ ...block, label }, "label")} primary={block.style === "primary"} ctx={ctx} align={block.align ?? "center"} />;
    case "divider":
      return <div className="h-px" style={{ background: ctx.paper.border }} />;
    case "spacer":
      return <div style={{ height: block.height }} />;
    case "product":
    case "event":
    case "webinar":
      return <Card block={block} ctaLabel={block.ctaLabel} onCta={(ctaLabel) => edit({ ...block, ctaLabel }, "cta")} ctx={ctx} />;
    case "upcoming":
      return <UpcomingList block={block} onCta={(ctaLabel) => edit({ ...block, ctaLabel }, "cta")} ctx={ctx} />;
    case "promotion":
      return <PromotionCode block={block} onText={(text) => edit({ ...block, text }, "text")} ctx={ctx} />;
    default:
      return null;
  }
}

const LEAF_PADDING: Partial<Record<BlockType, string>> = { button: "px-10 py-3", divider: "px-10 py-4", spacer: "px-10", promotion: "px-10 py-3" };
/** Whether a key press happened in a text: its keys edit the text, not the block. */
const editable = (target: EventTarget) => target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null;

function BlockView({ block, at, ctx }: { block: Block; at: Place; ctx: Ctx }) {
  const { labels, selectedId, disabled, blocks, onChange, focusId, dragRef } = ctx;
  const ref = useRef<HTMLDivElement>(null);
  const selected = selectedId === block.id;
  const container = block.type === "columns" || block.type === "dynamic";
  const stacked = block.type === "columns" && block.stackOnMobile && ctx.width === 375;
  // Blocks without text of their own can be dragged by their body; the others by the handle.
  const bodyDrag = !disabled && (block.type === "image" || block.type === "divider" || block.type === "spacer");
  const name = summary(block, ctx);
  /** Hovered or selected: the toolbar shows and the handle stands out. */
  const active = !disabled && (selected || ctx.hoverId === block.id);

  useEffect(() => {
    if (focusId !== block.id) return;
    // After the editors of a new block have mounted: the caret goes into its text, else onto the block.
    const timer = setTimeout(() => {
      const el = ref.current;
      (el?.querySelector<HTMLElement>('[contenteditable]:not([contenteditable="false"])') ?? el)?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [focusId, block.id]);

  function startDrag(e: DragEvent<HTMLElement>) {
    e.stopPropagation();
    e.dataTransfer.setData(BEAM_DRAG, block.id);
    e.dataTransfer.effectAllowed = "move";
    if (ref.current) e.dataTransfer.setDragImage(ref.current, 24, 16);
    dragRef.current = { from: "canvas", id: block.id, type: block.type };
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (disabled || editable(e.target)) return;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      e.stopPropagation();
      const next = moveBlock(blocks, block.id, e.key === "ArrowUp" ? -1 : 1);
      if (next !== blocks) onChange(next);
    } else if (e.target === e.currentTarget && (e.key === "Delete" || e.key === "Backspace")) {
      e.preventDefault();
      onChange(removeBlock(blocks, block.id), { select: null });
    }
  }
  const select = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    if (!selected) ctx.onSelect(block.id);
  };

  return (
    <div
      ref={ref}
      role="group"
      aria-label={`${lab(labels, `type_${block.type}`)}${name ? `: ${name}` : ""}`}
      aria-current={selected || undefined}
      aria-keyshortcuts={disabled ? undefined : "Alt+ArrowUp Alt+ArrowDown"}
      tabIndex={0}
      data-testid={`canvas-block-${block.type}`}
      data-block-id={block.id}
      draggable={bodyDrag || undefined}
      onDragStart={bodyDrag ? startDrag : undefined}
      onFocus={select}
      onClick={select}
      onMouseOver={(e) => {
        e.stopPropagation();
        if (ctx.hoverId !== block.id) ctx.setHover(block.id);
      }}
      onKeyDown={onKeyDown}
      className={cn(
        "relative rounded-xs -outline-offset-1",
        // Gold marks the block under the pointer (one pixel) and the selected one (two).
        selected ? "z-10 outline-2 outline-ring" : active ? "outline-1 outline-ring" : "",
        bodyDrag && "cursor-grab active:cursor-grabbing",
      )}
    >
      {container ? (
        // A section's background and spacing sit on the section itself.
        <div style={lookStyle(block)} data-look="">
          <div className="flex items-center gap-2 pt-2 pr-3 pb-1 pl-8 font-sans text-xs" style={{ color: muted.color }}>
            <Badge variant="secondary">{lab(labels, `type_${block.type}`)}</Badge>
            {name}
          </div>
          <div className={cn("gap-2 px-2 pb-2", block.type === "columns" && !stacked ? "flex" : "grid")}>
            {listsOf(block).map((nested, i) => (
              <div
                key={nested.key}
                className={cn("min-w-0 rounded-xs border border-dashed p-1", block.type === "dynamic" && "bg-muted/20")}
                style={{ borderColor: muted.borderColor, ...(block.type === "columns" && !stacked ? { flexBasis: `${block.columns[i]?.width ?? 50}%` } : {}) }}
              >
                <div className="px-1 pb-1 font-sans text-[10px] tracking-wide uppercase" style={{ color: muted.color }}>
                  {block.type === "columns"
                    ? lab(labels, "column_n", { n: i + 1 })
                    : i < block.variants.length
                      ? `${lab(labels, "variant_n", { n: i + 1 })} · ${conditionText(block.variants[i]!.when, labels)}`
                      : lab(labels, "fallback")}
                </div>
                <BlockList list={nested.key} blocks={nested.blocks} ctx={ctx} />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className={LEAF_PADDING[block.type] ?? "px-10 py-2"} style={lookStyle(block)} data-look="">
          <Leaf block={block} selected={selected} ctx={ctx} />
        </div>
      )}
      {ctx.warnedIds.has(block.id) ? (
        <Badge variant="destructive" className="absolute top-1 right-1 font-sans">
          {lab(labels, "warning")}
        </Badge>
      ) : null}
      {disabled ? null : (
        // The drag handle, in the block's left margin: shown while the block is hovered or selected.
        <span
          role="img"
          aria-label={lab(labels, "drag_handle")}
          title={lab(labels, "drag_handle")}
          draggable
          onDragStart={startDrag}
          data-testid="drag-handle"
          className={cn(
            "absolute left-1.5 flex h-6 w-5 cursor-grab items-center justify-center rounded-sm border bg-card font-sans text-foreground shadow-xs transition-opacity hover:opacity-100 active:cursor-grabbing",
            // Beside the first line of a block; in the middle of a thin one.
            block.type === "divider" || block.type === "spacer" ? "top-1/2 -translate-y-1/2" : "top-2",
            active ? "opacity-100" : "opacity-0 focus-visible:opacity-100",
          )}
        >
          <Icon name="grip" />
        </span>
      )}
      {selected && !disabled ? <Toolbar block={block} at={at} ctx={ctx} /> : null}
    </div>
  );
}

/**
 * The visual canvas: the open locale's blocks on the email's paper at desktop or mobile width.
 * Click in a text to type; drag from the palette, the BEAM content library or a block's handle to
 * any place; or use "+" and the block toolbar.
 */
export function BlockCanvas(props: BlockCanvasProps) {
  const { blocks, labels, disabled, dragRef, onChange } = props;
  const [hoverId, setHover] = useState<string | null>(null);
  const [drop, setDrop] = useState<Place | null>(null);
  const [now] = useState(() => Date.now());
  const paper = useRef<HTMLDivElement>(null);

  // A drag that ends anywhere (dropped elsewhere, or cancelled) leaves no insertion line and no payload behind.
  useEffect(() => {
    const clear = () => {
      setDrop(null);
      dragRef.current = null;
    };
    window.addEventListener("dragend", clear);
    return () => window.removeEventListener("dragend", clear);
  }, [dragRef]);

  const added = (block: Block, at: Place) => {
    const next = insertBlock(blocks, at, block);
    if (next !== blocks) onChange(next, { select: block.id, focus: true });
  };
  const paperLook = props.paper ?? DEFAULT_PAPER;
  const width = props.width ?? 600;
  const mobile = width === 375;
  const ctx: Ctx = {
    ...props,
    paper: paperLook,
    hoverId,
    setHover,
    drop,
    now,
    insert: (type, at) => added(newBlock(type, props.locale), at),
    over: (e, list, container) => {
      const drag = dragRef.current;
      if (disabled || !drag || !e.dataTransfer.types.includes(BEAM_DRAG)) return;
      // A list that may not hold the block lets the event rise to the list around it.
      if (!allowedIn(listKind(list), dragType(drag)) || (drag.from === "canvas" && list.startsWith(`${drag.id}:`))) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = drag.from === "canvas" ? "move" : "copy";
      const items = Array.from(container.querySelectorAll<HTMLElement>(":scope > [data-block-id]"));
      const before = items.findIndex((el) => {
        const box = el.getBoundingClientRect();
        return e.clientY < box.top + box.height / 2;
      });
      const index = before === -1 ? items.length : before;
      // Next to itself a block would not move: no line.
      const from = drag.from === "canvas" ? locate(blocks, drag.id) : null;
      const next = from && from.list === list && (index === from.index || index === from.index + 1) ? null : { list, index };
      setDrop((d) => (d?.list === next?.list && d?.index === next?.index ? d : next));
    },
  };

  return (
    <div
      className="px-4 pb-16"
      data-testid="email-canvas"
      onClick={() => props.onSelect(null)}
      onMouseLeave={() => setHover(null)}
      onDragOver={(e) => {
        const root = paper.current?.querySelector<HTMLElement>(`[data-list="${ROOT}"]`);
        if (root) ctx.over(e, ROOT, root);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
      }}
      onDrop={(e) => {
        const drag = dragRef.current;
        if (!drag || !e.dataTransfer.types.includes(BEAM_DRAG)) return;
        e.preventDefault();
        dragRef.current = null;
        setDrop(null);
        if (!drop) return;
        if (drag.from === "canvas") {
          const next = moveBlockTo(blocks, drag.id, drop);
          if (next !== blocks) onChange(next, { select: drag.id });
        } else added(drag.from === "palette" ? newBlock(drag.type, props.locale) : drag.from === "section" ? drag.block : newContentBlock(drag.item.kind, drag.item.id, props.locale), drop);
      }}
    >
      {/* The email as a mail client shows it: the page background, BEAM's header, the content, the legal footer. */}
      <div
        className="mx-auto rounded-xl shadow-[0_1px_2px_rgb(0_0_0/0.06),0_8px_24px_-12px_rgb(0_0_0/0.18)]"
        style={{ width: mobile ? width : width + 64, maxWidth: "100%", background: paperLook.background, padding: mobile ? "24px 0 8px" : "32px 32px 8px", fontFamily: paperLook.font }}
        data-testid="email-sheet"
      >
        <div className="mx-auto" style={{ width, maxWidth: "100%" }}>
          <div role="img" aria-label={lab(labels, "frame_header")} title={lab(labels, "frame_header")} style={{ background: FRAME.header, borderRadius: "16px 16px 0 0", padding: "30px 24px 26px" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the logo of the compiled email, from this app's public folder */}
            <img src={FRAME.logo} alt="" draggable={false} className="mx-auto block h-auto" style={{ width: 220, maxWidth: "100%" }} />
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- the gold line under the header of the compiled email */}
          <img src={FRAME.goldLine} alt="" draggable={false} className="block w-full" style={{ height: 4 }} />
          <div
            ref={paper}
            style={{ width, maxWidth: "100%", background: paperLook.surface, color: paperLook.text, fontFamily: paperLook.font, fontSize: 16, lineHeight: 1.5, padding: "20px 0 24px", borderRadius: "0 0 16px 16px", ["--email-link" as string]: paperLook.link }}
            role="group"
            aria-label={lab(labels, "canvas")}
            onClick={(e) => e.stopPropagation()}
          >
            <BlockList list={ROOT} blocks={blocks} ctx={ctx} />
          </div>
          <div inert className="px-8 pt-7 pb-6 text-center select-none" style={{ color: FRAME.footerText, fontSize: 12, lineHeight: "18px" }} data-testid="email-frame-footer" title={lab(labels, "frame_footer")}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the footer logo of the compiled email */}
            <img src={FRAME.footerLogo} alt="" draggable={false} className="mx-auto mb-3.5 block h-auto" style={{ width: 88 }} />
            {props.footerHtml ? (
              // Built on the server by `buildFooter` (every value escaped): the footer the email will carry.
              <div dangerouslySetInnerHTML={{ __html: props.footerHtml }} />
            ) : (
              <p>{lab(labels, "frame_footer")}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
