"use client";
/**
 * The look of an email in the builder (owner's review: a mail must be stylable).
 *
 * - `ThemePanel`, the "Style" tab of the panel: the colours of the whole email (page and content
 *   background, text, headings, links, button and button text), the button shape and the font. A
 *   plain warning names every text-on-background pair below WCAG AA (4.5:1).
 * - `BlockLook`, the last part of a block's settings: alignment (heading, text, image, button),
 *   space above and below on a small scale, and an optional background colour.
 * - `ColorField`: a colour as a swatch picker, a hex value typed as text (the text alternative of
 *   the picker) and the BEAM palette one press away.
 *
 * Every change goes back through `onChange` into the draft, so the canvas shows it at once and
 * undo covers it.
 */
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle, Button, cn, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@beam/ui";
import {
  BLOCK_ALIGNS,
  BLOCK_SPACES,
  BRAND_SWATCHES,
  BUTTON_RADIUS,
  BUTTON_SHAPES,
  contrastRatio,
  DEFAULT_THEME,
  EMAIL_FONT_KEYS,
  EMAIL_FONTS,
  MIN_CONTRAST,
  THEME_COLOR_KEYS,
  themeContrast,
  type Block,
  type BlockAlign,
  type BlockSpace,
  type EmailFont,
  type EmailTheme,
} from "@beam/core/email";
import { Icon } from "./icons";
import { lab, type EditorLabels } from "./shared";

/** Font names are proper names: the same in every language. */
const FONT_NAMES: Record<EmailFont, string> = { poppins: "Poppins (BEAM)", arial: "Arial", verdana: "Verdana", trebuchet: "Trebuchet MS", georgia: "Georgia" };
const SWATCH_NAMES = ["navy", "gold", "cream", "sand", "black", "white"] as const;
const GROUP_LABEL = "text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase";

