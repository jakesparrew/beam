/**
 * The look of one email (owner's review: a mail must be stylable): a document-level theme and the
 * small per-block options. Pure, shared by the builder (canvas, Style panel) and the compiler.
 *
 * `DEFAULT_THEME` is BEAM's email look as it was before a mail could be styled (`BRAND` of
 * `@beam/email`: black text, gold button, white content on sand). A document stores only what
 * differs from it (`compactTheme`), so a document without a `theme` renders exactly as before.
 * Colours are `#rrggbb`. Spacing is a small scale, never free pixels.
 */

export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

export const EMAIL_FONT_KEYS = ["poppins", "arial", "verdana", "trebuchet", "georgia"] as const;
export type EmailFont = (typeof EMAIL_FONT_KEYS)[number];
/** Email-safe font stacks; `poppins` is BEAM's (a web font with system fallbacks). */
export const EMAIL_FONTS: Readonly<Record<EmailFont, string>> = {
  poppins: "Poppins, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  arial: "Arial, Helvetica, sans-serif",
  verdana: "Verdana, Geneva, sans-serif",
  trebuchet: "'Trebuchet MS', Tahoma, sans-serif",
  georgia: "Georgia, 'Times New Roman', Times, serif",
};

export const BUTTON_SHAPES = ["square", "rounded", "pill"] as const;
export type ButtonShape = (typeof BUTTON_SHAPES)[number];
/** Corner radius in px; `rounded` is the 15 px BEAM buttons always had. */
export const BUTTON_RADIUS: Readonly<Record<ButtonShape, number>> = { square: 0, rounded: 15, pill: 999 };

export const THEME_COLOR_KEYS = ["pageBackground", "contentBackground", "text", "heading", "link", "button", "buttonText"] as const;
export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];

export type EmailTheme = Record<ThemeColorKey, string> & { buttonShape: ButtonShape; font: EmailFont };

/** How every BEAM email looked before the theme: the default of every field. */
export const DEFAULT_THEME: EmailTheme = {
  pageBackground: "#f4ead3",
  contentBackground: "#ffffff",
  text: "#111111",
  heading: "#111111",
  link: "#8a5a14",
  button: "#d1a64a",
  buttonText: "#000000",
  buttonShape: "rounded",
  font: "poppins",
};

/** The BEAM palette offered next to every colour input: navy, gold, cream, sand, then black and white. */
export const BRAND_SWATCHES = ["#212842", "#d1a64a", "#fffaef", "#f4ead3", "#111111", "#ffffff"] as const;

/** The colour of the legal footer's text, which sits on the page background (`BRAND.muted`). */
export const FOOTER_TEXT_COLOR = "#5c5c5c";

export const BLOCK_ALIGNS = ["left", "center", "right"] as const;
export type BlockAlign = (typeof BLOCK_ALIGNS)[number];

/** Space above or below a block, in px. Absent on a block means the block type's own spacing. */
export const BLOCK_SPACES = ["none", "s", "m", "l"] as const;
export type BlockSpace = (typeof BLOCK_SPACES)[number];
export const SPACE_SCALE: Readonly<Record<BlockSpace, number>> = { none: 0, s: 8, m: 16, l: 32 };

/** The options a block may carry on top of its content; every one is optional. */
export type BlockStyle = { spaceAbove?: BlockSpace; spaceBelow?: BlockSpace; background?: string };

/** The full theme of a document: the stored overrides on top of the defaults. */
export function resolveTheme(theme?: Partial<EmailTheme> | null): EmailTheme {
  return { ...DEFAULT_THEME, ...(theme ?? {}) };
}

/** What a document stores for `theme`: only the fields that differ from the defaults; undefined when none does. */
export function compactTheme(theme: EmailTheme): Partial<EmailTheme> | undefined {
  const out: Partial<Record<keyof EmailTheme, string>> = {};
  for (const key of Object.keys(DEFAULT_THEME) as (keyof EmailTheme)[]) {
    const value = THEME_COLOR_KEYS.includes(key as ThemeColorKey) ? theme[key].toLowerCase() : theme[key];
    if (value !== DEFAULT_THEME[key]) out[key] = value;
  }
  return Object.keys(out).length ? (out as Partial<EmailTheme>) : undefined;
}

function channel(hex: string, i: number): number {
  const v = parseInt(hex.slice(i, i + 2), 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function normaliseHex(color: string): string {
  const c = color.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  throw new Error(`not a hex colour: ${color}`);
}

/** WCAG relative luminance of a `#rgb` or `#rrggbb` colour. */
export function relativeLuminance(color: string): number {
  const hex = normaliseHex(color);
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

/** WCAG contrast ratio of two colours, from 1 to 21. */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/** The minimum contrast ratio for text (WCAG 2.1 AA, normal text). */
export const MIN_CONTRAST = 4.5;

export type ThemeContrastPair = "text" | "heading" | "link" | "button" | "footer";
export type ThemeContrast = { pair: ThemeContrastPair; foreground: string; background: string; ratio: number; ok: boolean };

/**
 * The text-on-background pairs of a theme with their WCAG ratio: body text, headings and links on
 * the content background, the button's text on the button, and the legal footer on the page
 * background. `ok` is AA for normal text (4.5:1).
 */
export function themeContrast(theme: EmailTheme): ThemeContrast[] {
  const pairs: [ThemeContrastPair, string, string][] = [
    ["text", theme.text, theme.contentBackground],
    ["heading", theme.heading, theme.contentBackground],
    ["link", theme.link, theme.contentBackground],
    ["button", theme.buttonText, theme.button],
    ["footer", FOOTER_TEXT_COLOR, theme.pageBackground],
  ];
  return pairs.map(([pair, foreground, background]) => {
    const ratio = contrastRatio(foreground, background);
    return { pair, foreground, background, ratio, ok: ratio >= MIN_CONTRAST };
  });
}
