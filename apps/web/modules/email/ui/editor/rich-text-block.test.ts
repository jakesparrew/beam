// @vitest-environment jsdom
/**
 * The Tiptap editor of a `text` block, with its real schema: it takes the document of every
 * Markdown construct and gives the same Markdown back; the formatting commands of the bar write
 * Markdown the renderer understands; a list item is one line and lists do not nest; merge fields
 * typed or inserted stay plain text; the editor has no undo of its own (the block editor undoes).
 */
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { docToMarkdown, markdownToDoc } from "./markdown-doc";
import { RICH_TEXT_EXTENSIONS } from "./RichTextBlock";

const editors: Editor[] = [];
function open(markdown: string): Editor {
  const editor = new Editor({ element: document.createElement("div"), extensions: RICH_TEXT_EXTENSIONS, content: markdownToDoc(markdown) });
  editors.push(editor);
  return editor;
}
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy();
});
const md = (editor: Editor) => docToMarkdown(editor.getJSON());
/** Selects the first occurrence of `text` in the document. */
function select(editor: Editor, text: string) {
  let from = -1;
  editor.state.doc.descendants((node, pos) => {
    const at = node.isText ? (node.text ?? "").indexOf(text) : -1;
    if (from === -1 && at !== -1) from = pos + at;
  });
  if (from === -1) throw new Error(`"${text}" is not in the document`);
  editor.commands.setTextSelection({ from, to: from + text.length });
}

describe("the text editor keeps the Markdown", () => {
  it.each([
    "Welcome to BEAM.",
    "First paragraph.\n\nSecond paragraph.",
    "Line one\nLine two",
    "This is **bold**, *italic* and **_both_**.",
    "Read [our story](https://beam.be/nl?utm=mail&x=1), mail [us](mailto:hello@beam.be) or open [your account]({{portal_url}}/bookings).",
    "- First\n- Second with **bold**\n- Third",
    "1. First\n2. Second\n3. Third",
    "Before:\n\n- one\n- two\n\nAfter.",
    "Hi **{{first_name|friend}}**, see you at {{webinar.title}} ({{credits_remaining|0}} credits).",
  ])("%j", (markdown) => {
    expect(md(open(markdown))).toBe(markdown);
  });

  it("holds only what the Markdown can say", () => {
    const editor = open("");
    const names = (kind: "nodes" | "marks") => Object.keys(editor.schema[kind]).sort();
    expect(names("nodes")).toEqual(["bulletList", "doc", "hardBreak", "listItem", "orderedList", "paragraph", "text"]);
    expect(names("marks")).toEqual(["bold", "italic", "link"]);
    // A list item holds text only: lists never nest.
    const { listItem, bulletList, orderedList, paragraph } = editor.schema.nodes;
    expect(listItem!.contentMatch.matchType(paragraph!)).not.toBeNull();
    expect([bulletList!, orderedList!].map((list) => listItem!.contentMatch.matchType(list))).toEqual([null, null]);
    // Undo belongs to the block editor: this editor has none to fight it.
    expect("undo" in editor.commands).toBe(false);
  });

  it("drops what it cannot hold when content is pasted", () => {
    const editor = open("");
    editor.commands.setContent('<h2>Title</h2><p>Text with <a href="http://insecure.example">an old link</a> and <code>code</code>.</p><blockquote><p>Quote</p></blockquote>');
    expect(md(editor)).toBe("Title\n\nText with an old link and code.\n\nQuote");
  });
});

describe("the formatting bar", () => {
  it("bold and italic, also on a selection that ends in a space", () => {
    const editor = open("Hello dear guest");
    select(editor, "dear ");
    editor.chain().toggleBold().run();
    expect(md(editor)).toBe("Hello **dear** guest");
    select(editor, "guest");
    editor.chain().toggleItalic().run();
    expect(md(editor)).toBe("Hello **dear** *guest*");
    select(editor, "dear");
    editor.chain().toggleBold().run();
    expect(md(editor)).toBe("Hello dear *guest*");
  });

  it("links: only https, mailto and merge-field targets", () => {
    const editor = open("Book your visit now");
    select(editor, "your visit");
    editor.chain().setLink({ href: "https://beam.be/book" }).run();
    expect(md(editor)).toBe("Book [your visit](https://beam.be/book) now");
    select(editor, "visit");
    editor.chain().extendMarkRange("link").setLink({ href: "{{portal_url}}" }).run();
    expect(md(editor)).toBe("Book [your visit]({{portal_url}}) now");
    editor.chain().extendMarkRange("link").unsetLink().run();
    expect(md(editor)).toBe("Book your visit now");
    select(editor, "now");
    editor.chain().setLink({ href: "javascript:alert(1)" }).run();
    expect(md(editor)).toBe("Book your visit now");
  });

  it("lists: paragraphs become items and back", () => {
    const editor = open("one\n\ntwo");
    editor.commands.selectAll();
    editor.chain().toggleBulletList().run();
    expect(md(editor)).toBe("- one\n- two");
    editor.chain().toggleOrderedList().run();
    expect(md(editor)).toBe("1. one\n2. two");
    editor.chain().toggleOrderedList().run();
    expect(md(editor)).toBe("one\n\ntwo");
  });

  it("Enter adds an item, Enter on an empty item leaves the list, Tab changes nothing", () => {
    const editor = open("- one");
    editor.commands.focus("end");
    editor.commands.keyboardShortcut("Enter");
    editor.commands.insertContent("two");
    expect(md(editor)).toBe("- one\n- two");
    editor.commands.keyboardShortcut("Tab");
    expect(md(editor)).toBe("- one\n- two");
    editor.commands.keyboardShortcut("Enter");
    editor.commands.keyboardShortcut("Enter");
    editor.commands.insertContent("after");
    expect(md(editor)).toBe("- one\n- two\n\nafter");
  });

  it("a merge field is inserted at the caret as plain text and keeps the marks around it", () => {
    const editor = open("Hi **dear** friend");
    select(editor, "friend");
    editor.chain().command(({ tr }) => !!tr.insertText("{{first_name|friend}}")).run();
    expect(md(editor)).toBe("Hi **dear** {{first_name|friend}}");
    select(editor, "ea");
    editor.chain().command(({ tr }) => !!tr.insertText("{{last_name}}")).run();
    expect(md(editor)).toBe("Hi **d{{last_name}}r** {{first_name|friend}}");
  });

  it("Shift+Enter breaks a line inside a paragraph", () => {
    const editor = open("one two");
    select(editor, " ");
    editor.commands.setHardBreak();
    expect(md(editor)).toBe("one\ntwo");
  });
});
