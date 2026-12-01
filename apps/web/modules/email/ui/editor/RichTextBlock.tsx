"use client";
/**
 * A `text` block typed in place on the canvas: Tiptap bound to the block's Markdown
 * (`markdown-doc.ts`). The editor holds exactly what the Markdown can say: paragraphs, line
 * breaks, bold, italic, links, bullet and numbered lists with one line per item; merge fields are
 * plain `{{token|fallback}}` text. Every edit writes the Markdown back; a change from outside
 * (undo, the side panel) is read in again. The formatting bar (bold, italic, link, the two lists,
 * merge field) shows while the block is selected.
 *
 * The editor has no undo of its own and takes no drops of blocks: both belong to the block editor.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Node, type Editor } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button, cn, Input, Popover, PopoverContent, PopoverTrigger } from "@beam/ui";
import { Icon, type IconName } from "./icons";
import { docToMarkdown, isLinkHref, markdownToDoc } from "./markdown-doc";
import { BEAM_DRAG, lab, type EditorLabels } from "./shared";
import { TokenPicker } from "./TokenPicker";

/**
 * A list item holds text only, never another list: the Markdown has no nested lists. (`paragraph+`
 * and not one paragraph, so that several selected paragraphs can become a list in one go; each
 * becomes its own item.) Tab is not bound: it moves the focus on, as everywhere else.
 */
const FlatListItem = Node.create({
  name: "listItem",
  content: "paragraph+",
  defining: true,
  parseHTML: () => [{ tag: "li" }],
  renderHTML: ({ HTMLAttributes }) => ["li", HTMLAttributes, 0],
  addKeyboardShortcuts() {
    return { Enter: () => this.editor.commands.splitListItem(this.name) };
  },
});

/** Exactly the nodes and marks of the limited Markdown (email spec rule 16). */
export const RICH_TEXT_EXTENSIONS = [
  StarterKit.configure({
    heading: false,
    blockquote: false,
    code: false,
    codeBlock: false,
    strike: false,
    underline: false,
    horizontalRule: false,
    listItem: false,
    listKeymap: false,
    trailingNode: false,
    undoRedo: false,
    dropcursor: false,
    gapcursor: false,
    link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: (url) => isLinkHref(url), HTMLAttributes: { rel: null, target: null } },
  }),
  FlatListItem,
];

/** How the text looks in the email (`markdownToHtml`: paragraphs and lists with 16 px below, lists indented 24 px). */
export const RICH_TEXT_CLASS = "[&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:mb-0 [&_a]:text-[var(--email-link,#8a5a14)] [&_a]:underline";

export type RichTextBlockProps = {
  markdown: string;
  onChange: (markdown: string) => void;
  /** The block is selected: the formatting bar shows. */
  active: boolean;
  labels: EditorLabels;
  mergeFields: readonly string[];
  disabled?: boolean;
  /** What to draw until the editor has mounted (the same text, not editable). */
  fallback: ReactNode;
};

function BarButton({ icon, text, textClass, label, pressed, onClick }: { icon?: IconName; text?: string; textClass?: string; label: string; pressed?: boolean; onClick?: () => void }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className={cn("h-7 min-w-7 px-1.5", pressed && "bg-accent text-accent-foreground")}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      // Keeps the caret and the selection in the text.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon ? (
        <Icon name={icon} />
      ) : (
        <span aria-hidden="true" className={textClass}>
          {text}
        </span>
      )}
    </Button>
  );
}

