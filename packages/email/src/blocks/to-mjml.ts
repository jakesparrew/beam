/**
 * Block document -> MJML body markup (email spec rules 16-22).
 *
 * Consecutive leaf blocks share one `mj-section` / `mj-column`; a `columns` block is its own
 * section with one `mj-column` per column (stacked on mobile unless `stackOnMobile` is false,
 * which wraps them in `mj-group`); a `dynamic` block expands to the blocks of the variant chosen
 * by the `VariantChoice` (the compiler renders one MJML document per variant path). Text is
 * escaped with tokens kept raw, so `personalise()` fills them after compilation. Product, event
 * and webinar blocks use the cards resolved once per compile; an inactive or unknown card renders
 * nothing and adds a warning (rule 19).
 *
 * An `upcoming` block renders the rows the resolver found for it (`ResolvedCards.upcoming`, by
 * block id) as event cards, and a `promotion` block the code of an active promotion
 * (`ResolvedCards.promotions`); with no rows, or no active promotion, they render nothing and add
 * a warning, like the cards.
 *
 * R2 (email-P8): an `event` block with `showLeadWindow` renders, for a reader who is not a lead,
 * "Opens for you on <date time>" and a link to the event instead of the booking button while the
 * card carries `opensForCustomersAt` (booking `getSessionCards`, scenario 3). Which reader the
 * markup is for is the `LEAD_WINDOW_KEY` entry of the `VariantChoice`: `0` is the lead view,
 * `fallback` (or absent) everyone else.
 */
import { promotionLastMoment, SPACE_SCALE, type Block, type BlockAlign, type BlockStyle, type ButtonBlock, type ColumnsBlock, type EventBlock, type LeafBlock, type UpcomingKind, type WebinarBlock } from "@beam/core/email";
import { dateParts, formatDate, formatDateTime, formatMoney, t, URL_SEGMENT, type Locale } from "@beam/core/i18n";
import { BRAND, type Brand } from "../layout/brand";
import type { Warning } from "./a11y";
import { escapeKeepingTokens, markdownToHtml } from "./markdown";

/** Commerce's product card at send time (`commerce.getProductCards`). */
export type ProductCard = { id: string; name: string; sku: string; priceCents: number | null; active: boolean; imageUrl?: string | null };
/**
 * Booking's session card (`booking.getSessionCards`) with site's event page URL.
 * `opensForCustomersAt` (R2): set while the session is a Lead Magnet in its lead window with no
 * general seat left; null or absent otherwise.
 */
export type EventCard = { id: string; title: string; startsAt: Date | string; url: string; active: boolean; opensForCustomersAt?: Date | string | null; imageFileId?: string | null; location?: string | null };
/** Webinar's card (`webinar.getWebinarCards`, R2); unknown, draft, cancelled and archived webinars have no card. */
export type WebinarCard = { id: string; title: string; startsAt: Date | string | null; landingUrl: string };
/** One row of an `upcoming` block: what is coming, when, and where its button leads (the event page, the booking page or the webinar's landing page). */
export type UpcomingItem = { id: string; title: string; startsAt: Date | string; url: string; location?: string | null };
/** An active commerce promotion with a code (`commerce.listPromotionOptions`); a promotion that is not active has no card. */
export type PromotionCard = { id: string; code: string; endsAt: Date | string | null };
/** The rule of one `upcoming` block, by block id: the resolver answers with that block's rows. */
export type UpcomingRef = { blockId: string; kind: UpcomingKind; count: number; withinDays?: number };
/** Cards keyed by product id, session id and webinar id; the rows of `upcoming` blocks by block id; promotions by promotion id. */
export type ResolvedCards = {
  products: Readonly<Record<string, ProductCard>>;
  events: Readonly<Record<string, EventCard>>;
  webinars?: Readonly<Record<string, WebinarCard>>;
  upcoming?: Readonly<Record<string, readonly UpcomingItem[]>>;
  promotions?: Readonly<Record<string, PromotionCard>>;
};
export type CardRefs = { productIds: string[]; sessionIds: string[]; webinarIds: string[]; upcoming: UpcomingRef[]; promotionIds: string[] };
export type ResolveCards = (refs: CardRefs) => Promise<ResolvedCards> | ResolvedCards;
/** `webinar.getWebinarCards(tx, ids, locale)` bound to a transaction (R2). */
export type ResolveWebinars = (ids: string[], locale: Locale) => Promise<readonly WebinarCard[]> | readonly WebinarCard[];

