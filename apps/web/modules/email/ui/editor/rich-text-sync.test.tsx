// @vitest-environment jsdom
/**
 * `RichTextBlock` bound to a block's Markdown, the way the canvas holds it: what is typed is
 * written back as Markdown and never replaced under the caret (a space at the end of a line
 * stays while typing); a change from outside (undo, the side panel) is read in; leaving the block
 * drops what the Markdown could not keep; an empty new paragraph is not a change; the formatting
 * bar shows only while the block is selected.
 */
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { RichTextBlock } from "./RichTextBlock";

afterEach(cleanup);

type Harness = { editor: Editor; changes: string[]; set: (markdown: string) => void; activate: (active: boolean) => void };

async function mount(initial: string, active = true): Promise<Harness> {
  const changes: string[] = [];
  const control: { set: (m: string) => void; activate: (a: boolean) => void } = { set: () => undefined, activate: () => undefined };
  function Host() {
    const [markdown, setMarkdown] = useState(initial);
    const [on, setOn] = useState(active);
    control.set = setMarkdown;
    control.activate = setOn;
    return (
      <RichTextBlock
        markdown={markdown}
        active={on}
        labels={{}}
        mergeFields={["webinar.title"]}
        fallback={<p data-testid="fallback">{markdown}</p>}
        onChange={(next) => {
          changes.push(next);
          setMarkdown(next);
        }}
      />
    );
  }
  const view = render(<Host />);
  const dom = await waitFor(() => {
    const el = view.container.querySelector<HTMLElement & { editor?: Editor }>(".ProseMirror");
    if (!el?.editor) throw new Error("the editor has not mounted yet");
    return el as HTMLElement & { editor: Editor };
  });
  return { editor: dom.editor, changes, set: (m) => act(() => control.set(m)), activate: (a) => act(() => control.activate(a)) };
}

const type = (h: Harness, text: string) => act(() => void h.editor.chain().focus("end").command(({ tr }) => !!tr.insertText(text)).run());
const text = (h: Harness) => h.editor.state.doc.textBetween(0, h.editor.state.doc.content.size, "\n");

describe("a text block typed in place", () => {
  it("draws the fallback first, then the editor with the same text", async () => {
    const h = await mount("Hello **world**", false);
    expect(screen.queryByTestId("fallback")).toBeNull();
    expect(text(h)).toBe("Hello world");
    expect(h.changes).toEqual([]);
  });

  it("writes Markdown on every edit and keeps a space typed at the end of a line", async () => {
    const h = await mount("Hello");
    type(h, " ");
    expect(h.changes).toEqual(["Hello "]);
    // The value came back from the editor: the text, space included, stays as typed.
    expect(text(h)).toBe("Hello ");
    type(h, "world");
    expect(h.changes.at(-1)).toBe("Hello world");
    expect(text(h)).toBe("Hello world");
    expect(h.editor.state.selection.from).toBe(h.editor.state.doc.content.size - 1);
  });

  it("does not report an empty new paragraph as a change", async () => {
    const h = await mount("One");
    type(h, "!");
    act(() => void h.editor.commands.keyboardShortcut("Enter"));
    expect(h.changes).toEqual(["One!"]);
    expect(h.editor.state.doc.childCount).toBe(2);
    type(h, "Two");
    expect(h.changes.at(-1)).toBe("One!\n\nTwo");
  });

  it("reads in a change from outside, and only when it says something else", async () => {
    const h = await mount("- one\n- two");
    const before = h.editor.state.doc;
    // The same list written the other way: nothing to replace.
    h.set("* one\n* two");
    expect(h.editor.state.doc).toBe(before);
    // An undo or the side panel: the editor follows.
    h.set("Changed **elsewhere**");
    expect(text(h)).toBe("Changed elsewhere");
    expect(h.changes).toEqual([]);
  });

  it("drops what the Markdown could not keep once the block is left", async () => {
    const h = await mount("Hello");
    type(h, " ");
    act(() => void h.editor.commands.keyboardShortcut("Enter"));
    expect(h.editor.state.doc.childCount).toBe(2);
    h.activate(false);
    expect(h.editor.state.doc.childCount).toBe(1);
    expect(text(h)).toBe("Hello");
  });

  it("shows the formatting bar only while selected, and its buttons format the selection", async () => {
    const h = await mount("Hello world", false);
    expect(screen.queryByTestId("format-bar")).toBeNull();
    h.activate(true);
    expect(screen.getByTestId("format-bar")).toBeTruthy();
    for (const name of ["format_bold", "format_italic", "format_link", "format_bullets", "format_numbers", "insert_token"]) expect(screen.getByLabelText(name)).toBeTruthy();
    act(() => void h.editor.commands.setTextSelection({ from: 7, to: 12 }));
    fireEvent.click(screen.getByLabelText("format_bold"));
    expect(h.changes.at(-1)).toBe("Hello **world**");
    await waitFor(() => expect(screen.getByLabelText("format_bold").getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByLabelText("format_bullets"));
    expect(h.changes.at(-1)).toBe("- Hello **world**");
  });
});
