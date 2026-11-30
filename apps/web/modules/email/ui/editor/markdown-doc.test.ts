// @vitest-environment jsdom
/**
 * Typing in place must not change what a `text` block renders. The judge is the real renderer
 * (`markdownToHtml` of `@beam/email/blocks`): its HTML, read as a reader sees it (paragraphs,
 * lists, line breaks and the marks on every visible character), must be the same
 *
 * - as the document `markdownToDoc` hands to the editor (the editor shows the email), and
 * - after Markdown -> editor document -> Markdown (the round trip is lossless),
 *
 * for every construct the Markdown supports, for merge fields, and for a few thousand generated
 * texts. What the editor can hold but the Markdown cannot say is written without the mark, never
 * as stray syntax.
 */
import { describe, expect, it } from "vitest";
import { markdownToHtml, markdownToText } from "@beam/email/blocks";
import { docSignature, docToMarkdown, isLinkHref, isRoundTripSafe, markdownToDoc, type RichDoc } from "./markdown-doc";

/** The renderer's HTML in the shape of `docSignature`, read from the DOM a mail client would build. */
function htmlSignature(html: string): string {
  const root = document.createElement("div");
  root.innerHTML = html;
  const ink = (el: Element): string[] => {
    const lines: string[][] = [[]];
    const visit = (node: Node, marks: { bold: boolean; italic: boolean; href: string | null }) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const link = marks.href !== null ? `<${marks.href}>` : "";
        for (const ch of node.textContent ?? "") lines[lines.length - 1]!.push(/\s/.test(ch) ? `${ch}${link}` : `${ch}${marks.bold ? "b" : ""}${marks.italic ? "i" : ""}${link}`);
        return;
      }
      const tag = (node as Element).tagName;
      if (tag === "BR") return void lines.push([]);
      const next = { bold: marks.bold || tag === "STRONG", italic: marks.italic || tag === "EM", href: tag === "A" ? (node as Element).getAttribute("href") : marks.href };
      node.childNodes.forEach((child) => visit(child, next));
    };
    visit(el, { bold: false, italic: false, href: null });
    return lines.map((l) => l.join("\u0001"));
  };
  return [...root.children]
    .map((el) => (el.tagName === "P" ? `p\u0002${ink(el).join("\u0003")}` : `${el.tagName === "UL" ? "bulletList" : "orderedList"}\u0002${[...el.children].map((li) => ink(li).join("")).join("\u0003")}`))
    .join("\u0004");
}

const rendered = (markdown: string) => htmlSignature(markdownToHtml(markdown));
const roundTrip = (markdown: string) => docToMarkdown(markdownToDoc(markdown));
const tokensOf = (s: string) => s.match(/\{\{[^{}]*\}\}/g) ?? [];

/** Every construct of `packages/email/src/blocks/markdown.ts`, in the canonical form the editor writes. */
const CANONICAL: Record<string, string> = {
  paragraph: "Welcome to BEAM.",
  paragraphs: "First paragraph.\n\nSecond paragraph.",
  "line break": "Line one\nLine two\nLine three",
  bold: "This is **bold** text.",
  "bold inside a word": "un**believ**able",
  italic: "This is *italic* text.",
  "bold and italic on the same words": "**_both at once_** and plain",
  "italic inside bold": "**bold with _italic_ inside**",
  "bold inside italic": "*italic with **bold** inside*",
  "link to https": "Read [our story](https://beam.be/nl/over-ons?utm_source=mail&x=1) today.",
  "link to mailto": "Mail [the team](mailto:hello@beam.be).",
  "link that starts with a merge field": "Open [your account]({{portal_url}}/bookings).",
  "bold link": "**[Book now](https://beam.be/book)**",
  "link with a bold word": "[Book **now**](https://beam.be/book)",
  "bullet list": "- First\n- Second with **bold**\n- Third with [a link](https://beam.be)",
  "numbered list": "1. First\n2. Second with *italic*\n3. Third",
  "paragraph, list, paragraph": "Before:\n\n- one\n- two\n\nAfter.",
  "two lists in a row": "- a\n- b\n\n1. c\n2. d",
  "merge field": "Hi {{first_name}},",
  "merge field with a fallback": "Hi {{first_name|friend}}, your credits: {{credits_remaining|0}}.",
  "merge field with spaces in the fallback": "Dear {{full_name|dear guest of BEAM}}!",
  "module merge field": "See you at {{webinar.title}} on {{webinar.starts_at}}.",
  "merge field in bold": "Hi **{{first_name|friend}}**!",
  "merge field in italic": "*{{first_name}}* and *{{last_name}}*",
  "merge field as link label": "[{{webinar.title}}]({{webinar.access_url}})",
  "characters HTML escapes": "Tom & Jerry <3 \"quotes\" 'single' 5 > 3",
  "a lone asterisk and underscore": "2 * 3 = 6 and snake_case_name stay as typed",
  accents: "Détendez-vous à l'**été** *prochain*, ça ira.",
};