/** For each top-level dynamic block id, the chosen variant index or `fallback`; `LEAD_WINDOW_KEY` picks the lead-window view. */
export type VariantChoice = Readonly<Record<string, number | "fallback">>;

/**
 * The `VariantChoice` key of the lead-window view (R2). It is not a block id (block ids have 10
 * characters), so it never collides with a dynamic block.
 */
export const LEAD_WINDOW_KEY = "lead_window";

export const EMPTY_CARDS: ResolvedCards = { products: {}, events: {}, webinars: {} };


/** Absolute public image URL of a `files` row (rule 22). */
export const IMAGE_BASE_URL = "https://beam.be/api/public/files/";
/** Commerce's portal product page (rule 19). */
export const SHOP_BASE_URL = "https://beam.be";

export type ToMjmlContext = {
  locale: Locale;
  brand?: Brand;
  cards?: ResolvedCards;
  choice?: VariantChoice;
  imageBaseUrl?: string;
  /** Collects card and render warnings. */
  warnings?: Warning[];
};

const attr = (value: string | number): string => escapeKeepingTokens(String(value));

/** Whether `choice` is the lead view of lead-window event blocks (R2). */
export function isLeadView(choice: VariantChoice | undefined): boolean {
  return choice?.[LEAD_WINDOW_KEY] === 0;
}

/**
 * The "Opens for you on" moment a reader sees for an event block (R2, scenario 3): the card's
 * `opensForCustomersAt` when the block shows the lead window and the reader is not a lead; null
 * means the reader gets the booking button.
 */
export function leadWindowOpensAt(block: EventBlock, card: EventCard, choice: VariantChoice | undefined): Date | string | null {
  if (!block.showLeadWindow || !card.opensForCustomersAt || isLeadView(choice)) return null;
  return card.opensForCustomersAt;
}

/** The webinar card of a block, or null when the webinar is unknown or not public. */
export function webinarCardOf(block: WebinarBlock, cards: ResolvedCards): WebinarCard | null {
  return cards.webinars?.[block.webinarId] ?? null;
}

/** "Opens for you on <date time>" in the reader's locale (booking's portal format: full date, short time, Brussels). */
export function opensForYouText(opensAt: Date | string, locale: Locale): string {
  return t(locale, "email.blocks.event_opens_for_you", { date: formatDateTime(opensAt, locale, "full") });
}

/** "Valid until <date>" in the reader's locale (the Brussels day the promotion ends). */
export function promotionUntilText(endsAt: Date | string, locale: Locale): string {
  return t(locale, "email.blocks.promotion_valid_until", { date: formatDate(promotionLastMoment(endsAt), locale, "long") });
}

type LeafCtx = { locale: Locale; brand: Brand; cards: ResolvedCards; imageBaseUrl: string; choice: VariantChoice; warnings?: Warning[] };

/**
 * The MJML attributes of a block's own look (alignment, space above and below, background).
 * Nothing for a block without options, so its markup is what it was before they existed. A card
 * is two elements: the first takes the space above, the last the space below.
 */
function look(block: BlockStyle & { align?: BlockAlign }, part: "whole" | "first" | "last" = "whole"): string {
  let out = "";
  if (block.align) out += ` align="${block.align}"`;
  if (block.spaceAbove && part !== "last") out += ` padding-top="${SPACE_SCALE[block.spaceAbove]}px"`;
  if (block.spaceBelow && part !== "first") out += ` padding-bottom="${SPACE_SCALE[block.spaceBelow]}px"`;
  if (block.background) out += ` container-background-color="${block.background}"`;
  return out;
}

function headingMjml(level: 1 | 2 | 3, text: string, brand: Brand, extra = ""): string {
  const size = level === 1 ? 26 : level === 2 ? 21 : 18;
  return `<mj-text padding="8px 40px"${extra}><h${level} style="margin:0;color:${brand.heading ?? brand.text};font-family:${brand.headingFont};font-size:${size}px;line-height:1.3;font-weight:500">${escapeKeepingTokens(text)}</h${level}></mj-text>`;
}

