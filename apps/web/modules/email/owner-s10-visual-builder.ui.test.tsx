/**
 * Owner's review, section 10 (visual email builder): the canvas draws the blocks as the email
 * shows them (heading, text with Markdown, button, nested columns), keeps one `data-block-id`
 * element per block in document order, gives the selected block its toolbar (drag handle, move,
 * duplicate, delete) and every place a "+", stacks columns at mobile width, and draws product,
 * event and webinar blocks as the card of the item they point at.
 */
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Block } from "@beam/core/email";
import { formatDateTime } from "@beam/core/i18n";
import { BlockCanvas, paperOf, type BlockCanvasProps } from "./ui/editor/BlockCanvas";
import { PLACEHOLDER_ID } from "./ui/editor/doc-ops";
import type { ContentItem, DragPayload } from "./ui/editor/shared";

const blocks: Block[] = [
  { id: "aaaaaaaaaa", type: "heading", level: 1, text: "Hello" },
  { id: "bbbbbbbbbb", type: "text", markdown: "Hi **{{first_name|friend}}**\n- one" },
  { id: "cccccccccc", type: "button", label: "Book now", href: "https://beam.be", style: "primary" },
  {
    id: "dddddddddd",
    type: "columns",
    stackOnMobile: true,
    columns: [
      { width: 50, blocks: [{ id: "eeeeeeeeee", type: "divider" }] },
      { width: 50, blocks: [{ id: "ffffffffff", type: "spacer", height: 24 }] },
    ],
  },
];

const render = (props: Partial<BlockCanvasProps> = {}) =>
  renderToStaticMarkup(
    createElement(BlockCanvas, {
      blocks,
      selectedId: "cccccccccc",
      onSelect: () => undefined,
      onChange: () => undefined,
      dragRef: createRef<DragPayload | null>(),
      cards: {},
      locale: "en",
      mergeFields: [],
      warnedIds: new Set(["bbbbbbbbbb"]),
      labels: {},
      width: 600,
      ...props,
    }),
  );

