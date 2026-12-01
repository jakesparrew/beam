"use client";
/**
 * The inspector of the selected block (email spec rules 16 to 22): every field of the block type,
 * the token picker on text fields, image upload through platform's `uploadImage` (files above
 * 2 MB are refused before upload; `image/png|jpeg|gif|webp` only), and the block's accessibility
 * and card warnings (rule 15b) next to the fields they concern. R2 (email-P8): the `webinar`
 * block and the event block's "Show the lead window" switch.
 *
 * Text is typed in place on the canvas; the panel keeps the same fields for headings and buttons
 * (with the token picker) and, for a text block, "Edit as Markdown". A product, event or webinar
 * is chosen with a searchable picker (`ContentPicker`) that shows its title and date or price.
 */
import { useState, type ReactNode } from "react";
import { Alert, AlertDescription, Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Textarea } from "@beam/ui";
import { resolveTheme, UPCOMING_KINDS, UPCOMING_MAX_COUNT, type Block, type BlockType, type ColumnsBlock, type DynamicBlock, type EmailTheme, type UpcomingKind } from "@beam/core/email";
import type { Locale } from "@beam/core/i18n";
import { BlockPalette, LEAF_TYPES } from "./BlockPalette";
import { ContentPicker } from "./ContentLibrary";
import { newBlock, PLACEHOLDER_ID } from "./doc-ops";
import { DynamicBlockEditor } from "./DynamicBlockEditor";
import { BlockIcon } from "./icons";
import { isRoundTripSafe } from "./markdown-doc";
import { cardKey, lab, type ContentCards, type ContentItem, type ContentKind, type EditorLabels } from "./shared";
import { BlockLook } from "./StylePanel";
import { TokenPicker } from "./TokenPicker";

/**
 * Owner: images up to 5 MB may be chosen. Photos (not GIFs, which may be animated) are first
 * scaled in the browser to at most `MAX_IMAGE_WIDTH` pixels wide, twice the 600 px email for sharp
 * screens, which keeps them far under Vercel's 4.5 MB request limit and light in an inbox.
 */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_WIDTH = 1200;

/** `file` scaled to `MAX_IMAGE_WIDTH` and re-encoded in its own type, or `file` itself when that is not smaller. */
async function shrinkImage(file: File): Promise<Blob> {
  if (file.type === "image/gif" || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_WIDTH / bitmap.width);
    if (scale === 1 && file.size < 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export type UploadImage = (form: FormData) => Promise<{ ok: true; data: { fileId: string; url: string } } | { ok: false; error: { code: string; message: string } }>;

export type BlockInspectorProps = {
  block: Block | null;
  onChange: (block: Block) => void;
  labels: EditorLabels;
  mergeFields: readonly string[];
  /** Warning messages of this block (already translated). */
  warnings: readonly string[];
  uploadImage: UploadImage;
  /** The open locale and the cards of what its blocks point at, for the product, event and webinar pickers. */
  locale: Locale;
  cards: ContentCards;
  /** An item was picked: the canvas can draw its card at once. */
  onCard: (item: ContentItem) => void;
  disabled?: boolean;
  /** The document's theme: the block's look is checked against its colours. */
  theme?: Partial<EmailTheme> | null;
};

/** Quick choices for "how far ahead" in an upcoming list, in days. */
const WITHIN_PRESETS = [7, 14, 30] as const;

/** Small line icons for what an upcoming list shows. */
const KIND_ICON: Record<UpcomingKind, string> = {
  events: "M12 3l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 15.4 7 18.2l1.2-5.6L4 8.8l5.6-.6z",
  day_sessions: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  night_sessions: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  webinars: "M3 6h12v12H3zM15 10l6-3v10l-6-3",
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}

function TokenText({ value, onChange, multiline, labels, mergeFields, disabled, label }: { value: string; onChange: (v: string) => void; multiline?: boolean; labels: EditorLabels; mergeFields: readonly string[]; disabled?: boolean; label: string }) {
  const Control = multiline ? Textarea : Input;
  return (
    <Field label={label}>
      <Control value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} {...(multiline ? { rows: 6 } : {})} aria-label={label} />
      <div>
        <TokenPicker mergeFields={mergeFields} labels={labels} disabled={disabled} onInsert={(t) => onChange(`${value}${value && !value.endsWith(" ") ? " " : ""}${t}`)} />
      </div>
    </Field>
  );
}

function ImageUpload({ onUploaded, uploadImage, labels, disabled }: { onUploaded: (fileId: string) => void; uploadImage: UploadImage; labels: EditorLabels; disabled?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Field label={lab(labels, "image_upload")}>
      <Input
        type="file"
        accept={IMAGE_TYPES.join(",")}
        disabled={disabled || busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setError(null);
          if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return setError(lab(labels, "image_type_refused"));
          if (file.size > MAX_UPLOAD_BYTES) return setError(lab(labels, "image_too_large"));
          setBusy(true);
          void shrinkImage(file)
            .then((blob) => {
              const form = new FormData();
              form.set("file", blob, file.name);
              return uploadImage(form);
            })
            .then((result) => (result.ok ? onUploaded(result.data.fileId) : setError(lab(labels, "image_upload_failed"))))
            .catch(() => setError(lab(labels, "image_upload_failed")))
            .finally(() => setBusy(false));
        }}
      />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </Field>
  );
}

