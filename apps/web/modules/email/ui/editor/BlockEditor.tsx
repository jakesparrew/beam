"use client";
/**
 * The three-pane visual block editor of `/admin/templates/[id]` and the campaign editor (email
 * spec section 5; owner's review: "fully buildable like Mailchimp, with input from the platform"):
 *
 * - left, the palette: block types, and "BEAM content" (upcoming events and sessions, shop
 *   products, webinars); press an entry to add it after the selected block or drag it anywhere;
 * - middle, the canvas per locale tab (completeness badge, desktop or mobile width): the email
 *   itself, typed in and rearranged in place;
 * - right, the inspector of the selected block.
 *
 * Subject and preheader per locale; the token and merge-field picker; accessibility and card
 * warnings per block; publish (`email.send`) with the validation list (`locale: path: problem`,
 * scrolled into view); live preview as Lead, Customer or Member; test send. A stale draft answers
 * `conflict` and the editor offers a reload.
 *
 * Every change of the draft (blocks of every language, subject, preview text) is one state in an
 * undo history: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z (or Ctrl+Y) and two buttons. The draft is saved 10
 * seconds after it stops matching the saved state, whatever made it differ, an undo included.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Tabs, TabsList, TabsTrigger } from "@beam/ui";
import { walkBlocks, type Block, type BlockDocument, type LocaleCompleteness } from "@beam/core/email";
import { LOCALES, type Locale, type LocalizedText } from "@beam/core/i18n";
import { previewTemplate, publishTemplateVersion, resolveEmailContent, saveTemplateDraft, sendTestEmail, uploadImage } from "../../actions";
import { BlockCanvas, type CanvasChange } from "./BlockCanvas";
import { BlockInspector } from "./BlockInspector";
import { BlockPalette } from "./BlockPalette";
import { ContentLibrary } from "./ContentLibrary";
import { cloneWithNewIds, editorReducer, editorState, findBlock, insertBlock, newBlock, newContentBlock, placeAfter, PLACEHOLDER_ID, replaceBlock } from "./doc-ops";
import { Icon } from "./icons";
import { PreviewFrame, type PreviewData } from "./PreviewFrame";
import { cardKey, lab, type ContentCards, type ContentItem, type DragPayload, type EditorLabels } from "./shared";
import { TestSendDialog } from "./TestSendDialog";
import { TokenPicker } from "./TokenPicker";

/** Autosave interval of the draft (spec section 5). */
export const AUTOSAVE_MS = 10_000;

export type BlockEditorProps = {
  templateId: string;
  canPublish: boolean;
  canReadPersons: boolean;
  initial: {
    subject: LocalizedText;
    preheader: LocalizedText;
    document: BlockDocument;
    draftUpdatedAt: string;
    completeness: LocaleCompleteness[];
    hasDraft: boolean;
    hasCurrent: boolean;
  };
  mergeFields: readonly string[];
  localeNames: Record<Locale, string>;
  defaultTo: string;
  labels: EditorLabels;
};

type Problem = { key: string; value: string };
type Warn = { code: string; locale: string; blockId?: string; detail?: string };

function issueText(labels: EditorLabels, p: Problem): string {
  const [locale, ...rest] = p.key.split(":");
  const path = rest.join(":");
  const problem = labels[`problem_${p.value}`] ? lab(labels, `problem_${p.value}`) : p.value;
  return path ? `${locale}: ${path}: ${problem}` : `${p.key}: ${problem}`;
}

/** The time of a change, read when it happens (in an event handler, never while rendering): it folds quick typing into one undo step. */
const clock = () => Date.now();
const NO_BLOCKS: readonly Block[] = [];
const NO_CARDS: ContentCards = {};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The `<kind>:<id>` of every product, session and webinar the blocks point at. */
function contentKeys(blocks: readonly Block[]): string[] {
  const keys = new Set<string>();
  walkBlocks(blocks, (b) => {
    const ref = b.type === "product" ? cardKey("product", b.productId) : b.type === "event" ? cardKey("event", b.sessionId) : b.type === "webinar" ? cardKey("webinar", b.webinarId) : null;
    if (ref && !ref.endsWith(PLACEHOLDER_ID)) keys.add(ref);
  });
  return [...keys].sort();
}

