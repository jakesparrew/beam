/**
 * The look of an email in the block document: additive, so a document from before the theme
 * parses to itself; a theme stores only what differs from BEAM's look; bad colours are refused;
 * and the contrast of every text-on-background pair is measured as WCAG does.
 */
import { describe, expect, it } from "vitest";
import { BlockDocumentSchema, validateDocument, type BlockDocument } from "./blocks";
import { BRAND_SWATCHES, compactTheme, contrastRatio, DEFAULT_THEME, resolveTheme, themeContrast } from "./theme";

const OLD: BlockDocument = {
  schemaVersion: 1,
  locales: {
    "nl-BE": [
      { id: "aaaaaaaaaa", type: "heading", level: 1, text: "Hallo" },
      { id: "bbbbbbbbbb", type: "columns", stackOnMobile: true, columns: [{ width: 50, blocks: [{ id: "cccccccccc", type: "divider" }] }, { width: 50, blocks: [{ id: "dddddddddd", type: "spacer", height: 16 }] }] },
      { id: "eeeeeeeeee", type: "event", sessionId: "22222222-2222-4222-8222-222222222222", ctaLabel: "Schrijf je in" },
    ],
  },
};

describe("the document format grows by addition", () => {
  it("parses a document from before the theme to exactly itself", () => {
    expect(validateDocument(OLD)).toEqual({ ok: true });
    // Strictly equal: no key is added (not even an undefined one) and none is dropped.
    expect(BlockDocumentSchema.parse(OLD)).toStrictEqual(OLD);
  });

  it("accepts a theme and the block options, and refuses what is not a colour, a step of the scale or a known field", () => {
    const styled: BlockDocument = {
      schemaVersion: 1,
      theme: { pageBackground: "#212842", buttonShape: "pill", font: "georgia" },
      locales: {
        en: [
          { id: "aaaaaaaaaa", type: "heading", level: 1, text: "Hello", align: "center", spaceAbove: "l", spaceBelow: "none", background: "#FFFAEF" },
          { id: "bbbbbbbbbb", type: "spacer", height: 16, background: "#f4ead3" },
          { id: "cccccccccc", type: "columns", stackOnMobile: true, background: "#fffaef", spaceAbove: "m", columns: [{ width: 50, blocks: [] }, { width: 50, blocks: [] }] },
        ],
      },
    };
    expect(validateDocument(styled)).toEqual({ ok: true });
    const bad = (change: (doc: BlockDocument) => unknown) => validateDocument(change(structuredClone(styled))).ok;
    expect(bad((d) => ({ ...d, theme: { text: "navy" } }))).toBe(false);
    expect(bad((d) => ({ ...d, theme: { text: "#fff" } }))).toBe(false);
    expect(bad((d) => ({ ...d, theme: { shadow: "#000000" } }))).toBe(false);
    expect(bad((d) => ({ ...d, theme: { font: "comic-sans" } }))).toBe(false);
    expect(bad((d) => ({ ...d, locales: { en: [{ ...d.locales.en![0]!, spaceAbove: "40px" }] } }))).toBe(false);
    expect(bad((d) => ({ ...d, locales: { en: [{ ...d.locales.en![0]!, background: "red" }] } }))).toBe(false);
    // A spacer is space itself; a divider has no alignment.
    expect(bad((d) => ({ ...d, locales: { en: [{ ...d.locales.en![1]!, spaceAbove: "s" }] } }))).toBe(false);
    expect(bad((d) => ({ ...d, locales: { en: [{ id: "eeeeeeeeee", type: "divider", align: "center" }] } }))).toBe(false);
  });
});

describe("the theme", () => {
  it("stores only what differs from BEAM's look", () => {
    expect(compactTheme(DEFAULT_THEME)).toBeUndefined();
    expect(compactTheme({ ...DEFAULT_THEME, text: "#111111", button: "#212842", buttonShape: "pill" })).toEqual({ button: "#212842", buttonShape: "pill" });
    // Colours are stored in lower case, so a colour typed in capitals that is the default is no override.
    expect(compactTheme({ ...DEFAULT_THEME, pageBackground: "#F4EAD3", link: "#8A5A14" })).toBeUndefined();
    expect(resolveTheme({ button: "#212842" })).toEqual({ ...DEFAULT_THEME, button: "#212842" });
    expect(resolveTheme(undefined)).toEqual(DEFAULT_THEME);
    expect(BRAND_SWATCHES.slice(0, 4)).toEqual(["#212842", "#d1a64a", "#fffaef", "#f4ead3"]);
  });

  it("measures contrast as WCAG does and names the pairs below AA", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
    expect(themeContrast(DEFAULT_THEME).every((c) => c.ok)).toBe(true);
    const failing = themeContrast({ ...DEFAULT_THEME, pageBackground: "#212842", text: "#bbbbbb", buttonText: "#ffffff" }).filter((c) => !c.ok);
    expect(failing.map((c) => c.pair)).toEqual(["text", "button", "footer"]);
    for (const c of failing) expect(c.ratio).toBeLessThan(4.5);
  });
});
