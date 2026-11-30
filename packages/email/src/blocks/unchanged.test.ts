/**
 * A document made before emails got a theme, block options and the upcoming and promotion blocks
 * compiles to exactly what it compiled to then. The snapshot next to this file was written by the
 * compiler as it was before those arrived: it is the "before", and is never updated to make this
 * test pass. The MJML source is kept in full (a difference reads as a diff); the compiled HTML and
 * text of every variant are kept as SHA-256 digests (byte for byte, without 100 KB of markup).
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { marketingShell } from "../layout/marketing-shell";
import { compileMarketing, encodeVariant, variantChoices } from "./compile";
import { OLD_CARDS, OLD_DOC, OLD_FOOTER as footer } from "./old-document.fixture";
import { renderEmail } from "../render";
import { blocksToMjml } from "./to-mjml";
import { blocksToText } from "./to-text";

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

describe("a document from before the theme", () => {
  const blocks = OLD_DOC.locales.en!;

  it("gives the same MJML source and plain text for every variant", () => {
    for (const choice of variantChoices(blocks)) {
      const path = encodeVariant(choice, blocks);
      const body = blocksToMjml(blocks, { locale: "en", cards: OLD_CARDS, choice });
      expect(marketingShell({ locale: "en", body, footerHtml: footer.html, title: "Your BEAM update", preheader: "A calm month ahead" })).toMatchSnapshot(`mjml ${path}`);
      expect(blocksToText(blocks, { locale: "en", cards: OLD_CARDS, choice })).toMatchSnapshot(`text ${path}`);
    }
  });

  it("compiles to the same HTML and text, byte for byte, with the same warnings", async () => {
    const result = await compileMarketing(OLD_DOC, "en", { footer, resolveCards: () => OLD_CARDS, subject: "Your BEAM update", preheader: "A calm month ahead" });
    expect(Object.fromEntries(Object.entries(result.variants).map(([path, v]) => [path, { html: digest(v.html), text: digest(v.text) }]))).toMatchSnapshot("digests");
    expect(result.warnings).toMatchSnapshot("warnings");
  });
});

describe("a version stored before the theme", () => {
  it("is sent as it was stored: its compiled HTML and text are used as they are, never compiled again", async () => {
    const stored = { htmlByLocale: { en: { default: "<html lang=\"en\"><body>Stored {{first_name|friend}}</body></html>" } }, textByLocale: { en: { default: "Stored text" } } };
    const out = await renderEmail({ source: "blocks", locale: "en", subject: { en: "Stored subject" }, document: OLD_DOC, compiled: stored, variant: "default" });
    expect(out.html).toBe(stored.htmlByLocale.en.default);
    expect(out.text).toBe(stored.textByLocale.en.default);
  });
});