export function BlockEditor(props: BlockEditorProps) {
  const { labels, templateId } = props;
  const router = useRouter();
  const [state, dispatch] = useReducer(editorReducer, props.initial, (initial) => editorState({ subject: initial.subject, preheader: initial.preheader, document: initial.document }, "nl-BE"));
  const { history, locale, selectedId } = state;
  const present = history.present;
  const { subject, preheader, document: doc } = present;
  /** The state the server holds: the draft is dirty while the present is another one. */
  const [saved, setSaved] = useState(present);
  const dirty = present !== saved;
  const [saving, setSaving] = useState(false);
  const [draftUpdatedAt, setDraftUpdatedAt] = useState<string>(props.initial.draftUpdatedAt);
  const [completeness, setCompleteness] = useState<LocaleCompleteness[]>(props.initial.completeness);
  const [problems, setProblems] = useState<{ title: string; items: Problem[] } | null>(null);
  const [warnings, setWarnings] = useState<Warn[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [persona, setPersona] = useState<"lead" | "customer" | "member">("lead");
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [hasDraft, setHasDraft] = useState(props.initial.hasDraft);
  const [canvasWidth, setCanvasWidth] = useState<600 | 375>(600);
  /** The cards of what the blocks point at, per locale (titles are in the locale's language). */
  const [cards, setCards] = useState<Partial<Record<Locale, Record<string, ContentItem | null>>>>({});
  const problemsRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragPayload | null>(null);

  const blocks = doc.locales[locale] ?? NO_BLOCKS;
  const selected = selectedId ? findBlock(blocks, selectedId) : null;
  const localeCards = cards[locale] ?? NO_CARDS;
  const disabled = conflict;

  const changeBlocks = (next: readonly Block[], change: CanvasChange = {}) => dispatch({ type: "blocks", blocks: next, ...change, now: clock() });
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);

  const save = useCallback(async (): Promise<string | null> => {
    if (conflict) return null;
    setSaving(true);
    try {
      const result = await saveTemplateDraft({ templateId, draftUpdatedAt, subject: present.subject, preheader: present.preheader, document: present.document });
      if (result.ok) {
        const at = new Date(result.data.updatedAt).toISOString();
        setDraftUpdatedAt(at);
        setCompleteness(result.data.completeness);
        setSaved(present);
        setHasDraft(true);
        return at;
      }
      if (result.error.code === "conflict") setConflict(true);
      else setProblems({ title: lab(labels, "save_failed"), items: Object.entries(result.error.fields ?? { [result.error.message]: result.error.message }).map(([key, value]) => ({ key, value })) });
      return null;
    } finally {
      setSaving(false);
    }
  }, [conflict, templateId, draftUpdatedAt, present, labels]);

  // Autosave: 10 seconds after the draft stops matching the saved state. The timer does not start
  // over on every keystroke, and a change made while a save is under way is saved by the next one.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    if (!dirty || saving || conflict) return;
    const timer = setTimeout(() => void saveRef.current(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [dirty, saving, conflict]);

  // Undo and redo for the whole editor. A field outside it, or one that is not part of the draft
  // (a search box), keeps the browser's own undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const isRedo = (key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey && !e.metaKey);
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !(key === "z" || isRedo)) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      const typing = !!el?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
      if (el && typing && (!rootRef.current?.contains(el) || el.closest("[data-native-undo]"))) return;
      e.preventDefault();
      if (isRedo) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  // The cards of the products, sessions and webinars the open locale points at, asked once each.
  const missing = useMemo(() => contentKeys(blocks).filter((key) => !(key in localeCards)), [blocks, localeCards]).join(",");
  useEffect(() => {
    if (!missing) return;
    let live = true;
    const keys = missing.split(",");
    const idsOf = (kind: string) => keys.filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(kind.length + 1)).filter((id) => UUID.test(id));
    const settle = (found: ContentItem[]) => {
      if (!live) return;
      setCards((c) => ({ ...c, [locale]: { ...Object.fromEntries(keys.map((k) => [k, null])), ...c[locale], ...Object.fromEntries(found.map((item) => [cardKey(item.kind, item.id), item])) } }));
    };
    resolveEmailContent({ locale, productIds: idsOf("product"), sessionIds: idsOf("event"), webinarIds: idsOf("webinar") })
      .then((result) => settle(result.ok ? result.data : []))
      .catch(() => settle([]));
    return () => {
      live = false;
    };
  }, [locale, missing]);
  const rememberCard = useCallback((item: ContentItem) => setCards((c) => ({ ...c, [locale]: { ...c[locale], [cardKey(item.kind, item.id)]: item } })), [locale]);

  async function publish() {
    setProblems(null);
    setNotice(null);
    const at = dirty ? await save() : draftUpdatedAt;
    if (!at) return;
    const result = await publishTemplateVersion({ templateId, draftUpdatedAt: at });
    if (result.ok) {
      setWarnings(result.data.warnings);
      setNotice(lab(labels, "published", { version: result.data.version }));
      setHasDraft(false);
      router.refresh();
      return;
    }
    if (result.error.code === "conflict") return setConflict(true);
    setProblems({
      title: lab(labels, `publish_${result.error.message}`),
      items: Object.entries(result.error.fields ?? {}).map(([key, value]) => ({ key, value })),
    });
    requestAnimationFrame(() => problemsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function refreshPreview() {
    if (dirty && !(await save())) return;
    setPreviewing(true);
    try {
      const result = await previewTemplate({ templateId, use: "draft", locale, as: { sample: persona } });
      if (result.ok && result.data) {
        setPreview(result.data);
        setWarnings(result.data.warnings);
      }
    } finally {
      setPreviewing(false);
    }
  }

  /** A new block after the selected one (a press in the palette or the library), else at the end. */
  const addAfterSelected = (block: Block) => changeBlocks(insertBlock(blocks, placeAfter(blocks, selectedId, block.type), block), { select: block.id, focus: true });
  const copyFrom = (from: Locale) => changeBlocks((doc.locales[from] ?? []).map((b) => cloneWithNewIds(b)));
  const warnedIds = new Set(warnings.filter((w) => w.locale === locale && w.blockId).map((w) => w.blockId!));
  const blockWarnings = selected ? [...new Set(warnings.filter((w) => w.blockId === selected.id && w.locale === locale).map((w) => lab(labels, `warning_${w.code}`)))] : [];
  const missingOf = (l: Locale) => completeness.find((c) => c.locale === l)?.missing.length ?? 0;
  const pane = "lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto";

  return (
    <div className="grid gap-4" data-testid="block-editor" ref={rootRef}>
      {conflict ? (
        <Alert variant="destructive">
          <AlertTitle>{lab(labels, "conflict")}</AlertTitle>
          <AlertDescription>
            <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
              {lab(labels, "reload")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => void save()} disabled={saving || disabled || !dirty} data-testid="save-draft">
          {saving ? lab(labels, "saving") : lab(labels, "save_draft")}
        </Button>
        {props.canPublish ? (
          <Button type="button" variant="default" onClick={() => void publish()} disabled={saving || disabled} data-testid="publish">
            {lab(labels, "publish")}
          </Button>
        ) : null}
        <TestSendDialog
          templateId={templateId}
          defaultTo={props.defaultTo}
          hasDraft={hasDraft}
          hasCurrent={props.initial.hasCurrent}
          canReadPersons={props.canReadPersons}
          localeNames={props.localeNames}
          sendTestEmail={sendTestEmail}
          labels={labels}
          disabled={disabled}
        />
        <Button variant="ghost" asChild>
          <Link href={`/admin/templates/${templateId}/preview`}>{lab(labels, "open_preview")}</Link>
        </Button>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {dirty ? lab(labels, "unsaved") : lab(labels, "saved")}
        </span>
      </div>
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}
      {problems ? (
        <div ref={problemsRef}>
          <Alert variant="destructive" data-testid="publish-problems">
            <AlertTitle>{problems.title}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4 text-sm">
                {problems.items.map((p) => (
                  <li key={p.key}>{issueText(labels, p)}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      <Tabs value={locale} onValueChange={(v) => dispatch({ type: "locale", locale: v as Locale })}>
        <TabsList>
          {LOCALES.map((l) => (
            <TabsTrigger key={l} value={l} data-locale={l}>
              {props.localeNames[l]}{" "}
              {missingOf(l) ? <Badge variant="destructive">{lab(labels, "missing_count", { count: missingOf(l) })}</Badge> : <Badge variant="secondary">{lab(labels, "complete")}</Badge>}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["subject", "preheader"] as const).map((field) => {
          const value = (field === "subject" ? subject : preheader)[locale] ?? "";
          const set = (next: string) => dispatch({ type: "text", field, value: next, now: clock() });
          return (
            <div key={field} className="grid gap-1">
              <Label htmlFor={`field-${field}`}>{lab(labels, field)}</Label>
              <Input id={`field-${field}`} value={value} disabled={disabled} onChange={(e) => set(e.target.value)} />
              <div>
                <TokenPicker mergeFields={props.mergeFields} labels={labels} disabled={disabled} onInsert={(t) => set(`${value}${t}`)} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)_17rem]">
        <aside className={pane}>
          <BlockPalette
            onAdd={(type) => addAfterSelected(newBlock(type, locale))}
            labels={labels}
            disabled={disabled}
            dragRef={dragRef}
            library={<ContentLibrary locale={locale} labels={labels} disabled={disabled} dragRef={dragRef} onSeen={rememberCard} onInsert={(item) => addAfterSelected(newContentBlock(item.kind, item.id, locale))} />}
          />
        </aside>
        <section className="grid min-w-0 content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1" role="group" aria-label={lab(labels, "undo_redo")}>
              <Button type="button" size="sm" variant="outline" className="px-2" aria-label={lab(labels, "undo")} title={lab(labels, "undo")} aria-keyshortcuts="Control+Z Meta+Z" disabled={disabled || !history.past.length} onClick={undo} data-testid="undo">
                <Icon name="undo" />
              </Button>
              <Button type="button" size="sm" variant="outline" className="px-2" aria-label={lab(labels, "redo")} title={lab(labels, "redo")} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" disabled={disabled || !history.future.length} onClick={redo} data-testid="redo">
                <Icon name="redo" />
              </Button>
            </div>
            <div className="flex gap-1" role="group" aria-label={lab(labels, "width")}>
              {([600, 375] as const).map((w) => (
                <Button key={w} type="button" size="sm" variant={canvasWidth === w ? "default" : "outline"} aria-pressed={canvasWidth === w} onClick={() => setCanvasWidth(w)} data-testid={`canvas-width-${w}`}>
                  {lab(labels, w === 600 ? "desktop" : "mobile")}
                </Button>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{lab(labels, "canvas_hint")}</p>
          <BlockCanvas
            // One canvas per language: the editors of another language's blocks do not linger.
            key={locale}
            blocks={blocks}
            selectedId={selectedId}
            onSelect={(id) => dispatch({ type: "select", id })}
            onChange={changeBlocks}
            dragRef={dragRef}
            cards={localeCards}
            locale={locale}
            mergeFields={props.mergeFields}
            focusId={state.focusId}
            warnedIds={warnedIds}
            labels={labels}
            disabled={disabled}
            width={canvasWidth}
          />
          {!blocks.length ? (
            <div className="flex flex-wrap gap-2">
              {LOCALES.filter((l) => l !== locale && (doc.locales[l]?.length ?? 0) > 0).map((l) => (
                <Button key={l} type="button" size="sm" variant="outline" disabled={disabled} onClick={() => copyFrom(l)} data-testid={`copy-from-${l}`}>
                  {lab(labels, "copy_from", { locale: props.localeNames[l] })}
                </Button>
              ))}
            </div>
          ) : null}
        </section>
        <aside className={pane}>
          <BlockInspector
            block={selected}
            onChange={(b) => changeBlocks(replaceBlock(blocks, b.id, b), { tag: `${b.id}:panel` })}
            labels={labels}
            mergeFields={props.mergeFields}
            warnings={blockWarnings}
            uploadImage={uploadImage}
            locale={locale}
            cards={localeCards}
            onCard={rememberCard}
            disabled={disabled}
          />
        </aside>
      </div>
      <section className="grid gap-3 border-t pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">{lab(labels, "live_preview")}</h2>
          <Select value={persona} onValueChange={(v) => setPersona(v as typeof persona)}>
            <SelectTrigger className="w-44" aria-label={lab(labels, "preview_as")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="lead">{lab(labels, "persona_lead")}</SelectItem>
              <SelectItem value="customer">{lab(labels, "persona_customer")}</SelectItem>
              <SelectItem value="member">{lab(labels, "persona_member")}</SelectItem>
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" size="sm" onClick={() => void refreshPreview()} disabled={previewing || disabled} data-testid="refresh-preview">
            {lab(labels, "refresh_preview")}
          </Button>
        </div>
        <PreviewFrame preview={preview} labels={labels} loading={previewing} />
      </section>
    </div>
  );
}