function ColumnsEditor({ block, onChange, labels, disabled }: { block: ColumnsBlock; onChange: (b: ColumnsBlock) => void; labels: EditorLabels; disabled?: boolean }) {
  const sum = block.columns.reduce((s, c) => s + c.width, 0);
  const setCount = (n: 2 | 3) => {
    const width = n === 2 ? [50, 50] : [34, 33, 33];
    onChange({ ...block, columns: width.map((w, i) => ({ width: w, blocks: block.columns[i]?.blocks ?? [] })) });
  };
  return (
    <div className="grid gap-3">
      <Field label={lab(labels, "columns_count")}>
        <Select value={String(block.columns.length)} disabled={disabled} onValueChange={(v) => setCount(v === "3" ? 3 : 2)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="2">2</SelectItem>
            <SelectItem value="3">3</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {block.columns.map((c, i) => (
        <div key={i} className="grid gap-2 rounded-md border p-2">
          <Field label={lab(labels, "column_width", { n: i + 1 })}>
            <Input
              type="number"
              min={1}
              max={100}
              value={c.width}
              disabled={disabled}
              onChange={(e) => onChange({ ...block, columns: block.columns.map((x, j) => (j === i ? { ...x, width: Math.max(1, Math.min(100, Number(e.target.value) || 1)) } : x)) })}
            />
          </Field>
          <BlockPalette
            compact
            types={LEAF_TYPES}
            labels={labels}
            disabled={disabled}
            onAdd={(type: BlockType) => onChange({ ...block, columns: block.columns.map((x, j) => (j === i ? { ...x, blocks: [...x.blocks, newBlock(type) as (typeof x.blocks)[number]] } : x)) })}
          />
        </div>
      ))}
      {sum !== 100 ? <p className="text-xs text-destructive">{lab(labels, "column_widths_sum", { sum })}</p> : null}
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={block.stackOnMobile} disabled={disabled} onCheckedChange={(v) => onChange({ ...block, stackOnMobile: v })} />
        {lab(labels, "stack_on_mobile")}
      </label>
    </div>
  );
}

export function BlockInspector({ block, onChange, labels, mergeFields, warnings, uploadImage, locale, cards, onCard, disabled, theme }: BlockInspectorProps) {
  /** The text block whose Markdown is open in the panel. */
  const [markdownOf, setMarkdownOf] = useState<string | null>(null);
  if (!block) return <p className="text-sm text-muted-foreground">{lab(labels, "inspector_empty")}</p>;
  const text = (label: string, value: string, set: (v: string) => void, multiline = false) => (
    <TokenText label={label} value={value} onChange={set} multiline={multiline} labels={labels} mergeFields={mergeFields} disabled={disabled} />
  );
  /** The searchable picker of a product, event or webinar block (the same list as the BEAM content library). */
  const picker = (kind: ContentKind, id: string, set: (id: string) => void) => (
    <Field label={lab(labels, `field_${kind}`)}>
      <ContentPicker
        // A picker per block: the search of one block does not linger in the next.
        key={block.id}
        kind={kind}
        value={id === PLACEHOLDER_ID ? null : id}
        chosen={id === PLACEHOLDER_ID ? null : cards[cardKey(kind, id)]}
        locale={locale}
        labels={labels}
        disabled={disabled}
        onPick={(item) => {
          onCard(item);
          set(item.id);
        }}
        onClear={() => set(PLACEHOLDER_ID)}
      />
    </Field>
  );
  let body: ReactNode = null;
  switch (block.type) {
    case "heading":
      body = (
        <>
          <Field label={lab(labels, "heading_level")}>
            <Select value={String(block.level)} disabled={disabled} onValueChange={(v) => onChange({ ...block, level: Number(v) as 1 | 2 | 3 })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[1, 2, 3].map((l) => (
                  <SelectItem key={l} value={String(l)}>{`H${l}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {text(lab(labels, "field_text"), block.text, (v) => onChange({ ...block, text: v }))}
        </>
      );
      break;
    case "text": {
      // Typed in place on the canvas; the Markdown stays reachable, and is the only way in for a
      // text the visual editor could not keep as it is.
      const forced = !isRoundTripSafe(block.markdown);
      const open = forced || markdownOf === block.id;
      body = (
        <>
          <p className="text-xs text-muted-foreground">{lab(labels, forced ? "markdown_only" : "text_inline_help")}</p>
          {forced ? null : (
            <div>
              <Button type="button" size="sm" variant="outline" aria-expanded={open} onClick={() => setMarkdownOf(open ? null : block.id)} data-testid="edit-as-markdown">
                {lab(labels, open ? "hide_markdown" : "edit_markdown")}
              </Button>
            </div>
          )}
          {open ? (
            <>
              {text(lab(labels, "field_markdown"), block.markdown, (v) => onChange({ ...block, markdown: v }), true)}
              <p className="text-xs text-muted-foreground">{lab(labels, "markdown_help")}</p>
            </>
          ) : null}
        </>
      );
      break;
    }
    case "image":
      body = (
        <>
          {block.fileId !== PLACEHOLDER_ID ? (
            // eslint-disable-next-line @next/next/no-img-element -- the uploaded image as it is stored
            <img src={`/api/public/files/${block.fileId}`} alt="" className="max-h-40 w-full rounded-md border border-border object-contain bg-muted" />
          ) : null}
          <ImageUpload uploadImage={uploadImage} labels={labels} disabled={disabled} onUploaded={(fileId) => onChange({ ...block, fileId })} />
          {text(lab(labels, "field_alt"), block.alt, (v) => onChange({ ...block, alt: v }))}
          <p className="text-xs text-muted-foreground">{lab(labels, "alt_help")}</p>
          <Field label={lab(labels, "field_href")}>
            <Input value={block.href ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value.trim() ? { ...block, href: e.target.value.trim() } : (({ href: _h, ...rest }) => rest)(block))} />
          </Field>
          <Field label={lab(labels, "field_width")}>
            <Input type="number" min={100} max={600} value={block.width ?? 600} disabled={disabled} onChange={(e) => onChange({ ...block, width: Math.max(100, Math.min(600, Number(e.target.value) || 600)) })} />
          </Field>
        </>
      );
      break;
    case "button":
      body = (
        <>
          {text(lab(labels, "field_label"), block.label, (v) => onChange({ ...block, label: v }))}
          <Field label={lab(labels, "field_href")}>
            <Input value={block.href} disabled={disabled} onChange={(e) => onChange({ ...block, href: e.target.value.trim() })} />
          </Field>
          <Field label={lab(labels, "field_style")}>
            <Select value={block.style} disabled={disabled} onValueChange={(v) => onChange({ ...block, style: v as "primary" | "secondary" })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="primary">{lab(labels, "style_primary")}</SelectItem>
                <SelectItem value="secondary">{lab(labels, "style_secondary")}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </>
      );
      break;
    case "spacer":
      body = (
        <Field label={lab(labels, "field_height")}>
          <Input type="number" min={8} max={64} value={block.height} disabled={disabled} onChange={(e) => onChange({ ...block, height: Math.max(8, Math.min(64, Number(e.target.value) || 8)) })} />
        </Field>
      );
      break;
    case "product":
      body = (
        <>
          {picker("product", block.productId, (productId) => onChange({ ...block, productId }))}
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={block.showPrice} disabled={disabled} onCheckedChange={(v) => onChange({ ...block, showPrice: v })} />
            {lab(labels, "show_price")}
          </label>
          {text(lab(labels, "field_cta"), block.ctaLabel, (v) => onChange({ ...block, ctaLabel: v }))}
        </>
      );
      break;
    case "event":
      body = (
        <>
          {picker("event", block.sessionId, (sessionId) => onChange({ ...block, sessionId }))}
          {text(lab(labels, "field_cta"), block.ctaLabel, (v) => onChange({ ...block, ctaLabel: v }))}
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={block.showLeadWindow === true}
              disabled={disabled}
              aria-describedby={`lead-window-help-${block.id}`}
              onCheckedChange={(v) => onChange({ ...block, showLeadWindow: v })}
            />
            {lab(labels, "show_lead_window")}
          </label>
          <p id={`lead-window-help-${block.id}`} className="text-xs text-muted-foreground">
            {lab(labels, "show_lead_window_help")}
          </p>
        </>
      );
      break;
    case "webinar":
      body = (
        <>
          {picker("webinar", block.webinarId, (webinarId) => onChange({ ...block, webinarId }))}
          {text(lab(labels, "field_cta"), block.ctaLabel, (v) => onChange({ ...block, ctaLabel: v }))}
        </>
      );
      break;
    case "upcoming": {
      const within = block.withinDays;
      const preset = within === undefined ? "any" : WITHIN_PRESETS.includes(within as (typeof WITHIN_PRESETS)[number]) ? String(within) : "custom";
      const setWithin = (days: number | undefined) => onChange(days ? { ...block, withinDays: Math.min(365, Math.max(1, days)) } : (({ withinDays: _w, ...rest }) => rest)(block));
      const chip = (on: boolean) =>
        `rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${on ? "border-[#c9973a] bg-[#c9973a]/10 text-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`;
      body = (
        <>
          {/* What the block will do, in one sentence, before the settings. */}
          <p className="rounded-lg bg-muted px-3 py-2.5 text-sm" data-testid="upcoming-sentence">
            {lab(labels, "upcoming_sentence", {
              count: block.count,
              kind: lab(labels, `upcoming_kind_lc_${block.kind}`),
              when: within ? lab(labels, "upcoming_when_days", { days: within }) : lab(labels, "upcoming_when_any"),
            })}
          </p>
          <Field label={lab(labels, "upcoming_kind")}>
            <div role="radiogroup" aria-label={lab(labels, "upcoming_kind")} className="grid grid-cols-2 gap-2" data-testid="upcoming-kind">
              {UPCOMING_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={block.kind === kind}
                  disabled={disabled}
                  onClick={() => onChange({ ...block, kind })}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition ${block.kind === kind ? "border-[#c9973a] bg-[#c9973a]/10 text-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={KIND_ICON[kind]} />
                  </svg>
                  {lab(labels, `upcoming_kind_${kind}`)}
                </button>
              ))}
            </div>
          </Field>
          <Field label={lab(labels, "upcoming_count")}>
            <div role="radiogroup" aria-label={lab(labels, "upcoming_count")} className="flex gap-1.5" data-testid="upcoming-count">
              {Array.from({ length: UPCOMING_MAX_COUNT }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" role="radio" aria-checked={block.count === n} disabled={disabled} onClick={() => onChange({ ...block, count: n })} className={`${chip(block.count === n)} w-9 tabular-nums`}>
                  {n}
                </button>
              ))}
            </div>
          </Field>
          <Field label={lab(labels, "upcoming_within")}>
            <div role="radiogroup" aria-label={lab(labels, "upcoming_within")} className="flex flex-wrap gap-1.5" data-testid="upcoming-within">
              <button type="button" role="radio" aria-checked={preset === "any"} disabled={disabled} onClick={() => setWithin(undefined)} className={chip(preset === "any")}>
                {lab(labels, "upcoming_within_any")}
              </button>
              {WITHIN_PRESETS.map((d) => (
                <button key={d} type="button" role="radio" aria-checked={preset === String(d)} disabled={disabled} onClick={() => setWithin(d)} className={chip(preset === String(d))}>
                  {lab(labels, "upcoming_within_days", { days: d })}
                </button>
              ))}
              <button type="button" role="radio" aria-checked={preset === "custom"} disabled={disabled} onClick={() => setWithin(preset === "custom" ? within : 60)} className={chip(preset === "custom")}>
                {lab(labels, "upcoming_within_custom")}
              </button>
            </div>
            {preset === "custom" ? (
              <Input
                type="number"
                min={1}
                max={365}
                value={within ?? ""}
                disabled={disabled}
                aria-label={lab(labels, "upcoming_within_custom_days")}
                className="mt-1.5 w-28"
                onChange={(e) => setWithin(Math.round(Number(e.target.value)) || undefined)}
              />
            ) : null}
          </Field>
          {text(lab(labels, "field_cta"), block.ctaLabel, (v) => onChange({ ...block, ctaLabel: v }))}
          <p className="text-xs text-muted-foreground">{lab(labels, "upcoming_help")}</p>
        </>
      );
      break;
    }
    case "promotion":
      body = (
        <>
          {picker("promotion", block.promotionId, (promotionId) => onChange({ ...block, promotionId }))}
          {text(lab(labels, "promotion_text"), block.text, (v) => onChange({ ...block, text: v }))}
          <p className="text-xs text-muted-foreground">{lab(labels, "promotion_help")}</p>
        </>
      );
      break;
    case "columns":
      body = <ColumnsEditor block={block} onChange={onChange} labels={labels} disabled={disabled} />;
      break;
    case "dynamic":
      body = <DynamicBlockEditor block={block} onChange={(b: DynamicBlock) => onChange(b)} labels={labels} disabled={disabled} />;
      break;
    case "divider":
      body = <p className="text-sm text-muted-foreground">{lab(labels, "divider_help")}</p>;
      break;
  }
  return (
    <div className="grid gap-4" aria-label={lab(labels, "inspector")} data-testid="block-inspector">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <BlockIcon type={block.type} className="size-5 shrink-0 text-muted-foreground" />
        {lab(labels, `type_${block.type}`)}
      </h2>
      {warnings.length ? (
        <Alert>
          <AlertDescription>
            <ul className="list-disc pl-4 text-xs">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      {body}
      <BlockLook block={block} onChange={onChange} theme={resolveTheme(theme)} labels={labels} disabled={disabled} />
    </div>
  );
}
