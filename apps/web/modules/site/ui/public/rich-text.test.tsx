import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RichBlockNode, RichInline } from "@beam/core/site";
import { RichText } from "./rich-text";

const bold = (text: string): RichInline => ({ type: "text", text, marks: [{ type: "bold" }] });
const list = (...lines: RichInline[][]): RichBlockNode => ({ type: "bulletList", content: lines.map((content) => ({ type: "listItem", content: [{ type: "paragraph", content }] })) });
const html = (node: RichBlockNode) => renderToStaticMarkup(<RichText doc={{ type: "doc", content: [node] }} />);

describe("lists of labelled facts", () => {
  it("shows opening hours and prices as rows with their parts", () => {
    const out = html(list([bold("Maandag"), { type: "text", text: ": 10u – 12u · 13u – 15u" }], [bold("Kinderen"), { type: "text", text: " : " }, bold("gratis"), { type: "text", text: " · met volwassene" }]));
    expect(out.match(/<dt[^>]*>([^<]+)/g)?.map((x) => x.replace(/<[^>]+>/, ""))).toEqual(["Maandag", "Kinderen"]);
    expect(out.match(/<span/g)).toHaveLength(4);
    expect(out).toContain("<strong>gratis</strong>");
    expect(out).not.toContain(" · ");
  });

  it("leaves every other list a list", () => {
    expect(html(list([bold("Rust"), { type: "text", text: ": een zin." }], [bold("Ruimte"), { type: "text", text: ": nog een zin." }]))).toContain("<ul");
    expect(html(list([{ type: "text", text: "Van 10 tot 12 uur" }], [{ type: "text", text: "Thee · water" }]))).toContain("<ul");
  });
});