describe("visual email canvas", () => {
  it("draws the blocks as the email looks, one element per block in document order", () => {
    const out = render();
    expect([...out.matchAll(/data-block-id="(\w+)"/g)].map((m) => m[1])).toEqual(["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd", "eeeeeeeeee", "ffffffffff"]);
    expect(out).toContain("font-size:26px");
    expect(out).toContain("<strong>{{first_name|friend}}</strong>");
    expect(out).toContain("<li><p>one</p></li>");
    expect(out).toContain("Book now");
    expect(out).toContain("width:600px");
    expect(out).toContain('data-testid="canvas-drop-end"');
    // Heading and button text are typed in place.
    expect(out.match(/role="textbox"/g)).toHaveLength(2);
    // Around the blocks, the frame of every BEAM email: the logo header, the gold line and the footer (not editable).
    expect(out).toContain('src="/brand/email/logo-header.png"');
    expect(out).toContain('src="/brand/email/gold-line.png"');
    expect(out).toMatch(/<div inert=""[^>]*data-testid="email-frame-footer"/);
  });

  it("draws the email with its theme and each block with its own look, as the compiled email has them", () => {
    const styled: Block[] = [
      { id: "aaaaaaaaaa", type: "heading", level: 1, text: "Hello", align: "center", spaceAbove: "l", background: "#fffaef" },
      { id: "bbbbbbbbbb", type: "button", label: "Book now", href: "https://beam.be", style: "primary", align: "left", spaceBelow: "none" },
      { id: "cccccccccc", type: "columns", stackOnMobile: true, background: "#f4ead3", spaceAbove: "m", columns: [{ width: 50, blocks: [] }, { width: 50, blocks: [] }] },
    ];
    const out = render({ blocks: styled, selectedId: null, paper: paperOf({ pageBackground: "#212842", contentBackground: "#fffaef", heading: "#8a5a14", button: "#212842", buttonText: "#fffaef", buttonShape: "pill", font: "georgia" }) });
    // The theme: page and content background, heading colour, the button and the font.
    expect(out).toMatch(/style="width:664px;max-width:100%;background:#212842;[^"]*font-family:Georgia[^"]*" data-testid="email-sheet"/);
    expect(out).toMatch(/style="width:600px;max-width:100%;background:#fffaef;/);
    expect(out).toContain("color:#8a5a14");
    expect(out).toContain("border-radius:999px;background:#212842;color:#fffaef");
    // The blocks' own look: space, background and alignment on the block; a section's on the section.
    expect(out).toContain('style="padding-top:32px;background:#fffaef;text-align:center" data-look=""');
    expect(out).toContain('style="padding-bottom:0;text-align:left" data-look=""');
    expect(out).toContain('<div style="text-align:left">');
    expect(out).toContain('style="padding-top:16px;background:#f4ead3" data-look=""');
  });

  it("gives the selected block its toolbar and every place a +", () => {
    const out = render();
    expect(out.match(/data-testid="block-toolbar"/g)).toHaveLength(1);
    for (const name of ["move_up", "move_down", "duplicate", "remove"]) expect(out).toContain(`aria-label="${name}"`);
    // Every block has its drag handle, selected or not.
    expect(out.match(/data-testid="drag-handle"/g)).toHaveLength(6);
    expect(out.match(/aria-label="drag_handle"/g)).toHaveLength(6);
    // The button is neither first nor last: it can move both ways.
    expect(out).not.toMatch(/aria-label="move_(up|down)"[^>]*disabled/);
    // Four top-level blocks and the end, and in each column a block and its end.
    expect(out.match(/data-testid="insert-here"/g)).toHaveLength(9);
    // The first block cannot move up; no toolbar, + or editable text when the editor is locked.
    expect(render({ selectedId: "aaaaaaaaaa" })).toMatch(/aria-label="move_up"[^>]*disabled/);
    const locked = render({ disabled: true });
    expect(locked).not.toContain("block-toolbar");
    expect(locked).not.toContain("insert-here");
    expect(locked).not.toContain('contentEditable="plaintext-only"');
  });

  it("stacks columns at mobile width", () => {
    expect(render()).toContain("flex-basis:50%");
    const mobile = render({ width: 375 });
    expect(mobile).toContain("width:375px");
    expect(mobile).not.toContain("flex-basis:50%");
  });

  it("draws product, event and webinar blocks as the card of what they point at", () => {
    const id = (n: number) => `${n}`.repeat(8) + "-1111-4111-8111-111111111111";
    const item = (over: Partial<ContentItem> & Pick<ContentItem, "kind" | "id" | "title">): ContentItem => ({ group: "events", startsAt: null, priceCents: null, imageUrl: null, ...over });
    const cardBlocks: Block[] = [
      { id: "aaaaaaaaaa", type: "product", productId: id(1), showPrice: true, ctaLabel: "Buy" },
      { id: "bbbbbbbbbb", type: "product", productId: id(1), showPrice: false, ctaLabel: "Buy" },
      { id: "cccccccccc", type: "event", sessionId: id(2), ctaLabel: "Book" },
      { id: "dddddddddd", type: "event", sessionId: id(3), ctaLabel: "Book" },
      { id: "eeeeeeeeee", type: "webinar", webinarId: id(4), ctaLabel: "Join" },
      { id: "ffffffffff", type: "webinar", webinarId: id(5), ctaLabel: "Join" },
      { id: "gggggggggg", type: "event", sessionId: id(6), ctaLabel: "Book" },
      { id: "hhhhhhhhhh", type: "product", productId: PLACEHOLDER_ID, showPrice: true, ctaLabel: "" },
    ];
    const cards = {
      [`product:${id(1)}`]: item({ kind: "product", id: id(1), title: "Five day sessions", priceCents: 22000, imageUrl: "/api/public/files/x" }),
      [`event:${id(2)}`]: item({ kind: "event", id: id(2), title: "Sound concert", startsAt: "2099-05-01T18:00:00.000Z" }),
      [`event:${id(3)}`]: item({ kind: "event", id: id(3), title: "Last year's lecture", startsAt: "2020-05-01T18:00:00.000Z" }),
      [`webinar:${id(4)}`]: item({ kind: "webinar", id: id(4), title: "Sleep better" }),
      [`webinar:${id(5)}`]: null,
    };
    const out = render({ blocks: cardBlocks, cards, selectedId: null });
    expect(out.match(/data-testid="content-card"/g)).toHaveLength(5);
    expect(out).toContain("Five day sessions");
    // The price shows once: the second product block hides it.
    expect(out.match(/€220\.00/g)).toHaveLength(1);
    expect(out).toContain('src="/api/public/files/x"');
    expect(out).toContain("Sound concert");
    expect(out).toContain(formatDateTime("2099-05-01T18:00:00.000Z", "en", "long"));
    expect(out.match(/card_past/g)).toHaveLength(1);
    expect(out).toContain("Sleep better");
    // No card: gone (null), still loading (not asked yet) or nothing chosen.
    expect(out.match(/data-testid="content-card-empty"/g)).toHaveLength(3);
    for (const note of ["card_missing", "content_loading", "card_choose"]) expect(out).toContain(note);
    // Never the bare id as the card's text.
    expect(out).not.toContain(`>${id(1)}<`);
  });

  it("keeps a text the visual editor cannot hold as Markdown, with a note", () => {
    const out = render({ blocks: [{ id: "aaaaaaaaaa", type: "text", markdown: 'b*******"x' }], selectedId: null });
    expect(out).toContain('data-testid="markdown-only"');
    expect(out).toContain("markdown_only");
  });
});