function buttonMjml(label: string, href: string, style: ButtonBlock["style"], brand: Brand, extra = ""): string {
  const colours =
    style === "primary"
      ? `background-color="${brand.button}" color="${brand.buttonText}"`
      : `background-color="${brand.surface}" color="${brand.text}" border="2px solid ${brand.text}"`;
  return `<mj-button href="${attr(href)}" ${colours} font-size="${brand.bodySize}px" font-weight="600" border-radius="${brand.buttonRadius ?? 15}px" inner-padding="14px 30px" padding="12px 40px"${extra}>${escapeKeepingTokens(label)}</mj-button>`;
}

/** The artwork on top of a card, rounded; nothing without one. */
function cardImage(src: string | null | undefined, extra: string): string {
  return src ? `<mj-image src="${attr(src)}" alt="" border-radius="12px" padding="8px 40px 4px"${extra} />` : "";
}

function leafMjml(block: LeafBlock, ctx: LeafCtx): string {
  const { brand, locale } = ctx;
  switch (block.type) {
    case "heading":
      return headingMjml(block.level, block.text, brand, look(block));
    case "text":
      return `<mj-text padding="8px 40px"${look(block)}>${markdownToHtml(block.markdown, { linkColor: brand.color })}</mj-text>`;
    case "image": {
      const width = block.width ? ` width="${block.width}px"` : "";
      const href = block.href ? ` href="${attr(block.href)}"` : "";
      return `<mj-image src="${attr(ctx.imageBaseUrl + block.fileId)}" alt="${attr(block.alt ?? "")}"${width}${href} padding="8px 40px"${look(block)} />`;
    }
    case "button":
      return buttonMjml(block.label, block.href, block.style, brand, look(block));
    case "divider":
      return `<mj-divider border-color="${brand.border}" border-width="1px" padding="16px 40px"${look(block)} />`;
    case "spacer":
      return `<mj-spacer height="${block.height}px"${look(block)} />`;
    case "product": {
      const card = ctx.cards.products[block.productId];
      if (!card || !card.active) {
        ctx.warnings?.push({ code: "product_unavailable", locale, blockId: block.id, detail: block.productId });
        return "";
      }
      const url = `${SHOP_BASE_URL}/${URL_SEGMENT[locale]}/account/shop/${encodeURIComponent(card.sku)}`;
      const price = block.showPrice && card.priceCents !== null ? `<p style="margin:4px 0 0;color:${brand.text}">${formatMoney(card.priceCents, locale)}</p>` : "";
      const image = cardImage(card.imageUrl, look(block, "first"));
      return [
        image,
        `<mj-text padding="8px 40px"${image ? "" : look(block, "first")}><p style="margin:0;font-weight:700;color:${brand.text}">${escapeKeepingTokens(card.name)}</p>${price}</mj-text>`,
        buttonMjml(block.ctaLabel, url, "primary", brand, look(block, "last")),
      ]
        .filter(Boolean)
        .join("\n");
    }
    case "event": {
      const card = ctx.cards.events[block.sessionId];
      if (!card || !card.active) {
        ctx.warnings?.push({ code: "event_unavailable", locale, blockId: block.id, detail: block.sessionId });
        return "";
      }
      // Without artwork or a place this is the card as it always was (an older newsletter compiles the same).
      const place = card.location ? `<p style="margin:4px 0 0;color:${brand.muted}">${escapeKeepingTokens(card.location)}</p>` : "";
      const head = `<p style="margin:0;font-weight:700;color:${brand.text}">${escapeKeepingTokens(card.title)}</p><p style="margin:4px 0 0;color:${brand.text}">${formatDateTime(card.startsAt, locale, "long")}</p>${place}`;
      const image = cardImage(card.imageFileId ? ctx.imageBaseUrl + card.imageFileId : null, look(block, "first"));
      const top = image ? "" : look(block, "first");
      const opensAt = leadWindowOpensAt(block, card, ctx.choice);
      if (opensAt) {
        const notice = `<p style="margin:8px 0 0;color:${brand.text};font-weight:600">${escapeKeepingTokens(opensForYouText(opensAt, locale))}</p>`;
        return [image, `<mj-text padding="8px 40px"${top}>${head}${notice}</mj-text>`, buttonMjml(t(locale, "email.blocks.event_view"), card.url, "secondary", brand, look(block, "last"))].filter(Boolean).join("\n");
      }
      return [image, `<mj-text padding="8px 40px"${top}>${head}</mj-text>`, buttonMjml(block.ctaLabel, card.url, "primary", brand, look(block, "last"))].filter(Boolean).join("\n");
    }
    case "webinar": {
      const card = webinarCardOf(block, ctx.cards);
      if (!card) {
        ctx.warnings?.push({ code: "webinar_unavailable", locale, blockId: block.id, detail: block.webinarId });
        return "";
      }
      const when = card.startsAt ? `<p style="margin:4px 0 0;color:${brand.text}">${formatDateTime(card.startsAt, locale, "long")}</p>` : "";
      return [
        `<mj-text padding="8px 40px"${look(block, "first")}><p style="margin:0;font-weight:700;color:${brand.text}">${escapeKeepingTokens(card.title)}</p>${when}</mj-text>`,
        buttonMjml(block.ctaLabel, card.landingUrl, "primary", brand, look(block, "last")),
      ].join("\n");
    }
    case "upcoming": {
      const rows = (ctx.cards.upcoming?.[block.id] ?? []).slice(0, block.count);
      if (!rows.length) {
        ctx.warnings?.push({ code: "upcoming_empty", locale, blockId: block.id, detail: block.kind });
        return "";
      }
      // One compact agenda: a date chip, then the title, weekday, time and place, and the block's button text as a link.
      const line = `border-top:1px solid ${brand.border}`;
      const items = rows
        .map((row, i) => {
          const p = dateParts(row.startsAt, locale);
          const border = i === 0 ? "" : line;
          const where = [`${p.weekday} ${p.time}`, row.location].filter(Boolean).join(" · ");
          return `<tr><td width="60" style="padding:14px 12px 14px 0;vertical-align:top;${border}"><div style="width:52px;border:1px solid ${brand.border};border-radius:10px;text-align:center;padding:6px 0"><div style="font-size:11px;line-height:1.2;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${brand.color}">${escapeKeepingTokens(p.month)}</div><div style="font-size:20px;line-height:1.2;font-weight:700;color:${brand.text}">${escapeKeepingTokens(p.day)}</div></div></td><td style="padding:14px 0;vertical-align:top;${border}"><a href="${attr(row.url)}" style="color:${brand.text};font-weight:700;text-decoration:none">${escapeKeepingTokens(row.title)}</a><div style="margin-top:2px;color:${brand.muted};font-size:14px">${escapeKeepingTokens(where)}</div><div style="margin-top:6px"><a href="${attr(row.url)}" style="color:${brand.color};font-weight:700;text-decoration:none">${escapeKeepingTokens(block.ctaLabel)} &rarr;</a></div></td></tr>`;
        })
        .join("");
      return `<mj-text padding="8px 40px"${look(block)}><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${items}</table></mj-text>`;
    }
    case "promotion": {
      const card = ctx.cards.promotions?.[block.promotionId];
      if (!card) {
        ctx.warnings?.push({ code: "promotion_unavailable", locale, blockId: block.id, detail: block.promotionId });
        return "";
      }
      // The code stands on a line of its own, so it still reads where styles are ignored.
      const until = card.endsAt ? `<p style="margin:12px 0 0;color:${brand.muted};font-size:14px">${escapeKeepingTokens(promotionUntilText(card.endsAt, locale))}</p>` : "";
      return `<mj-text padding="12px 40px" align="center"${look(block)}><p style="margin:0;color:${brand.text}">${escapeKeepingTokens(block.text)}</p><p style="margin:12px 0 0"><strong style="display:inline-block;padding:10px 24px;border:2px dashed ${brand.accent};border-radius:10px;color:${brand.text};font-size:24px;line-height:1.2;font-weight:700;letter-spacing:0.12em">${escapeKeepingTokens(card.code)}</strong></p>${until}</mj-text>`;
    }
  }
}