/** The same constructs written the other ways the renderer accepts. */
const VARIANTS: Record<string, string> = {
  "italic with underscores": "This is _italic_ text.",
  "bold and italic as three asterisks": "***both*** and plain",
  "bullets with asterisks": "* First\n* Second",
  "numbers with a bracket": "1) First\n2) Second",
  "numbers that do not count": "7. First\n7. Second",
  "list right after a paragraph line": "Intro\n- one\n- two\nOutro",
  "extra blank lines and trailing spaces": "One   \n\n\n\nTwo  ",
  "indented lines": "   Indented\n   - item",
  "windows line ends": "One\r\nTwo\r\n\r\nThree",
  "two bullet lists split by a blank line": "- a\n\n- b",
  "marks that overlap": "**bold _both** italic_ plain",
  "underscore merge field next to underscores": "_{{first_name}}_ {{last_name|_x_}}",
  "not a link": "[label](http://insecure.example) and [x](javascript:alert(1)) and [y] (https://beam.be)",
  "stray markers": "** not bold ** and * not italic * and a_b_c and 5*3*2",
};

describe("markdownToDoc shows what the email renders", () => {
  for (const [name, markdown] of Object.entries({ ...CANONICAL, ...VARIANTS })) {
    it(name, () => {
      expect(docSignature(markdownToDoc(markdown))).toBe(rendered(markdown));
    });
  }

  it("an empty text is one empty paragraph", () => {
    expect(markdownToDoc("")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(markdownToDoc(" \n \n")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(docToMarkdown(markdownToDoc(""))).toBe("");
  });

  it("builds paragraphs with hard breaks, lists of one-paragraph items and marks", () => {
    expect(markdownToDoc("Hi **{{first_name|friend}}**\nsee [us](https://beam.be)\n\n1. *one*")).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Hi " },
            { type: "text", text: "{{first_name|friend}}", marks: [{ type: "bold" }] },
            { type: "hardBreak" },
            { type: "text", text: "see " },
            { type: "text", text: "us", marks: [{ type: "link", attrs: { href: "https://beam.be" } }] },
          ],
        },
        { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one", marks: [{ type: "italic" }] }] }] }] },
      ],
    } satisfies RichDoc);
  });
});

describe("Markdown -> editor -> Markdown is lossless", () => {
  for (const [name, markdown] of Object.entries(CANONICAL)) {
    it(`${name}: comes back character for character`, () => {
      expect(roundTrip(markdown)).toBe(markdown);
      expect(isRoundTripSafe(markdown)).toBe(true);
    });
  }

  for (const [name, markdown] of Object.entries(VARIANTS)) {
    it(`${name}: renders the same email and keeps every merge field`, () => {
      const back = roundTrip(markdown);
      expect(rendered(back)).toBe(rendered(markdown));
      expect(markdownToText(back)).toBe(markdownToText(markdown));
      expect(tokensOf(back)).toEqual(tokensOf(markdown));
      expect(isRoundTripSafe(markdown)).toBe(true);
      // The form the editor writes is stable.
      expect(roundTrip(back)).toBe(back);
    });
  }

  it("holds for generated texts: the editor shows the email, and safe texts keep their rendering", () => {
    // A small deterministic generator (mulberry32) over the characters the grammar gives meaning to.
    let seed = 20261130;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const parts = ["**", "*", "_", "[", "]", "(", ")", "](https://beam.be)", "[x](https://a.be/b?c=1&d=2)", "](mailto:a@b.be)", "]({{portal_url}})", " ", " ", "a", "b", "mot", "x_y", "{{first_name}}", "{{first_name|a b}}", "{{webinar.title}}", "\n", "\n\n", "\n- ", "\n* ", "\n1. ", "\n2) ", "é", "&", "<", '"', ",", "."];
    let unsafe = 0;
    for (let n = 0; n < 4000; n++) {
      const markdown = Array.from({ length: 1 + Math.floor(random() * 12) }, () => parts[Math.floor(random() * parts.length)]!).join("");
      expect(docSignature(markdownToDoc(markdown)), JSON.stringify(markdown)).toBe(rendered(markdown));
      if (!isRoundTripSafe(markdown)) {
        unsafe++;
        continue;
      }
      const back = roundTrip(markdown);
      expect(rendered(back), JSON.stringify({ markdown, back })).toBe(rendered(markdown));
      expect(tokensOf(back), JSON.stringify({ markdown, back })).toEqual(tokensOf(markdown));
      expect(roundTrip(back), JSON.stringify({ markdown, back })).toBe(back);
    }
    // Texts the editor cannot keep are rare; those blocks stay editable as Markdown only.
    expect(unsafe).toBeLessThan(40);
  });
});

