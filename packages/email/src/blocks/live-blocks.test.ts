/**
 * The two blocks filled by the platform at the moment of compiling: `upcoming` ("the next N",
 * chosen by a rule) and `promotion` (the code of an active promotion). Rows and the code come
 * from the resolver; with nothing to list, or a promotion that is not active, the block renders
 * nothing in HTML and in text and adds a warning.
 */
import { describe, expect, it } from "vitest";
import type { Block, BlockDocument, PromotionBlock, UpcomingBlock } from "@beam/core/email";
import { dateParts, formatDateTime } from "@beam/core/i18n";
import { checkAccessibility } from "./a11y";
import { compileMarketing, hasLiveContent } from "./compile";
import { OLD_DOC, OLD_FOOTER as footer } from "./old-document.fixture";
import { blocksToMjml, cardRefs, type ResolvedCards, type UpcomingItem } from "./to-mjml";
import { blocksToText } from "./to-text";
import type { Warning } from "./a11y";

const PROMO = "55555555-5555-4555-8555-555555555555";
const GONE = "66666666-6666-4666-8666-666666666666";
const upcoming: UpcomingBlock = { id: "up00000001", type: "upcoming", kind: "events", count: 2, withinDays: 30, ctaLabel: "Reserve your place" };
const promotion: PromotionBlock = { id: "pr00000001", type: "promotion", promotionId: PROMO, text: "Ten percent off your next {{first_name|own}} package." };
const ROWS: UpcomingItem[] = [
  { id: "a", title: "Sound concert & tea", startsAt: "2027-05-01T18:00:00.000Z", url: "https://beam.be/en/events/sound-concert", location: "Gent" },
  { id: "b", title: "Breathwork evening", startsAt: "2027-05-08T17:30:00.000Z", url: "https://beam.be/en/events/breathwork" },
  { id: "c", title: "Third in line", startsAt: "2027-05-15T17:30:00.000Z", url: "https://beam.be/en/events/third" },
];
const cards = (over: Partial<ResolvedCards> = {}): ResolvedCards => ({
  products: {},
  events: {},
  upcoming: { [upcoming.id]: ROWS },
  // Ends at midnight in Brussels on 1 January: the last day it can be used is 31 December.
  promotions: { [PROMO]: { id: PROMO, code: "LENTE10", endsAt: "2026-12-31T23:00:00.000Z" } },
  ...over,
});
const doc = (blocks: Block[]): BlockDocument => ({ schemaVersion: 1, locales: { en: blocks } });

describe("the upcoming list", () => {
  it("renders the first `count` rows the rule found as one agenda: a date chip, title, weekday, time and place, and the block's button text as a link", () => {
    const mjml = blocksToMjml([upcoming], { locale: "en", cards: cards() });
    expect(mjml).toContain("Sound concert &amp; tea");
    expect(mjml).toContain("Breathwork evening");
    expect(mjml).not.toContain("Third in line");
    // Brussels time, in the reader's language.
    const p = dateParts(ROWS[0]!.startsAt, "en");
    expect(p.time).toMatch(/8:00/);
    expect(mjml).toContain(`>${p.month}</div>`);
    expect(mjml).toContain(`${p.weekday} ${p.time} · Gent`);
    expect(mjml).toContain(`${dateParts(ROWS[1]!.startsAt, "en").weekday} ${dateParts(ROWS[1]!.startsAt, "en").time}</div>`);
    expect(mjml).not.toContain("<mj-button");
    expect(mjml.match(/<a href="https:\/\/beam\.be\/en\/events\/(sound-concert|breathwork)"[^>]*>Reserve your place &rarr;<\/a>/g)).toHaveLength(2);
    const when = (i: number) => formatDateTime(ROWS[i]!.startsAt, "en", "long");
    const text = blocksToText([upcoming], { locale: "en", cards: cards() });
    expect(text).toBe(
      [`Sound concert & tea\n${when(0)}\nReserve your place (https://beam.be/en/events/sound-concert)`, `Breathwork evening\n${when(1)}\nReserve your place (https://beam.be/en/events/breathwork)`].join("\n\n"),
    );
    expect(blocksToText([upcoming], { locale: "nl-BE", cards: cards() })).toContain("1 mei 2027");
  });

  it("renders nothing, in HTML and in text, when nothing matches, and says so in a warning", async () => {
    const warnings: Warning[] = [];
    for (const none of [cards({ upcoming: { [upcoming.id]: [] } }), cards({ upcoming: {} }), { products: {}, events: {} }]) {
      expect(blocksToMjml([upcoming], { locale: "en", cards: none, warnings })).toBe("");
      expect(blocksToText([upcoming], { locale: "en", cards: none })).toBe("");
    }
    expect(warnings).toEqual(Array.from({ length: 3 }, () => ({ code: "upcoming_empty", locale: "en", blockId: upcoming.id, detail: "events" })));
    // In a whole email the other blocks stay, and the email still compiles.
    const result = await compileMarketing(doc([{ id: "hd00000001", type: "heading", level: 1, text: "This month at BEAM" }, upcoming]), "en", { footer, resolveCards: () => cards({ upcoming: {} }) });
    expect(result.variants.default!.html).toContain("This month at BEAM");
    expect(result.variants.default!.html).not.toContain("Reserve your place");
    expect(result.warnings.filter((w) => w.code === "upcoming_empty")).toHaveLength(1);
  });

  it("takes the block's own look on the agenda as a whole: the space above, the space below and the background", () => {
    const mjml = blocksToMjml([{ ...upcoming, spaceAbove: "l", spaceBelow: "none", background: "#fffaef" }], { locale: "en", cards: cards() });
    expect(mjml.match(/<mj-text /g)).toHaveLength(1);
    expect(mjml.match(/container-background-color="#fffaef"/g)).toHaveLength(1);
    expect(mjml.match(/padding-top="32px"/g)).toHaveLength(1);
    expect(mjml.match(/padding-bottom="0px"/g)).toHaveLength(1);
  });
});