function sectionOf(content: string, brand: Brand): string {
  return `<mj-section background-color="${brand.surface}" padding="0"><mj-column>\n${content}\n</mj-column></mj-section>`;
}

function columnsMjml(block: ColumnsBlock, ctx: Parameters<typeof leafMjml>[1]): string {
  const cols = block.columns
    .map((c) => {
      const inner = c.blocks.map((b) => leafMjml(b, ctx)).filter(Boolean).join("\n");
      // mj-column needs at least one child under strict validation.
      return `<mj-column width="${c.width}%">\n${inner || '<mj-spacer height="1px" />'}\n</mj-column>`;
    })
    .join("\n");
  const body = block.stackOnMobile === false ? `<mj-group>\n${cols}\n</mj-group>` : cols;
  // A section's own background and spacing sit on the section itself.
  const space = `${block.spaceAbove ? ` padding-top="${SPACE_SCALE[block.spaceAbove]}px"` : ""}${block.spaceBelow ? ` padding-bottom="${SPACE_SCALE[block.spaceBelow]}px"` : ""}`;
  return `<mj-section background-color="${block.background ?? ctx.brand.surface}" padding="0"${space}>\n${body}\n</mj-section>`;
}

/** The blocks a reader with `choice` sees: dynamic blocks replaced by their chosen branch. */
export function expandBlocks(blocks: readonly Block[], choice: VariantChoice = {}): Exclude<Block, { type: "dynamic" }>[] {
  const out: Exclude<Block, { type: "dynamic" }>[] = [];
  for (const b of blocks) {
    if (b.type !== "dynamic") {
      out.push(b);
      continue;
    }
    const pick = choice[b.id] ?? "fallback";
    const chosen = pick === "fallback" ? b.fallback : (b.variants[pick]?.blocks ?? b.fallback);
    out.push(...chosen);
  }
  return out;
}