function LinkButton({ editor, href, labels }: { editor: Editor; href: string | null; labels: EditorLabels }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const target = url.trim();
  const valid = isLinkHref(target);
  const apply = () => {
    if (!valid) return;
    const chain = editor.chain().focus();
    // With nothing selected outside a link, the address itself becomes the linked text.
    if (editor.state.selection.empty && href === null) chain.insertContent({ type: "text", text: target, marks: [{ type: "link", attrs: { href: target } }] }).run();
    else chain.extendMarkRange("link").setLink({ href: target }).run();
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setUrl(href ?? "https://");
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className={cn("h-7 min-w-7 px-1.5", href !== null && "bg-accent text-accent-foreground")} aria-label={lab(labels, "format_link")} title={lab(labels, "format_link")} onMouseDown={(e) => e.preventDefault()}>
          <Icon name="link" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="admin-theme grid w-80 gap-2">
        <label className="grid gap-1 text-xs">
          <span>{lab(labels, "link_url")}</span>
          <Input
            value={url}
            aria-invalid={!!target && !valid}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              apply();
            }}
          />
        </label>
        <p className="text-xs text-muted-foreground">{lab(labels, "link_help")}</p>
        <div className="flex gap-2">
          <Button type="button" size="sm" disabled={!valid} onClick={apply}>
            {lab(labels, "link_apply")}
          </Button>
          {href !== null ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                editor.chain().focus().extendMarkRange("link").unsetLink().run();
                setOpen(false);
              }}
            >
              {lab(labels, "link_remove")}
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function RichTextBlock({ markdown, onChange, active, labels, mergeFields, disabled, fallback }: RichTextBlockProps) {
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  /** The Markdown this editor last wrote: when it comes back as the value, the text is already there. */
  const written = useRef<string | null>(null);
  // The same objects on every render: the editor is set up once, and later values arrive through the effects below.
  const [content] = useState(() => markdownToDoc(markdown));
  const name = lab(labels, "type_text");
  const editorProps = useMemo(
    () => ({
      attributes: { class: cn("outline-none", RICH_TEXT_CLASS), role: "textbox", "aria-multiline": "true", "aria-label": name },
      // A block, a palette entry or a library row dropped on the text belongs to the canvas.
      handleDrop: (_view: unknown, event: DragEvent) => !!event.dataTransfer?.types.includes(BEAM_DRAG),
    }),
    [name],
  );
  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    extensions: RICH_TEXT_EXTENSIONS,
    content,
    editorProps,
    onUpdate: ({ editor: e }) => {
      const next = docToMarkdown(e.getJSON());
      // An empty new paragraph or list item changes the editor, not the Markdown.
      if (next === written.current) return;
      written.current = next;
      onChangeRef.current(next);
    },
  });
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            empty: e.isEmpty,
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            bullets: e.isActive("bulletList"),
            numbers: e.isActive("orderedList"),
            href: e.isActive("link") ? String(e.getAttributes("link").href ?? "") : null,
          }
        : null,
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled, false);
  }, [editor, disabled]);

  useEffect(() => {
    if (!editor) return;
    // While the block is selected the text is never replaced under the caret: not when the value
    // is what the editor itself wrote (a space just typed at the end of a line is not in the
    // Markdown's canonical form yet), and otherwise only when it says something else (undo, the
    // side panel). Once the block is left, what the Markdown could not keep goes.
    if (active && markdown === written.current) return;
    const doc = markdownToDoc(markdown);
    if (active && docToMarkdown(editor.getJSON()) === docToMarkdown(doc)) return;
    written.current = null;
    editor.commands.setContent(doc, { emitUpdate: false });
  }, [editor, markdown, active]);

  if (!editor) return <>{fallback}</>;
  const run = (command: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => () => void command(editor.chain().focus()).run();
  return (
    <div className="relative">
      {active && !disabled ? (
        // Sits on the block's top edge, beside the block toolbar (the block has 8 px of padding above the text).
        <div className="absolute bottom-[calc(100%+0.625rem)] left-0 z-20 flex items-center gap-0.5 rounded-md border bg-card p-0.5 font-sans text-sm text-foreground shadow-sm" role="toolbar" aria-label={lab(labels, "format_bar")} data-testid="format-bar">
          <BarButton text="B" textClass="font-bold" label={lab(labels, "format_bold")} pressed={state?.bold} onClick={run((c) => c.toggleBold())} />
          <BarButton text="I" textClass="font-serif italic" label={lab(labels, "format_italic")} pressed={state?.italic} onClick={run((c) => c.toggleItalic())} />
          <LinkButton editor={editor} href={state?.href ?? null} labels={labels} />
          <BarButton icon="bullets" label={lab(labels, "format_bullets")} pressed={state?.bullets} onClick={run((c) => c.toggleBulletList())} />
          <BarButton icon="numbers" label={lab(labels, "format_numbers")} pressed={state?.numbers} onClick={run((c) => c.toggleOrderedList())} />
          <TokenPicker
            compact
            mergeFields={mergeFields}
            labels={labels}
            onInsert={(token) =>
              void editor
                .chain()
                .focus()
                .command(({ tr }) => !!tr.insertText(token))
                .run()
            }
          />
        </div>
      ) : null}
      {state?.empty ? (
        <span className="pointer-events-none absolute inset-x-0 top-0 opacity-45" aria-hidden="true">
          {lab(labels, "text_placeholder")}
        </span>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  );
}