describe("docToMarkdown writes what the editor holds", () => {
  const text = (value: string, ...marks: ("bold" | "italic" | { href: string })[]) => ({
    type: "text",
    text: value,
    ...(marks.length ? { marks: marks.map((m) => (typeof m === "string" ? { type: m } : { type: "link", attrs: { href: m.href, target: "_blank", rel: "noopener" } })) } : {}),
  });
  const p = (...content: unknown[]) => ({ type: "paragraph", attrs: { textAlign: null }, content });
  const md = (...content: unknown[]) => docToMarkdown({ type: "doc", content });

  it("keeps spaces out of the markers (a double-clicked word is selected with its space)", () => {
    expect(md(p(text("hello ", "bold"), text("world")))).toBe("**hello** world");
    expect(md(p(text("say"), text(" hello ", "italic"), text("now")))).toBe("say *hello* now");
    expect(md(p(text("one two", "bold"), text(" three")))).toBe("**one two** three");
    expect(rendered(md(p(text("a ", "bold"), text("b ", "bold", "italic"), text("c", "italic"))))).toBe(rendered("**a _b_** *c*"));
  });

  it("writes marks that change in the middle of a run", () => {
    expect(md(p(text("bold ", "bold"), text("both", "bold", "italic"), text(" bold", "bold")))).toBe("**bold _both_ bold**");
    expect(md(p(text("a", "bold"), text("b", "italic")))).toBe("**a***b*");
    expect(md(p(text("see ", "bold"), text("this", "bold", { href: "https://beam.be" })))).toBe("**see [this](https://beam.be)**");
    expect(md(p(text("go ", { href: "https://beam.be" }), text("now", "bold", { href: "https://beam.be" })))).toBe("[go **now**](https://beam.be)");
    // A space at the edge of a link stays in it: the underline the editor shows is the one the email has.
    expect(md(p(text("word ", { href: "https://beam.be" }), text("next")))).toBe("[word ](https://beam.be)next");
  });

  it("never splits a merge field: it takes the marks of its first character", () => {
    expect(md(p(text("Hi "), text("{{first_", "bold"), text("name|friend}} there")))).toBe("Hi **{{first_name|friend}}** there");
    expect(md(p(text("Hi {{first_"), text("name}}", "italic"), text("!")))).toBe("Hi {{first_name}}!");
    expect(md(p(text("{{webinar.", { href: "https://beam.be" }), text("title}}")))).toBe("[{{webinar.title}}](https://beam.be)");
  });

  it("leaves out a mark the Markdown cannot say there, instead of writing stray syntax", () => {
    // Italic in the middle of a word has no Markdown form here.
    expect(md(p(text("un"), text("believ", "italic"), text("able")))).toBe("unbelievable");
    expect(md(p(text("un"), text("believ", "italic"), text("able"), text(" yes", "bold")))).toBe("unbelievable **yes**");
    // Inside bold it has one: the bold markers stand between the word and the underscores.
    expect(md(p(text("un"), text("believ", "italic", "bold"), text("able")))).toBe("un**_believ_**able");
    // Bold text cannot hold an asterisk.
    expect(md(p(text("a*b", "bold"), text(" c")))).toBe("a*b c");
    // A link label cannot hold a closing bracket; a link needs https, mailto or a merge field.
    expect(md(p(text("a]b", { href: "https://beam.be" })))).toBe("a]b");
    expect(md(p(text("plain", { href: "http://insecure.example" }), text(" "), text("js", { href: "javascript:alert(1)" })))).toBe("plain js");
  });

  it("skips empty paragraphs and items, flattens what a list item cannot hold", () => {
    expect(md(p(text("one")), { type: "paragraph" }, p(), p(text("two")), { type: "paragraph" })).toBe("one\n\ntwo");
    const item = (...content: unknown[]) => ({ type: "listItem", content });
    expect(
      md({
        type: "bulletList",
        content: [item(p(text("a"), { type: "hardBreak" }, text("b"))), item({ type: "paragraph" }), item(p(text("c")), { type: "bulletList", content: [item(p(text("nested")))] })],
      }),
    ).toBe("- a b\n- c nested");
    expect(md({ type: "orderedList", attrs: { start: 5 }, content: [item(p(text("x"))), item(p(text("y")))] })).toBe("1. x\n2. y");
    expect(md(p(text("a"), { type: "hardBreak" }, { type: "hardBreak" }))).toBe("a");
  });

  it("accepts only link targets the Markdown keeps", () => {
    expect(["https://beam.be/a?b=c", "mailto:hello@beam.be", "{{portal_url}}", "{{webinar.access_url}}/x"].map(isLinkHref)).toEqual([true, true, true, true]);
    expect(["http://beam.be", "beam.be", "javascript:alert(1)", "https://beam.be/a b", "https://beam.be/(x)", ""].map(isLinkHref)).toEqual([false, false, false, false, false, false]);
  });
});
