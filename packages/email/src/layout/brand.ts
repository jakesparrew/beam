/**
 * BEAM email branding (email spec rule 15b): colours, font and sizes shared by the react-email
 * layout (`layout.tsx`) and the MJML marketing shell (`marketing-shell.ts`).
 *
 * Text and button colours must reach a contrast ratio of at least 4.5:1 against the surface
 * they sit on; `brandContrastReport()` checks every pair once and `a11y.test.ts` asserts it.
 * The accent colour is decorative only (rules, borders) and never carries text.
 */

import { BUTTON_RADIUS, contrastRatio, EMAIL_FONTS, MIN_CONTRAST, relativeLuminance, resolveTheme, type EmailTheme } from "@beam/core/email";

export type Brand = {
  /** Display name in the header. */
  name: string;
  /** Primary colour: headings accent, links, primary button background. */
  color: string;
  /** Decorative accent (dividers, borders); never used for text. */
  accent: string;
  /** Body text colour. */
  text: string;
  /** Secondary text (footer, captions). */
  muted: string;
  /** Page background behind the content card. */
  background: string;
  /** Content card background. */
  surface: string;
  /** Text colour on a primary button. */
  buttonText: string;
  /** Border colour of dividers and secondary buttons. */
  border: string;
  font: string;
  /** Body text size in px (at least 14). */
  bodySize: number;
  /** Footer text size in px. */
  footerSize: number;
  /** Content width in px. */
  width: number;
  /** Absolute logo URL, or null to show the name as text. */
  logoUrl: string | null;
  /** Primary button background (beam.be gold); `buttonText` sits on it. */
  button: string;
  /** Background of the header band behind the logo. */
  header: string;
  /** Heading font stack (beam.be: Poppins 500). */
  headingFont: string;
  /** Serif stack for card titles (beam.be: Lora 600). */
  serifFont: string;
  /** Tinted panel behind detail cards and notes. */
  panel: string;
  /** Heading colour of a themed email; absent, headings take `text`. */
  heading?: string;
  /** Button corner radius in px of a themed email; absent, the 15 px of BEAM's buttons. */
  buttonRadius?: number;
};

/**
 * Where email images live: the public `brand/email/` folder of the web app. Mail clients fetch
 * them from the internet, so this must be a public https origin (never localhost). Set
 * `EMAIL_ASSET_BASE_URL` to https://beam.be at go-live.
 */
export const EMAIL_ASSET_BASE_URL = (process.env.EMAIL_ASSET_BASE_URL || "https://beam-web-ruddy.vercel.app").replace(/\/+$/, "");

/** The absolute URL of a file in `apps/web/public/brand/email/`. */
export function emailAsset(file: string): string {
  return `${EMAIL_ASSET_BASE_URL}/brand/email/${file}`;
}

/** The images of the layout and the hero photos (beam.be's own pictures, 1200 x 480). */
export const EMAIL_IMAGES = {
  logoHeader: emailAsset("logo-header.png"),
  logoFooter: emailAsset("logo-footer-dark.png"),
  goldLine: emailAsset("gold-line.png"),
  hero: {
    space: emailAsset("hero-space.jpg"),
    night: emailAsset("hero-night.jpg"),
    event: emailAsset("hero-event.jpg"),
    welcome: emailAsset("hero-welcome.jpg"),
  },
} as const;

export type EmailHero = keyof typeof EMAIL_IMAGES.hero;

/** beam.be's look: black text, gold accents and buttons, sand and cream surfaces, Poppins. */
export const BRAND = {
  name: "BEAM",
  color: "#8a5a14",
  accent: "#d1a64a",
  text: "#111111",
  muted: "#5c5c5c",
  background: "#f4ead3",
  surface: "#ffffff",
  buttonText: "#000000",
  border: "#eadfc4",
  font: "Poppins, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  bodySize: 16,
  footerSize: 12,
  width: 600,
  logoUrl: EMAIL_IMAGES.logoHeader,
  button: "#d1a64a",
  header: "#000000",
  headingFont: "Poppins, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  serifFont: "Lora, Georgia, 'Times New Roman', serif",
  panel: "#fbf6ea",
} as const satisfies Brand;

// The contrast maths lives in `@beam/core/email` (the builder's Style panel uses it in the browser too).
export { contrastRatio, MIN_CONTRAST, relativeLuminance };
/** The minimum body text size in px (rule 15b). */
export const MIN_BODY_SIZE = 14;

/**
 * The brand of one email: `brand` with the document's theme on top (page and content background,
 * text, heading, link and button colours, button shape, font). Without a theme it is `brand`
 * itself, so a document from before the theme compiles exactly as it did.
 */
export function themedBrand(brand: Brand, theme: Partial<EmailTheme> | null | undefined): Brand {
  if (!theme || !Object.keys(theme).length) return brand;
  const t = resolveTheme(theme);
  return {
    ...brand,
    background: t.pageBackground,
    surface: t.contentBackground,
    text: t.text,
    heading: t.heading,
    color: t.link,
    button: t.button,
    buttonText: t.buttonText,
    buttonRadius: BUTTON_RADIUS[t.buttonShape],
    font: EMAIL_FONTS[t.font],
    headingFont: EMAIL_FONTS[t.font],
  };
}

export type ContrastCheck = { pair: string; foreground: string; background: string; ratio: number; ok: boolean };

/** Every text-on-surface pair the layouts use, with its ratio. */
export function brandContrastReport(brand: Brand = BRAND): ContrastCheck[] {
  const pairs: [string, string, string][] = [
    ["text on surface", brand.text, brand.surface],
    // Only a themed brand names a heading colour of its own.
    ...(brand.heading ? ([["heading on surface", brand.heading, brand.surface]] as [string, string, string][]) : []),
    ["muted on surface", brand.muted, brand.surface],
    ["muted on background", brand.muted, brand.background],
    ["link on surface", brand.color, brand.surface],
    ["primary button", brand.buttonText, brand.button],
    ["text on panel", brand.text, brand.panel],
    ["muted on panel", brand.muted, brand.panel],
    ["secondary button", brand.color, brand.surface],
  ];
  return pairs.map(([pair, foreground, background]) => {
    const ratio = contrastRatio(foreground, background);
    return { pair, foreground, background, ratio, ok: ratio >= MIN_CONTRAST };
  });
}