/** The product, session, webinar and promotion ids a document references and the rules of its `upcoming` blocks (every locale, every variant). */
export function cardRefs(blocksList: readonly (readonly Block[])[]): CardRefs {
  const productIds = new Set<string>();
  const sessionIds = new Set<string>();
  const webinarIds = new Set<string>();
  const promotionIds = new Set<string>();
  const upcoming: UpcomingRef[] = [];
  const visit = (list: readonly Block[]) => {
    for (const b of list) {
      if (b.type === "product") productIds.add(b.productId);
      else if (b.type === "event") sessionIds.add(b.sessionId);
      else if (b.type === "webinar") webinarIds.add(b.webinarId);
      else if (b.type === "promotion") promotionIds.add(b.promotionId);
      else if (b.type === "upcoming") upcoming.push({ blockId: b.id, kind: b.kind, count: b.count, ...(b.withinDays ? { withinDays: b.withinDays } : {}) });
      else if (b.type === "columns") for (const c of b.columns) visit(c.blocks);
      else if (b.type === "dynamic") {
        for (const v of b.variants) visit(v.blocks);
        visit(b.fallback);
      }
    }
  };
  for (const blocks of blocksList) visit(blocks);
  return { productIds: [...productIds], sessionIds: [...sessionIds], webinarIds: [...webinarIds], upcoming, promotionIds: [...promotionIds] };
}

/** The `mj-section` elements of one locale's blocks for one variant choice. */
export function blocksToMjml(blocks: readonly Block[], context: ToMjmlContext): string {
  const ctx: LeafCtx = {
    locale: context.locale,
    brand: context.brand ?? BRAND,
    cards: context.cards ?? EMPTY_CARDS,
    imageBaseUrl: context.imageBaseUrl ?? IMAGE_BASE_URL,
    choice: context.choice ?? {},
    ...(context.warnings ? { warnings: context.warnings } : {}),
  };
  const sections: string[] = [];
  let run: string[] = [];
  const flush = () => {
    const content = run.filter(Boolean);
    if (content.length) sections.push(sectionOf(content.join("\n"), ctx.brand));
    run = [];
  };
  for (const b of expandBlocks(blocks, context.choice)) {
    if (b.type === "columns") {
      flush();
      sections.push(columnsMjml(b, ctx));
    } else run.push(leafMjml(b, ctx));
  }
  flush();
  return sections.join("\n");
}
