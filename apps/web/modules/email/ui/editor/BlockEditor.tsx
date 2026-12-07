"use client";
import type { Route } from "next";
/**
 * The full-screen email builder of `/admin/templates/[id]` and of a campaign's Content step
 * (email spec section 5; owner's review: "fully buildable like Mailchimp, with input from the
 * platform"). While it is open it covers the back-office (sidebar and page header included);
 * Escape or the arrow in its top bar closes it and shows the page underneath, which keeps a
 * button to open it again. Closing loses nothing: the draft stays in memory and is saved.
 *
 * - Top bar, one row: close, the name (renamed in place) and its status; the language switch with
 *   a dot on a language that is not complete; desktop or mobile width, undo and redo, the save
 *   state, Preview (as Lead, Customer or Member), Send test, a "more" menu (preview page, version
 *   history) and the primary action (Publish for a template, the next step for a campaign).
 * - The canvas takes the rest: the inbox line (sender, subject, preview text, typed in place) and
 *   the email as recipients get it, BEAM's header and legal footer included.
 * - One panel on the right: the block tiles, "BEAM content" (upcoming events and sessions,
 *   shop products, webinars, promotion codes) and the saved sections to press or drag in, and
 *   the email's style; with a block selected, that block's settings and a way back to the tiles.
 *   The bookmark of a selected block's toolbar saves it as a section, under a name.
 *
 * Every change of the draft (blocks of every language, subject, preview text) is one state in an
 * undo history: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z (or Ctrl+Y) and two buttons. The draft is saved 10
 * seconds after it stops matching the saved state, whatever made it differ, an undo included. A
 * stale draft answers `conflict` and the builder offers a reload.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@beam/ui";
import { compactTheme, resolveTheme, starterDocument, starterInbox, walkBlocks, type Block, type BlockDocument, type LocaleCompleteness } from "@beam/core/email";
import { LOCALES, type Locale, type LocalizedText } from "@beam/core/i18n";
import {
  deleteEmailSection,
  listEmailSections,
  previewTemplate,
  previewUpcomingList,
  publishTemplateVersion,
  renameEmailSection,
  renameTemplate,
  resolveEmailContent,
  saveEmailSection,
  saveTemplateDraft,
  sendTestEmail,
  updateCampaign,
  uploadImage,
} from "../../actions";
import { BlockCanvas, paperOf, type CanvasChange } from "./BlockCanvas";
import { BlockInspector } from "./BlockInspector";
import { BlockPalette } from "./BlockPalette";
import { ContentLibrary } from "./ContentLibrary";
import { cloneWithNewIds, editorReducer, editorState, findBlock, insertBlock, newBlock, newContentBlock, placeAfter, PLACEHOLDER_ID, replaceBlock, sectionContentOf } from "./doc-ops";
import { Icon, type IconName } from "./icons";
import { PreviewFrame, type PreviewData } from "./PreviewFrame";
import { SectionLibrary } from "./SectionLibrary";
import { StarterGallery } from "./StarterGallery";
import { cardKey, lab, upcomingKey, type ContentCards, type ContentItem, type DragPayload, type EditorLabels, type EmailSection, type UpcomingLists } from "./shared";
import { ThemePanel } from "./StylePanel";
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
  /** The top bar: the name, its status, and whose name it is (a template's or a draft campaign's) when it may be changed here. */
  header?: { name: string; status?: string; rename?: { templateId: string } | { campaignId: string; version: number } };
  /** A campaign: the primary action saves and leads to the next step. */
  next?: { href: string; label: string };
  /** What every email carries around the blocks: the sender name of the inbox line and the legal footer per language. */
  frame?: { sender: string; footerHtml: Partial<Record<Locale, string>> };
  /** The version history (rendered on the server), opened from the "more" menu. */
  history?: ReactNode;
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
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** The `<kind>:<id>` of every product, session, webinar and promotion the blocks point at. */
function contentKeys(blocks: readonly Block[]): string[] {
  const keys = new Set<string>();
  walkBlocks(blocks, (b) => {
    const ref =
      b.type === "product"
        ? cardKey("product", b.productId)
        : b.type === "event"
          ? cardKey("event", b.sessionId)
          : b.type === "webinar"
            ? cardKey("webinar", b.webinarId)
            : b.type === "promotion"
              ? cardKey("promotion", b.promotionId)
              : null;
    if (ref && !ref.endsWith(PLACEHOLDER_ID)) keys.add(ref);
  });
  return [...keys].sort();
}