/** `#rrggbb` in lower case from what was typed (`#RGB`, `rrggbb`, ...); null while it is not a colour yet. */
export function parseHex(raw: string): string | null {
  const c = raw.trim().toLowerCase().replace(/^#?/, "#");
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  return null;
}

export type ColorFieldProps = {
  label: string;
  /** The colour, or null when none is set (only with `allowNone`). */
  value: string | null;
  onChange: (hex: string | null) => void;
  labels: EditorLabels;
  disabled?: boolean;
  /** The colour may be cleared (a block's background). */
  allowNone?: boolean;
  name: string;
};

export function ColorField({ label, value, onChange, labels, disabled, allowNone, name }: ColorFieldProps) {
  /** What is being typed, while it differs from the colour: a half-typed value is not a colour yet. */
  const [draft, setDraft] = useState<string | null>(null);
  const current = value?.toLowerCase() ?? null;
  return (
    <div className="grid gap-1.5" data-color-field={name}>
      <span className="text-xs font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={current ?? "#ffffff"}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          aria-label={lab(labels, "color_pick", { name: label })}
          title={lab(labels, "color_pick", { name: label })}
          className="size-8 shrink-0 cursor-pointer rounded-md border bg-card p-0.5 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
        />
        <Input
          value={draft ?? current ?? ""}
          placeholder={allowNone ? lab(labels, "color_none") : "#rrggbb"}
          maxLength={7}
          spellCheck={false}
          disabled={disabled}
          aria-label={lab(labels, "color_hex", { name: label })}
          aria-invalid={draft !== null && draft.trim() !== "" && !parseHex(draft)}
          onChange={(e) => {
            setDraft(e.target.value);
            const hex = parseHex(e.target.value);
            if (hex) onChange(hex);
            else if (allowNone && !e.target.value.trim()) onChange(null);
          }}
          onBlur={() => setDraft(null)}
          className="h-8 w-24 font-mono text-xs"
        />
        {allowNone && current ? (
          <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" disabled={disabled} onClick={() => onChange(null)} data-testid={`color-none-${name}`}>
            {lab(labels, "color_clear")}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={lab(labels, "color_swatches", { name: label })}>
        {BRAND_SWATCHES.map((hex, i) => {
          const swatch = `${lab(labels, `swatch_${SWATCH_NAMES[i]}`)} ${hex}`;
          return (
            <button
              key={hex}
              type="button"
              disabled={disabled}
              aria-label={swatch}
              title={swatch}
              aria-pressed={current === hex}
              data-swatch={hex}
              onClick={() => onChange(hex)}
              className={cn("size-6 rounded-full border border-foreground/15 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:opacity-50", current === hex && "ring-2 ring-ring ring-offset-1")}
              style={{ background: hex }}
            />
          );
        })}
      </div>
    </div>
  );
}

export type ThemePanelProps = {
  theme: EmailTheme;
  /** The whole theme after a change, and the field that changed (quick changes of one field are one undo step). */
  onChange: (theme: EmailTheme, field: keyof EmailTheme) => void;
  labels: EditorLabels;
  disabled?: boolean;
};

export function ThemePanel({ theme, onChange, labels, disabled }: ThemePanelProps) {
  const failing = themeContrast(theme).filter((c) => !c.ok);
  const isDefault = (Object.keys(DEFAULT_THEME) as (keyof EmailTheme)[]).every((k) => theme[k].toLowerCase() === DEFAULT_THEME[k]);
  return (
    <div className="grid gap-5" data-testid="theme-panel">
      {failing.length ? (
        <Alert data-testid="contrast-warning">
          <AlertTitle>{lab(labels, "contrast_title")}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4 text-xs">
              {failing.map((c) => (
                <li key={c.pair} data-contrast-pair={c.pair}>
                  {lab(labels, `contrast_${c.pair}`, { ratio: c.ratio.toFixed(1) })}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <section className="grid gap-4" aria-label={lab(labels, "theme_colors")}>
        <h3 className={GROUP_LABEL}>{lab(labels, "theme_colors")}</h3>
        {THEME_COLOR_KEYS.map((key) => (
          <ColorField key={key} name={key} label={lab(labels, `theme_${key}`)} value={theme[key]} labels={labels} disabled={disabled} onChange={(hex) => hex && onChange({ ...theme, [key]: hex }, key)} />
        ))}
      </section>
      <section className="grid gap-2" aria-label={lab(labels, "theme_buttonShape")}>
        <h3 className={GROUP_LABEL}>{lab(labels, "theme_buttonShape")}</h3>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={lab(labels, "theme_buttonShape")}>
          {BUTTON_SHAPES.map((shape) => (
            <button
              key={shape}
              type="button"
              disabled={disabled}
              aria-pressed={theme.buttonShape === shape}
              data-button-shape={shape}
              onClick={() => onChange({ ...theme, buttonShape: shape }, "buttonShape")}
              className={cn("grid justify-items-center gap-1.5 rounded-xl border bg-card px-1 py-2 text-xs outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", theme.buttonShape === shape && "border-ring ring-1 ring-ring")}
            >
              <span className="block h-4 w-10" style={{ background: theme.button, borderRadius: Math.min(BUTTON_RADIUS[shape], 8) }} aria-hidden="true" />
              {lab(labels, `shape_${shape}`)}
            </button>
          ))}
        </div>
      </section>
      <section className="grid gap-2" aria-label={lab(labels, "theme_font")}>
        <h3 className={GROUP_LABEL}>{lab(labels, "theme_font")}</h3>
        <Select value={theme.font} disabled={disabled} onValueChange={(v) => onChange({ ...theme, font: v as EmailFont }, "font")}>
          <SelectTrigger aria-label={lab(labels, "theme_font")} data-testid="theme-font">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="admin-theme">
            {EMAIL_FONT_KEYS.map((font) => (
              <SelectItem key={font} value={font}>
                <span style={{ fontFamily: EMAIL_FONTS[font] }}>{FONT_NAMES[font]}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </section>
      <div>
        <Button type="button" size="sm" variant="outline" disabled={disabled || isDefault} onClick={() => onChange({ ...DEFAULT_THEME }, "font")} data-testid="theme-reset">
          {lab(labels, "theme_reset")}
        </Button>
      </div>
    </div>
  );
}

type Option = "align" | "spaceAbove" | "spaceBelow" | "background";
const ALIGNABLE: readonly Block["type"][] = ["heading", "text", "image", "button"];
const ALIGN_ICON = { left: "alignLeft", center: "alignCenter", right: "alignRight" } as const;

/** `block` with one option set, or without it when `value` is undefined (absent means the block type's own). */
export function withOption<B extends Block>(block: B, key: Option, value: string | undefined): B {
  const rest: Record<string, unknown> = { ...block };
  delete rest[key];
  return (value === undefined ? rest : { ...rest, [key]: value }) as B;
}

export type BlockLookProps = {
  block: Block;
  onChange: (block: Block) => void;
  /** The email's theme: the colour the block's text has on its background. */
  theme: EmailTheme;
  labels: EditorLabels;
  disabled?: boolean;
};

export function BlockLook({ block, onChange, theme, labels, disabled }: BlockLookProps) {
  if (block.type === "dynamic") return null;
  const look = block as { align?: BlockAlign; spaceAbove?: BlockSpace; spaceBelow?: BlockSpace; background?: string };
  const canAlign = ALIGNABLE.includes(block.type);
  const canSpace = block.type !== "spacer";
  const hasText = block.type !== "image" && block.type !== "button" && block.type !== "divider" && block.type !== "spacer";
  const ratio = look.background && hasText ? contrastRatio(block.type === "heading" ? theme.heading : theme.text, look.background) : null;
  const choice = (pressed: boolean) => cn("h-8 min-w-8 rounded-md border px-2 text-xs outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", pressed ? "border-ring bg-muted font-medium" : "bg-card");
  return (
    <section className="grid gap-4 border-t pt-4" aria-label={lab(labels, "look")} data-testid="block-look">
      <h3 className={GROUP_LABEL}>{lab(labels, "look")}</h3>
      {canAlign ? (
        <div className="grid gap-1.5">
          <span className="text-xs font-medium">{lab(labels, "align")}</span>
          <div className="flex gap-1" role="group" aria-label={lab(labels, "align")}>
            {BLOCK_ALIGNS.map((a) => (
              <button
                key={a}
                type="button"
                disabled={disabled}
                aria-label={lab(labels, `align_${a}`)}
                title={lab(labels, `align_${a}`)}
                aria-pressed={look.align === a}
                data-align={a}
                // Pressing the chosen one again goes back to the block type's own alignment.
                onClick={() => onChange(withOption(block, "align", look.align === a ? undefined : a))}
                className={cn(choice(look.align === a), "flex items-center justify-center")}
              >
                <Icon name={ALIGN_ICON[a]} />
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {canSpace
        ? (["spaceAbove", "spaceBelow"] as const).map((key) => (
            <div key={key} className="grid gap-1.5">
              <span className="text-xs font-medium">{lab(labels, key === "spaceAbove" ? "space_above" : "space_below")}</span>
              <div className="flex gap-1" role="group" aria-label={lab(labels, key === "spaceAbove" ? "space_above" : "space_below")} data-space={key}>
                <button type="button" disabled={disabled} aria-pressed={!look[key]} onClick={() => onChange(withOption(block, key, undefined))} className={choice(!look[key])} data-space-value="auto">
                  {lab(labels, "space_auto")}
                </button>
                {BLOCK_SPACES.map((s) => (
                  <button key={s} type="button" disabled={disabled} aria-pressed={look[key] === s} onClick={() => onChange(withOption(block, key, s))} className={choice(look[key] === s)} data-space-value={s}>
                    {lab(labels, `space_${s}`)}
                  </button>
                ))}
              </div>
            </div>
          ))
        : null}
      <ColorField name="background" label={lab(labels, "block_background")} value={look.background ?? null} allowNone labels={labels} disabled={disabled} onChange={(hex) => onChange(withOption(block, "background", hex ?? undefined))} />
      {ratio !== null && ratio < MIN_CONTRAST ? (
        <p className="rounded-md border border-dashed px-2 py-1.5 text-xs" role="status" data-testid="block-contrast-warning">
          {lab(labels, "contrast_block", { ratio: ratio.toFixed(1) })}
        </p>
      ) : null}
    </section>
  );
}
