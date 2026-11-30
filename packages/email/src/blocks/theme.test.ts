/**
 * The look of an email: the document's theme reaches the MJML and the compiled HTML, the per-block
 * options become MJML attributes that pass strict validation, and the accessibility checks see
 * the themed colours. (`unchanged.test.ts` holds the other half: no theme, no change.)
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, EMAIL_FONTS, type Block, type BlockDocument, type EmailTheme } from "@beam/core/email";
import { BRAND, themedBrand } from "../layout/brand";
import { checkAccessibility } from "./a11y";
import { compileMarketing } from "./compile";
import { OLD_CARDS, OLD_DOC, OLD_FOOTER as footer } from "./old-document.fixture";
import { blocksToMjml } from "./to-mjml";

/** BEAM navy on cream, a navy pill button, Georgia. */
const NAVY: Partial<EmailTheme> = { pageBackground: "#212842", contentBackground: "#fffaef", text: "#212842", heading: "#8a5a14", link: "#212842", button: "#212842", buttonText: "#fffaef", buttonShape: "pill", font: "georgia" };

describe("the theme", () => {
  it("defaults to the brand as it was, and no theme is the brand itself", () => {
    expect(DEFAULT_THEME).toEqual({
      pageBackground: BRAND.background,
      contentBackground: BRAND.surface,
      text: BRAND.text,
      heading: BRAND.text,
      link: BRAND.color,
      button: BRAND.button,
      buttonText: BRAND.buttonText,
      buttonShape: "rounded",
      font: "poppins",
    });
    expect(EMAIL_FONTS.poppins).toBe(BRAND.font);
    expect(themedBrand(BRAND, undefined)).toBe(BRAND);
    expect(themedBrand(BRAND, {})).toBe(BRAND);
    // One override leaves every other value where it was.
    expect(themedBrand(BRAND, { button: "#212842" })).toMatchObject({ button: "#212842", buttonText: BRAND.buttonText, background: BRAND.background, font: BRAND.font, buttonRadius: 15 });
  });

  it("reaches the compiled email: backgrounds, text, heading, link and button colours, button shape and font", async () => {
    const doc: BlockDocument = { ...OLD_DOC, theme: NAVY };
    const { variants, warnings } = await compileMarketing(doc, "en", { footer, resolveCards: () => OLD_CARDS });
    const html = Object.values(variants)[0]!.html;
    // Page and content background.
    expect(html).toMatch(/<body[^>]*background-color:#212842/);
    expect(html).toContain("background:#fffaef");
    // Body text, headings and links.
    expect(html).toContain("color:#212842");
    expect(html).toMatch(/<h1 style="margin:0;color:#8a5a14;font-family:Georgia/);
    expect(html).toContain('<a href="https://beam.be/en/events" style="color:#212842');
    // The primary button: navy, cream text, a pill.
    expect(html).toMatch(/<td[^>]*bgcolor="#212842"[^>]*style="[^"]*border-radius:999px/);
    expect(html).toMatch(/<a[^>]*style="[^"]*background:#212842;color:#fffaef/);
    expect(html).not.toContain("border-radius:15px");
    expect(html).toContain("font-family:Georgia, 'Times New Roman', Times, serif");
    // Navy on cream reads; the grey legal footer on a navy page does not, and the check says so.
    expect(warnings.filter((w) => w.code === "low_contrast").map((w) => w.detail)).toEqual([expect.stringContaining("muted on background")]);
  });

  it("warns when a themed pair is hard to read", () => {
    const doc: BlockDocument = { schemaVersion: 1, theme: { text: "#cccccc", heading: "#dddddd", buttonText: "#ffffff" }, locales: { en: [{ id: "th00000001", type: "heading", level: 1, text: "Hello" }] } };
    const details = checkAccessibility(doc, "en", themedBrand(BRAND, doc.theme)).filter((w) => w.code === "low_contrast").map((w) => w.detail ?? "");
    expect(details.map((d) => d.replace(/ [\d.]+:1$/, ""))).toEqual(["text on surface", "heading on surface", "primary button", "text on panel"]);
    // The brand as it is passes every pair.
    expect(checkAccessibility({ schemaVersion: 1, locales: doc.locales }, "en").filter((w) => w.code === "low_contrast")).toEqual([]);
  });
});

describe("block options", () => {
  const styled: Block[] = [
    { id: "op00000001", type: "heading", level: 1, text: "Centred", align: "center", spaceAbove: "l", spaceBelow: "none", background: "#fffaef" },
    { id: "op00000002", type: "text", markdown: "Right aligned.", align: "right", background: "#f4ead3" },
    { id: "op00000003", type: "image", fileId: "44444444-4444-4444-8444-444444444444", alt: "The space", align: "left", spaceBelow: "m" },
    { id: "op00000004", type: "button", label: "Book a session", href: "https://beam.be/en/book", style: "primary", align: "left", spaceAbove: "s" },
    { id: "op00000005", type: "divider", spaceAbove: "none", spaceBelow: "none", background: "#fffaef" },
    { id: "op00000006", type: "spacer", height: 16, background: "#fffaef" },
    { id: "op00000007", type: "product", productId: "11111111-1111-4111-8111-111111111111", showPrice: true, ctaLabel: "View the offer", spaceAbove: "l", spaceBelow: "l", background: "#f4ead3" },
    {
      id: "op00000008",
      type: "columns",
      stackOnMobile: true,
      background: "#212842",
      spaceAbove: "m",
      spaceBelow: "m",
      columns: [
        { width: 50, blocks: [{ id: "op00000009", type: "text", markdown: "Dark section text." }] },
        { width: 50, blocks: [{ id: "op00000010", type: "text", markdown: "On its own light background.", background: "#ffffff" }] },
      ],
    },
  ];

  it("become MJML attributes on the block's own element", () => {
    const mjml = blocksToMjml(styled, { locale: "en", cards: OLD_CARDS });
    expect(mjml).toContain('<mj-text padding="8px 40px" align="center" padding-top="32px" padding-bottom="0px" container-background-color="#fffaef"><h1');
    expect(mjml).toContain('<mj-text padding="8px 40px" align="right" container-background-color="#f4ead3">');
    expect(mjml).toContain('padding="8px 40px" align="left" padding-bottom="16px" />');
    expect(mjml).toContain('padding="12px 40px" align="left" padding-top="8px">Book a session</mj-button>');
    expect(mjml).toContain('<mj-divider border-color="#eadfc4" border-width="1px" padding="16px 40px" padding-top="0px" padding-bottom="0px" container-background-color="#fffaef" />');
    expect(mjml).toContain('<mj-spacer height="16px" container-background-color="#fffaef" />');
    // A card: the space above on its text, the space below on its button, the background on both.
    expect(mjml).toContain('<mj-text padding="8px 40px" padding-top="32px" container-background-color="#f4ead3"><p style="margin:0;font-weight:700');
    expect(mjml).toContain('padding="12px 40px" padding-bottom="32px" container-background-color="#f4ead3">View the offer</mj-button>');
    // A section: its background and spacing on the section itself.
    expect(mjml).toContain('<mj-section background-color="#212842" padding="0" padding-top="16px" padding-bottom="16px">');
  });

  it("compile under strict MJML validation", async () => {
    const { variants } = await compileMarketing({ schemaVersion: 1, locales: { en: styled } }, "en", { footer, resolveCards: () => OLD_CARDS });
    const html = variants.default!.html;
    expect(html).toContain("text-align:center");
    expect(html).toContain("padding-top:32px");
    expect(html).toContain("background:#fffaef");
    expect(html).toContain("background:#212842");
  });

  it("are checked for contrast: text on its own background, or on its section's", () => {
    const warned = checkAccessibility({ schemaVersion: 1, locales: { en: styled } }, "en").filter((w) => w.code === "low_contrast");
    // Black text on the navy section; its neighbour sets a white background of its own and reads.
    expect(warned.map((w) => w.blockId)).toEqual(["op00000009"]);
  });
});