/** An icon-only button of the top bar: the label is its accessible name and its tooltip. */
function IconButton({ icon, label, pressed, className, ...props }: { icon: IconName; label: string; pressed?: boolean } & Omit<ComponentProps<typeof Button>, "children">) {
  return (
    <Button type="button" size="sm" variant="ghost" aria-label={label} title={label} aria-pressed={pressed} className={cn("size-8 shrink-0 p-0", pressed && "bg-muted", className)} {...props}>
      <Icon name={icon} />
    </Button>
  );
}

/**
 * The builder's own chrome, after the owner's back-office references: a light neutral grey
 * workspace, white panels with a hairline border and large corners, a soft grey pill for the
 * active tab, outlined secondary buttons and one solid navy primary. Gold stays for selection and
 * focus. Kept in this module so the back-office shell can change without touching the builder.
 */
const WORKSPACE = "bg-[#f3f3f2]";
const PRIMARY = "bg-[#212842] text-white hover:bg-[#2c3559]";
const PILL_TAB = "h-7 flex-auto rounded-full border-0 px-2.5 text-xs font-medium text-muted-foreground data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none";
const INBOX_FIELD ="h-7 w-full min-w-0 rounded-sm border border-transparent bg-transparent px-1.5 text-sm outline-none placeholder:font-normal placeholder:text-muted-foreground/70 hover:border-border focus:border-ring focus:bg-card disabled:opacity-60";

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
  /** The builder covers the page while open; closed, the page shows a button to open it again. */
  const [open, setOpen] = useState(true);
  /** Narrow screens: the panel lies over the canvas and can be put away. */
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState("blocks");
  /** The selected block for which "Back to blocks" was pressed: the tiles show while it stays selected. */
  const [tilesFor, setTilesFor] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [name, setName] = useState(props.header?.name ?? "");
  const [savedName, setSavedName] = useState(props.header?.name ?? "");
  const rename = props.header?.rename;
  const [campaignVersion, setCampaignVersion] = useState(rename && "campaignId" in rename ? rename.version : 0);
  /** The cards of what the blocks point at, per locale (titles are in the locale's language). */
  const [cards, setCards] = useState<Partial<Record<Locale, Record<string, ContentItem | null>>>>({});
  const [lists, setLists] = useState<UpcomingLists>({});
  /** The saved sections, read when the Sections tab first opens; null until then. */
  const [sections, setSections] = useState<EmailSection[] | null>(null);
  const [sectionsFailed, setSectionsFailed] = useState(false);
  /** The block "Save as section" was pressed on, and the name being typed for it. */
  const [saveTarget, setSaveTarget] = useState<{ block: Block; name: string } | null>(null);
  const [savingSection, setSavingSection] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragPayload | null>(null);

  const blocks = doc.locales[locale] ?? NO_BLOCKS;
  /** The email's look: the document's theme on BEAM's own, for the Style tab and for the canvas. */
  const theme = useMemo(() => resolveTheme(doc.theme), [doc.theme]);
  const paper = useMemo(() => paperOf(doc.theme), [doc.theme]);
  const selected = selectedId ? findBlock(blocks, selectedId) : null;
  const localeCards = cards[locale] ?? NO_CARDS;
  const disabled = conflict;
  const showSettings = !!selected && tilesFor !== selected.id;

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

  const close = useCallback(() => {
    setOpen(false);
    // Nothing is lost by closing: what is not saved yet is saved now.
    void saveRef.current();
  }, []);

  // Undo and redo for the whole builder, and Escape: out of a text, then out of the selection,
  // then out of the builder. A field outside it, or one that is not part of the draft (a search
  // box, the name), keeps the browser's own undo.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (e.key === "Escape") {
        // An open menu, dialog or list took the key, or still needs it.
        if (e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;
        if (el?.closest(TYPING)) return el.blur();
        if (selectedId) dispatch({ type: "select", id: null });
        else close();
        return;
      }
      const key = e.key.toLowerCase();
      const isRedo = (key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey && !e.metaKey);
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !(key === "z" || isRedo)) return;
      const typing = !!el?.closest(TYPING);
      if (el && typing && (!rootRef.current?.contains(el) || el.closest("[data-native-undo]"))) return;
      e.preventDefault();
      if (isRedo) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, selectedId, undo, redo, close]);

  // The page underneath does not scroll while the builder covers it.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);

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
    resolveEmailContent({ locale, productIds: idsOf("product"), sessionIds: idsOf("event"), webinarIds: idsOf("webinar"), promotionIds: idsOf("promotion") })
      .then((result) => settle(result.ok ? result.data : []))
      .catch(() => settle([]));
    return () => {
      live = false;
    };
  }, [locale, missing]);

  // What the `upcoming` blocks of the open locale list right now, asked once per rule: the canvas
  // shows the rows the email would show today.
  const askedLists = useRef(new Set<string>());
  useEffect(() => {
    walkBlocks(blocks, (b) => {
      if (b.type !== "upcoming") return;
      const key = upcomingKey(locale, b);
      if (askedLists.current.has(key)) return;
      askedLists.current.add(key);
      const settle = (rows: UpcomingLists[string]) => setLists((l) => ({ ...l, [key]: rows }));
      previewUpcomingList({ locale, kind: b.kind, count: b.count, ...(b.withinDays ? { withinDays: b.withinDays } : {}) })
        .then((result) => settle(result.ok ? result.data : null))
        .catch(() => settle(null));
    });
  }, [blocks, locale]);
  // Read when the Sections tab first opens, and again after "Try again" clears the failure.
  useEffect(() => {
    if (tab !== "sections" || sections !== null || sectionsFailed) return;
    listEmailSections({})
      .then((result) => (result.ok ? setSections(result.data) : setSectionsFailed(true)))
      .catch(() => setSectionsFailed(true));
  }, [tab, sections, sectionsFailed]);

  async function saveSection() {
    if (!saveTarget) return;
    setSavingSection(true);
    try {
      const result = await saveEmailSection({ name: saveTarget.name.trim(), sourceLocale: locale, content: sectionContentOf(doc, locale, saveTarget.block) });
      if (!result.ok) return setNotice(lab(labels, "section_save_failed"));
      setSections((list) => (list ? [...list, result.data].sort((a, b) => a.name.localeCompare(b.name)) : list));
      setSaveTarget(null);
      setTab("sections");
      setNotice(lab(labels, "section_saved", { name: result.data.name }));
    } finally {
      setSavingSection(false);
    }
  }
  async function renameSection(sectionId: string, name: string): Promise<boolean> {
    const result = await renameEmailSection({ sectionId, name });
    if (!result.ok) {
      setNotice(lab(labels, "section_save_failed"));
      return false;
    }
    setSections((list) => list?.map((s) => (s.id === sectionId ? { ...s, name: result.data.name } : s)) ?? null);
    return true;
  }
  async function deleteSection(sectionId: string): Promise<boolean> {
    const result = await deleteEmailSection({ sectionId });
    if (!result.ok) {
      setNotice(lab(labels, "section_delete_failed"));
      return false;
    }
    setSections((list) => list?.filter((s) => s.id !== sectionId) ?? null);
    return true;
  }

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

  async function goNext(href: string) {
    if (dirty && !(await save())) return;
    router.push(href as Route);
  }

  async function commitName() {
    const next = name.trim();
    if (!rename || !next || next === savedName) return setName(savedName);
    const result = "templateId" in rename ? await renameTemplate({ templateId: rename.templateId, name: next }) : await updateCampaign({ campaignId: rename.campaignId, expectedVersion: campaignVersion, name: next });
    if (!result.ok) {
      setName(savedName);
      return setNotice(lab(labels, "rename_failed"));
    }
    setName(next);
    setSavedName(next);
    if ("version" in result.data) setCampaignVersion(result.data.version);
    router.refresh();
  }

  /** A new block after the selected one (a press on a tile or in the library), else at the end. */
  const addAfterSelected = (block: Block) => changeBlocks(insertBlock(blocks, placeAfter(blocks, selectedId, block.type), block), { select: block.id, focus: true });
  const copyFrom = (from: Locale) => changeBlocks((doc.locales[from] ?? []).map((b) => cloneWithNewIds(b)));
  const warnedIds = new Set(warnings.filter((w) => w.locale === locale && w.blockId).map((w) => w.blockId!));
  const blockWarnings = selected ? [...new Set(warnings.filter((w) => w.blockId === selected.id && w.locale === locale).map((w) => lab(labels, `warning_${w.code}`)))] : [];
  const missingOf = (l: Locale) => completeness.find((c) => c.locale === l)?.missing.length ?? 0;
  const saveText = saving ? lab(labels, "saving") : dirty ? lab(labels, "save_draft") : lab(labels, "saved");

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4" data-testid="block-editor-closed">
        <div className="grid gap-0.5">
          <p className="text-sm font-medium">{lab(labels, "builder_closed_title")}</p>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {saving ? lab(labels, "saving") : dirty ? lab(labels, "unsaved") : lab(labels, "saved")}
          </p>
        </div>
        <Button type="button" onClick={() => setOpen(true)} data-testid="open-builder">
          {lab(labels, "builder_open")}
        </Button>
      </div>
    );
  }

  const copySlot = LOCALES.some((l) => l !== locale && (doc.locales[l]?.length ?? 0) > 0) ? (
    <div className="flex flex-wrap justify-center gap-2">
      {LOCALES.filter((l) => l !== locale && (doc.locales[l]?.length ?? 0) > 0).map((l) => (
        <Button key={l} type="button" size="sm" variant="outline" className="bg-card text-foreground" disabled={disabled} onClick={() => copyFrom(l)} data-testid={`copy-from-${l}`}>
          {lab(labels, "copy_from", { locale: props.localeNames[l] })}
        </Button>
      ))}
    </div>
  ) : null;

  // A new email, empty in every language: the starters (they fill every language at once). Else
  // an empty language offers the blocks of the others.
  const emptySlot = LOCALES.every((l) => !doc.locales[l]?.length) ? (
    <div className="grid w-full gap-2 pt-2 text-left">
      <StarterGallery labels={labels} disabled={disabled} onPick={(key) => dispatch({ type: "locales", locales: starterDocument(key).locales, inbox: starterInbox(key), now: clock() })} />
      <p className="text-xs">{lab(labels, "starters_fill")}</p>
    </div>
  ) : (
    copySlot
  );

  return (
    <div className={cn("admin-theme fixed inset-0 z-50 grid grid-rows-[3.5rem_auto_minmax(0,1fr)] font-sans text-foreground", WORKSPACE)} data-testid="block-editor" ref={rootRef}>
      <header className="flex min-w-0 items-center gap-2 border-b bg-card px-3" data-testid="builder-topbar">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <IconButton icon="back" label={lab(labels, "builder_close")} onClick={close} data-testid="builder-close" />
          {rename ? (
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setName(savedName);
              }}
              maxLength={160}
              aria-label={lab(labels, "name")}
              title={lab(labels, "name_hint")}
              data-native-undo=""
              data-testid="builder-name"
              className="h-8 w-full max-w-72 min-w-24 truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold outline-none hover:border-border focus:border-ring focus:bg-card"
            />
          ) : (
            <span className="truncate px-2 text-sm font-semibold" data-testid="builder-name">
              {name}
            </span>
          )}
          {props.header?.status ? (
            <Badge variant="secondary" className="shrink-0 max-[899px]:hidden">
              {props.header.status}
            </Badge>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label={lab(labels, "language")}>
          {LOCALES.map((l) => {
            const count = missingOf(l);
            return (
              <button
                key={l}
                type="button"
                data-locale={l}
                aria-pressed={locale === l}
                title={`${props.localeNames[l]}: ${count ? lab(labels, "missing_count", { count }) : lab(labels, "complete")}`}
                onClick={() => dispatch({ type: "locale", locale: l })}
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold tracking-wide outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  locale === l ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span aria-hidden="true">{l.slice(0, 2).toUpperCase()}</span>
                <span className="sr-only">{props.localeNames[l]}</span>
                {count ? (
                  <>
                    <span className="size-1.5 rounded-full bg-destructive" aria-hidden="true" data-testid="locale-incomplete" />
                    <span className="sr-only">{lab(labels, "missing_count", { count })}</span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
        {/* No min-w-0 here: the actions keep their width and the name on the left gives way, so the language switch never slides over them. */}
        <div className="flex flex-1 items-center justify-end gap-1">
          <div className="flex items-center max-sm:hidden" role="group" aria-label={lab(labels, "width")}>
            <IconButton icon="desktop" label={lab(labels, "desktop")} pressed={canvasWidth === 600} onClick={() => setCanvasWidth(600)} data-testid="canvas-width-600" />
            <IconButton icon="mobile" label={lab(labels, "mobile")} pressed={canvasWidth === 375} onClick={() => setCanvasWidth(375)} data-testid="canvas-width-375" />
          </div>
          <span className="mx-1 h-5 w-px shrink-0 bg-border max-sm:hidden" aria-hidden="true" />
          <div className="flex items-center max-sm:hidden" role="group" aria-label={lab(labels, "undo_redo")}>
            <IconButton icon="undo" label={lab(labels, "undo")} aria-keyshortcuts="Control+Z Meta+Z" disabled={disabled || !history.past.length} onClick={undo} data-testid="undo" />
            <IconButton icon="redo" label={lab(labels, "redo")} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" disabled={disabled || !history.future.length} onClick={redo} data-testid="redo" />
          </div>
          <span aria-live="polite" className="shrink-0">
            <Button type="button" size="sm" variant="ghost" className="gap-1.5 px-2 text-xs text-muted-foreground disabled:opacity-100" title={dirty ? lab(labels, "unsaved") : undefined} onClick={() => void save()} disabled={saving || disabled || !dirty} data-testid="save-draft">
              {!dirty && !saving ? <Icon name="check" /> : null}
              {saveText}
            </Button>
          </span>
          <Button type="button" size="sm" variant="outline" className="gap-1.5 bg-card max-[899px]:hidden" disabled={disabled} onClick={() => { setPreviewOpen(true); void refreshPreview(); }} data-testid="open-preview">
            <Icon name="eye" />
            {lab(labels, "preview")}
          </Button>
          <span className="max-[899px]:hidden">
            <TestSendDialog compact templateId={templateId} {...(props.header?.rename && "campaignId" in props.header.rename ? { campaignId: props.header.rename.campaignId } : {})} defaultTo={props.defaultTo} hasDraft={hasDraft} hasCurrent={props.initial.hasCurrent} canReadPersons={props.canReadPersons} localeNames={props.localeNames} sendTestEmail={sendTestEmail} labels={labels} disabled={disabled} />
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton icon="more" label={lab(labels, "more")} data-testid="builder-more" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="admin-theme" align="end">
              <DropdownMenuItem className="min-[900px]:hidden" onSelect={() => { setPreviewOpen(true); void refreshPreview(); }}>
                {lab(labels, "preview")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  // The email's style, whatever the panel shows now: the tiles' side of it, on the Style tab.
                  setTab("style");
                  setTilesFor(selectedId);
                  setPanelOpen(true);
                }}
                data-testid="open-style"
              >
                {lab(labels, "palette_style")}
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/admin/templates/${templateId}/preview`}>{lab(labels, "preview_page")}</Link>
              </DropdownMenuItem>
              {props.history ? (
                <DropdownMenuItem onSelect={() => setHistoryOpen(true)} data-testid="open-history">
                  {lab(labels, "history")}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={close}>{lab(labels, "builder_close")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton icon="panel" label={lab(labels, "panel_toggle")} pressed={panelOpen} className="min-[1100px]:hidden" onClick={() => setPanelOpen((v) => !v)} data-testid="panel-toggle" />
          {props.next ? (
            <Button type="button" size="sm" className={PRIMARY} disabled={saving || disabled} onClick={() => void goNext(props.next!.href)} data-testid="builder-next">
              {props.next.label}
            </Button>
          ) : props.canPublish ? (
            <Button type="button" size="sm" className={PRIMARY} onClick={() => void publish()} disabled={saving || disabled} data-testid="publish">
              {lab(labels, "publish")}
            </Button>
          ) : null}
        </div>
      </header>

      {/* Always the second row of the grid (empty, it has no height), so the workspace keeps the third. */}
      <div className="grid max-h-[40vh] gap-2 overflow-y-auto [&:not(:empty)]:border-b [&:not(:empty)]:bg-card [&:not(:empty)]:p-3" data-testid="builder-messages">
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
        {notice ? (
          <Alert className="flex items-center justify-between gap-3">
            <AlertDescription>{notice}</AlertDescription>
            <IconButton icon="close" label={lab(labels, "dismiss")} onClick={() => setNotice(null)} />
          </Alert>
        ) : null}
        {problems ? (
          <Alert variant="destructive" data-testid="publish-problems" className="flex items-start justify-between gap-3">
            <div>
              <AlertTitle>{problems.title}</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4 text-sm">
                  {problems.items.map((p) => (
                    <li key={p.key}>{issueText(labels, p)}</li>
                  ))}
                </ul>
              </AlertDescription>
            </div>
            <IconButton icon="close" label={lab(labels, "dismiss")} onClick={() => setProblems(null)} />
          </Alert>
        ) : null}
      </div>

      <div className="relative grid min-h-0 grid-cols-[minmax(0,1fr)] min-[1100px]:grid-cols-[minmax(0,1fr)_auto]">
        {/* The workspace: it scrolls on its own, and a click beside the email clears the selection. */}
        <div className="min-h-0 min-w-0 overflow-auto overscroll-contain" data-testid="builder-workspace" onClick={() => dispatch({ type: "select", id: null })}>
          <div className="px-4 pt-6 pb-4">
            {/* How the email shows in an inbox: sender, subject, preview text. Typed in place. */}
            <section
              className="mx-auto flex items-start gap-3 rounded-2xl border bg-card p-3"
              style={{ width: canvasWidth === 375 ? 375 : 664, maxWidth: "100%" }}
              aria-label={lab(labels, "inbox_preview")}
              data-testid="inbox-preview"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background" aria-hidden="true">
                B
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate px-1.5 text-xs text-muted-foreground">{props.frame?.sender || lab(labels, "inbox_sender")}</span>
                {(["subject", "preheader"] as const).map((field) => {
                  const value = (field === "subject" ? subject : preheader)[locale] ?? "";
                  const set = (next: string) => dispatch({ type: "text", field, value: next, now: clock() });
                  return (
                    <div key={field} className="flex min-w-0 items-center gap-1">
                      <input
                        id={`field-${field}`}
                        value={value}
                        disabled={disabled}
                        onChange={(e) => set(e.target.value)}
                        aria-label={lab(labels, field)}
                        placeholder={lab(labels, `${field}_placeholder`)}
                        className={cn(INBOX_FIELD, field === "subject" ? "font-semibold text-foreground" : "text-muted-foreground")}
                      />
                      <TokenPicker compact mergeFields={props.mergeFields} labels={labels} disabled={disabled} onInsert={(t) => set(`${value}${t}`)} />
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
          <BlockCanvas
            // One canvas per language: the editors of another language's blocks do not linger.
            key={locale}
            blocks={blocks}
            selectedId={selectedId}
            onSelect={(id) => dispatch({ type: "select", id })}
            onChange={changeBlocks}
            dragRef={dragRef}
            cards={localeCards}
            lists={lists}
            locale={locale}
            mergeFields={props.mergeFields}
            focusId={state.focusId}
            warnedIds={warnedIds}
            labels={labels}
            disabled={disabled}
            width={canvasWidth}
            paper={paper}
            footerHtml={props.frame?.footerHtml[locale] ?? null}
            emptySlot={emptySlot}
            onSaveSection={(block) => setSaveTarget({ block, name: lab(labels, `type_${block.type}`) })}
          />
        </div>

        {/* One panel: what can be added, or the settings of the selected block. */}
        <aside
          className={cn(
            "my-3 mr-3 flex min-h-0 w-80 flex-col overflow-hidden rounded-2xl border bg-card max-[1099px]:absolute max-[1099px]:inset-y-0 max-[1099px]:right-0 max-[1099px]:z-30 max-[1099px]:max-w-[calc(100%-1.5rem)] max-[1099px]:shadow-xl",
            !panelOpen && "max-[1099px]:hidden",
          )}
          aria-label={lab(labels, showSettings ? "inspector" : "palette")}
          data-testid="builder-panel"
        >
          {showSettings && selected ? (
            <>
              <div className="flex h-12 shrink-0 items-center border-b px-2">
                <Button type="button" size="sm" variant="ghost" className="gap-1.5 px-2" onClick={() => setTilesFor(selected.id)} data-testid="panel-back">
                  <Icon name="back" />
                  {lab(labels, "back_to_blocks")}
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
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
                  theme={doc.theme}
                />
              </div>
            </>
          ) : (
            <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
              <div className="flex h-12 shrink-0 items-center border-b px-2">
                <TabsList className="flex h-7 w-full gap-1 bg-transparent p-0">
                  <TabsTrigger value="blocks" className={PILL_TAB} data-testid="palette-tab-blocks">
                    {lab(labels, "palette_blocks")}
                  </TabsTrigger>
                  <TabsTrigger value="content" className={PILL_TAB} data-testid="palette-tab-content">
                    {lab(labels, "palette_content")}
                  </TabsTrigger>
                  <TabsTrigger value="sections" className={PILL_TAB} data-testid="palette-tab-sections">
                    {lab(labels, "palette_sections")}
                  </TabsTrigger>
                  <TabsTrigger value="style" className={PILL_TAB} data-testid="palette-tab-style">
                    {lab(labels, "palette_style")}
                  </TabsTrigger>
                </TabsList>
              </div>
              <TabsContent value="blocks" className="min-h-0 overflow-y-auto overscroll-contain p-4">
                <BlockPalette onAdd={(type) => addAfterSelected(newBlock(type, locale))} labels={labels} disabled={disabled} dragRef={dragRef} />
              </TabsContent>
              <TabsContent value="content" className="min-h-0 overflow-y-auto overscroll-contain p-4">
                <ContentLibrary locale={locale} labels={labels} disabled={disabled} dragRef={dragRef} onSeen={rememberCard} onInsert={(item) => addAfterSelected(newContentBlock(item.kind, item.id, locale))} />
              </TabsContent>
              <TabsContent value="sections" className="min-h-0 overflow-y-auto overscroll-contain p-4">
                <SectionLibrary
                  sections={sections}
                  failed={sectionsFailed}
                  onRetry={() => setSectionsFailed(false)}
                  locale={locale}
                  localeNames={props.localeNames}
                  labels={labels}
                  disabled={disabled}
                  dragRef={dragRef}
                  onInsert={addAfterSelected}
                  onRename={renameSection}
                  onDelete={deleteSection}
                />
              </TabsContent>
              <TabsContent value="style" className="min-h-0 overflow-y-auto overscroll-contain p-4">
                <ThemePanel theme={theme} labels={labels} disabled={disabled} onChange={(next, field) => dispatch({ type: "theme", theme: compactTheme(next), tag: `theme:${field}`, now: clock() })} />
              </TabsContent>
            </Tabs>
          )}
        </aside>
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="admin-theme sm:max-w-[720px]" closeLabel={lab(labels, "dismiss")}>
          <DialogHeader>
            <DialogTitle>{lab(labels, "live_preview")}</DialogTitle>
            <DialogDescription>{lab(labels, "preview_help")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={persona} onValueChange={(v) => setPersona(v as typeof persona)}>
              <SelectTrigger className="w-44" aria-label={lab(labels, "preview_as")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="admin-theme">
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
        </DialogContent>
      </Dialog>
      <Dialog open={!!saveTarget} onOpenChange={(o) => !o && setSaveTarget(null)}>
        <DialogContent className="admin-theme sm:max-w-md" closeLabel={lab(labels, "dismiss")}>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveSection();
            }}
          >
            <DialogHeader>
              <DialogTitle>{lab(labels, "save_section")}</DialogTitle>
              <DialogDescription>{lab(labels, "save_section_help")}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5" data-native-undo="">
              <Label htmlFor="section-name">{lab(labels, "section_name")}</Label>
              <Input id="section-name" autoFocus required maxLength={80} value={saveTarget?.name ?? ""} onChange={(e) => setSaveTarget((t) => (t ? { ...t, name: e.target.value } : t))} data-testid="section-name" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSaveTarget(null)}>
                {lab(labels, "cancel")}
              </Button>
              <Button type="submit" className={PRIMARY} disabled={savingSection || !saveTarget?.name.trim()} data-testid="section-save">
                {lab(labels, "save_section")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {props.history ? (
        <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
          <DialogContent className="admin-theme sm:max-w-2xl" closeLabel={lab(labels, "dismiss")}>
            <DialogHeader className="sr-only">
              <DialogTitle>{lab(labels, "history")}</DialogTitle>
              <DialogDescription>{lab(labels, "history_help")}</DialogDescription>
            </DialogHeader>
            {props.history}
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