describe("the promotion code", () => {
  it("shows the line of text, the code on a line of its own and the last day it can be used", () => {
    const mjml = blocksToMjml([promotion], { locale: "en", cards: cards() });
    expect(mjml).toContain("Ten percent off your next {{first_name|own}} package.");
    expect(mjml).toMatch(/<p style="margin:12px 0 0"><strong style="[^"]*font-size:24px[^"]*">LENTE10<\/strong><\/p>/);
    expect(mjml).toContain("Valid until December 31, 2026");
    expect(blocksToText([promotion], { locale: "en", cards: cards() })).toBe("Ten percent off your next {{first_name|own}} package.\nLENTE10\nValid until December 31, 2026");
    // Dutch and French read their own sentence; a promotion without an end has no date line.
    expect(blocksToText([promotion], { locale: "nl-BE", cards: cards() })).toContain("Geldig tot en met 31 december 2026");
    expect(blocksToText([promotion], { locale: "fr-BE", cards: cards() })).toContain("Valable jusqu'au 31 décembre 2026");
    const open = cards({ promotions: { [PROMO]: { id: PROMO, code: "LENTE10", endsAt: null } } });
    expect(blocksToMjml([promotion], { locale: "en", cards: open })).not.toContain("Valid until");
    expect(blocksToText([promotion], { locale: "en", cards: open })).toBe("Ten percent off your next {{first_name|own}} package.\nLENTE10");
  });

  it("is left out, in HTML and in text, when the promotion is not active any more, with a warning", () => {
    const warnings: Warning[] = [];
    const gone: PromotionBlock = { ...promotion, promotionId: GONE };
    expect(blocksToMjml([gone], { locale: "en", cards: cards(), warnings })).toBe("");
    expect(blocksToText([gone], { locale: "en", cards: cards() })).toBe("");
    expect(warnings).toEqual([{ code: "promotion_unavailable", locale: "en", blockId: promotion.id, detail: GONE }]);
  });
});

describe("both, in a document", () => {
  const nested: Block[] = [
    { id: "co00000001", type: "columns", stackOnMobile: true, columns: [{ width: 50, blocks: [upcoming] }, { width: 50, blocks: [promotion] }] },
    { id: "dy00000001", type: "dynamic", variants: [{ when: { status: "member" }, blocks: [{ ...upcoming, id: "up00000002", kind: "night_sessions", count: 6 }] }], fallback: [] },
  ];

  it("are found at any depth: the rules of the lists by block id, the promotions by id", () => {
    expect(cardRefs([nested])).toEqual({
      productIds: [],
      sessionIds: [],
      webinarIds: [],
      upcoming: [
        { blockId: "up00000001", kind: "events", count: 2, withinDays: 30 },
        { blockId: "up00000002", kind: "night_sessions", count: 6, withinDays: 30 },
      ],
      promotionIds: [PROMO],
    });
    expect(hasLiveContent(nested)).toBe(true);
    expect(hasLiveContent([promotion])).toBe(true);
    // A document from before these blocks has none: it is never compiled again for them.
    expect(hasLiveContent(OLD_DOC.locales.en!)).toBe(false);
  });

  it("compile under strict MJML validation, also inside columns, and the resolver gets the references", async () => {
    let asked: unknown = null;
    // Block ids are unique in a language: the pair inside the columns has its own.
    const inColumns: Block = { id: "co00000002", type: "columns", stackOnMobile: true, columns: [{ width: 50, blocks: [{ ...upcoming, id: "up00000003", count: 1 }] }, { width: 50, blocks: [{ ...promotion, id: "pr00000003" }] }] };
    const result = await compileMarketing(doc([{ id: "hd00000001", type: "heading", level: 1, text: "This month at BEAM" }, upcoming, promotion, inColumns]), "en", {
      footer,
      resolveCards: (refs) => {
        asked = refs;
        return cards({ upcoming: { [upcoming.id]: ROWS, up00000003: ROWS } });
      },
    });
    const html = result.variants.default!.html;
    // Two rows at the top, one in the column; the code twice.
    expect(html.match(/>\s*Reserve your place &rarr;\s*</g)).toHaveLength(3);
    expect(html.match(/LENTE10/g)).toHaveLength(2);
    expect(asked).toMatchObject({ upcoming: [{ blockId: "up00000001", kind: "events", count: 2, withinDays: 30 }, { blockId: "up00000003", kind: "events", count: 1, withinDays: 30 }], promotionIds: [PROMO] });
    expect(result.warnings.filter((w) => w.code === "upcoming_empty" || w.code === "promotion_unavailable")).toEqual([]);
  });

  it("are covered by the accessibility checks: a list's button text must say where it leads, and their words count", () => {
    const vague = checkAccessibility(doc([{ ...upcoming, ctaLabel: "Click here" }, promotion]), "en");
    expect(vague.filter((w) => w.code === "vague_link_text")).toEqual([{ code: "vague_link_text", locale: "en", blockId: upcoming.id, detail: "Click here" }]);
    expect(checkAccessibility(doc([upcoming, promotion]), "en").filter((w) => w.code === "vague_link_text")).toEqual([]);
  });
});
