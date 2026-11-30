/**
 * The limited Markdown of a `text` block as a rich-text document and back, for typing in place
 * with Tiptap. The grammar is exactly the one of `packages/email/src/blocks/markdown.ts` (the
 * client cannot import that package): paragraphs, line breaks, `**bold**`, `*italic*` or
 * `_italic_`, `[label](https://… | mailto:… | {{token}}…)`, bullet lists (`- ` or `* `) and
 * numbered lists (`1. ` or `1) `). `{{token|fallback}}` merge fields are plain text in the
 * document and come back character for character.
 *
 * `markdownToDoc` reads Markdown with the same regular expressions, in the same order, as the
 * renderer, so the editor shows what the email will show. `docToMarkdown` writes the canonical
 * form (`- `, `1. `, `**`, `*`) and checks every line by reading it back: a mark the grammar
 * cannot express at that spot (italic inside a word, bold around a `*`) is left out rather than
 * written as stray asterisks. Empty paragraphs and list items are not written (the Markdown has
 * no such thing), nested or multi-paragraph list items are flattened.
 */

export type RichMark = { type: "bold" } | { type: "italic" } | { type: "link"; attrs: { href: string } };
export type RichText = { type: "text"; text: string; marks?: RichMark[] };
export type RichInline = RichText | { type: "hardBreak" };
export type RichParagraph = { type: "paragraph"; content?: RichInline[] };
export type RichList = { type: "bulletList" | "orderedList"; content: { type: "listItem"; content: RichParagraph[] }[] };
export type RichDoc = { type: "doc"; content: (RichParagraph | RichList)[] };

const TOKEN_RE = /\{\{[^{}]*\}\}/g;
const BULLET_RE = /^\s*[-*]\s+(.*)$/;
const NUMBER_RE = /^\s*\d+[.)]\s+(.*)$/;
const LINK_RE = /\[([^\]]+)\]\(((?:https:\/\/|mailto:|\{\{|)[^\s)]*)\)/g;
/** Stand-ins for the renderer's `<strong>`, `</strong>`, `<em>` and `</em>`: like `<` and `>`, neither a word character, a space, `*` nor `_`. */
const B0 = "";
const B1 = "";
const I0 = "";
const I1 = "";

/** A run of text with one set of marks. */
type Seg = { text: string; bold: boolean; italic: boolean; href: string | null };

/** An href the Markdown keeps as a link: `https://`, `mailto:` or one that starts with a `{{token}}`; no spaces, no `)`. */
export function isLinkHref(href: string): boolean {
  return /^(?:https:\/\/|mailto:|)[^\s)]*$/.test(href.replace(TOKEN_RE, ""));
}

function emphasis(s: string): string {
  return s
    .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, `${B0}$1${B1}`)
    .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\*)/g, `$1${I0}$2${I1}`)
    .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, `$1${I0}$2${I1}`);
}

/** One line of Markdown as marked runs, the way the renderer's `inlineHtml` marks it. */
function parseInline(line: string): Seg[] {
  const tokens: string[] = [];
  const shielded = line.replace(TOKEN_RE, (m) => {
    tokens.push(m);
    return `${tokens.length - 1}`;
  });
  const restore = (s: string) => s.replace(/(\d+)/g, (_m, i: string) => tokens[Number(i)] ?? "");
  const links: { label: string; href: string }[] = [];
  const outer = emphasis(
    shielded.replace(LINK_RE, (_m, label: string, href: string) => {
      links.push({ label: emphasis(label), href: restore(href) });
      return `${links.length - 1}`;
    }),
  );
  const out: Seg[] = [];
  const walk = (s: string, base: Omit<Seg, "text">) => {
    let bold = 0;
    let italic = 0;
    let text = "";
    const flush = () => {
      if (text) out.push({ text: restore(text), bold: base.bold || bold > 0, italic: base.italic || italic > 0, href: base.href });
      text = "";
    };
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]!;
      const end = ch === "" ? s.indexOf("", i + 1) : -1;
      const link = end === -1 ? undefined : links[Number(s.slice(i + 1, end))];
      if (ch === B0 || ch === B1 || ch === I0 || ch === I1 || link) flush();
      if (ch === B0) bold++;
      else if (ch === B1) bold--;
      else if (ch === I0) italic++;
      else if (ch === I1) italic--;
      else if (link) {
        walk(link.label, { bold: base.bold || bold > 0, italic: base.italic || italic > 0, href: link.href });
        i = end;
      } else text += ch;
    }
    flush();
  };
  walk(outer, { bold: false, italic: false, href: null });
  return out;
}

const sameMarks = (a: Seg, b: Seg) => a.bold === b.bold && a.italic === b.italic && a.href === b.href;

function inlineNodes(line: string): RichText[] {
  const nodes: RichText[] = [];
  let last: Seg | null = null;
  for (const seg of parseInline(line)) {
    if (last && sameMarks(last, seg)) {
      nodes[nodes.length - 1]!.text += seg.text;
      continue;
    }
    const marks: RichMark[] = [...(seg.bold ? [{ type: "bold" } as const] : []), ...(seg.italic ? [{ type: "italic" } as const] : []), ...(seg.href !== null ? [{ type: "link", attrs: { href: seg.href } } as const] : [])];
    nodes.push(marks.length ? { type: "text", text: seg.text, marks } : { type: "text", text: seg.text });
    last = seg;
  }
  return nodes;
}

const paragraph = (content: RichInline[]): RichParagraph => (content.length ? { type: "paragraph", content } : { type: "paragraph" });

/** Markdown to the document Tiptap edits (the block split of the renderer's `parseBlocks`). */
export function markdownToDoc(markdown: string): RichDoc {
  const content: RichDoc["content"] = [];
  // A line joins the paragraph or list before it unless a blank line (or the start) closed that.
  let closed = true;
  for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closed = true;
      continue;
    }
    const open = closed ? undefined : content[content.length - 1];
    closed = false;
    const bullet = BULLET_RE.exec(line);
    const item = bullet ?? NUMBER_RE.exec(line);
    if (item) {
      const type = bullet ? "bulletList" : "orderedList";
      const entry = { type: "listItem" as const, content: [paragraph(inlineNodes(item[1] ?? ""))] };
      if (open && open.type !== "paragraph" && open.type === type) open.content.push(entry);
      else content.push({ type, content: [entry] });
    } else if (open?.type === "paragraph") open.content = [...(open.content ?? []), { type: "hardBreak" }, ...inlineNodes(line.trim())];
    else content.push({ type: "paragraph", content: inlineNodes(line.trim()) });
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

// ---------------------------------------------------------------------------
// Document to Markdown
// ---------------------------------------------------------------------------

type Json = { type?: string; text?: string; marks?: { type?: string; attrs?: { href?: unknown } }[]; content?: Json[] };

/** The lines of a paragraph (split at hard breaks) as marked runs. */
function linesOf(node: Json): Seg[][] {
  const lines: Seg[][] = [[]];
  for (const child of node.content ?? []) {
    if (child.type === "hardBreak") lines.push([]);
    else if (child.type === "text" && child.text) {
      const marks = child.marks ?? [];
      const href = marks.find((m) => m.type === "link")?.attrs?.href;
      lines[lines.length - 1]!.push({
        text: child.text,
        bold: marks.some((m) => m.type === "bold"),
        italic: marks.some((m) => m.type === "italic"),
        href: typeof href === "string" && isLinkHref(href) ? href : null,
      });
    }
  }
  return lines;
}

/** Every paragraph line under a node, flattened (a list item with nested lists or several paragraphs). */
function flatLines(node: Json): Seg[][] {
  if (node.type === "paragraph") return linesOf(node);
  return (node.content ?? []).flatMap(flatLines);
}

type Piece = { raw: string; bold: boolean; italic: boolean; ws: boolean };
type Unit = Seg & { ws: boolean };
type Mode = { bold: boolean; italic: boolean; underscore: boolean; link: boolean };
/** The ways to write a line, most faithful first; the last one is the bare text. */
const MODES: Mode[] = [
  { bold: true, italic: true, underscore: false, link: true },
  { bold: true, italic: true, underscore: true, link: true },
  { bold: true, italic: false, underscore: false, link: true },
  { bold: false, italic: true, underscore: false, link: true },
  { bold: false, italic: false, underscore: false, link: true },
  { bold: false, italic: false, underscore: false, link: false },
];

/**
 * Splits a line into units that never break a `{{token}}`: a token is one unit with the marks of
 * its first character, whitespace runs are units of their own.
 */
function unitsOf(segs: Seg[]): Unit[] {
  const text = segs.map((s) => s.text).join("");
  const at: Seg[] = segs.flatMap((s) => Array.from({ length: s.text.length }, () => s));
  const units: Unit[] = [];
  const push = (chunk: string, seg: Seg, ws: boolean) => {
    const last = units[units.length - 1];
    if (last && last.ws === ws && sameMarks(last, seg)) last.text += chunk;
    else units.push({ text: chunk, bold: seg.bold, italic: seg.italic, href: seg.href, ws });
  };
  let pos = 0;
  const plain = (to: number) => {
    for (; pos < to; pos++) push(text[pos]!, at[pos]!, /\s/.test(text[pos]!));
  };
  for (const m of text.matchAll(TOKEN_RE)) {
    plain(m.index);
    units.push({ text: m[0], bold: at[pos]!.bold, italic: at[pos]!.italic, href: at[pos]!.href, ws: false });
    pos += m[0].length;
  }
  plain(text.length);
  return units;
}

/**
 * Writes `**` and `*` or `_` around runs of pieces. Marks open at a visible piece and close
 * before trailing whitespace (the grammar wants a non-space next to every marker); italic inside
 * bold uses `_`, because bold text cannot hold a `*`.
 */
function emitMarks(pieces: Piece[], mode: Mode): string {
  const solid = (from: number, step: 1 | -1): Piece | undefined => {
    for (let i = from; i >= 0 && i < pieces.length; i += step) if (!pieces[i]!.ws) return pieces[i];
    return undefined;
  };
  let out = "";
  const open: { mark: "bold" | "italic"; delim: string }[] = [];
  pieces.forEach((p, idx) => {
    const through = (mark: "bold" | "italic") => !p.ws || (!!solid(idx - 1, -1)?.[mark] && !!solid(idx + 1, 1)?.[mark]);
    const want = { bold: mode.bold && p.bold && through("bold"), italic: mode.italic && p.italic && through("italic") };
    const firstOff = open.findIndex((o) => !want[o.mark]);
    if (firstOff !== -1) while (open.length > firstOff) out += open.pop()!.delim;
    if (!p.ws) {
      for (const mark of ["bold", "italic"] as const) {
        if (!want[mark] || open.some((o) => o.mark === mark)) continue;
        const delim = mark === "bold" ? "**" : mode.underscore || open.some((o) => o.mark === "bold") ? "_" : "*";
        out += delim;
        open.push({ mark, delim });
      }
    }
    out += p.raw;
  });
  while (open.length) out += open.pop()!.delim;
  return out;
}

function emitLine(units: Unit[], mode: Mode): string {
  const pieces: Piece[] = [];
  for (let i = 0; i < units.length; ) {
    const u = units[i]!;
    if (u.href === null || !mode.link) {
      pieces.push({ raw: u.text, bold: u.bold, italic: u.italic, ws: u.ws });
      i++;
      continue;
    }
    let j = i;
    while (j < units.length && units[j]!.href === u.href) j++;
    const group = units.slice(i, j);
    const solid = group.filter((g) => !g.ws);
    const bold = solid.length > 0 && solid.every((g) => g.bold);
    const italic = solid.length > 0 && solid.every((g) => g.italic);
    const label = emitMarks(
      group.map((g) => ({ raw: g.text, bold: g.bold && !bold, italic: g.italic && !italic, ws: g.ws })),
      mode,
    );
    pieces.push({ raw: `[${label}](${u.href})`, bold, italic, ws: false });
    i = j;
  }
  return emitMarks(pieces, mode);
}

/** What a reader sees of a line: its text, the link under every character, and bold and italic on every visible one. */
function inkOf(segs: Seg[], mode: Mode = MODES[0]!): string {
  return segs
    .flatMap((s) => {
      const link = mode.link && s.href !== null ? `<${s.href}>` : "";
      return [...s.text].map((ch) => (/\s/.test(ch) ? `${ch}${link}` : `${ch}${mode.bold && s.bold ? "b" : ""}${mode.italic && s.italic ? "i" : ""}${link}`));
    })
    .join("\u0001");
}

/** A line as Markdown: the most faithful way of writing it that reads back as what was meant. */
function lineToMarkdown(segs: Seg[]): string {
  const units = unitsOf(segs);
  let md = "";
  for (const mode of MODES) {
    md = emitLine(units, mode);
    if (inkOf(parseInline(md)) === inkOf(units, mode)) break;
  }
  return md;
}

/** The document Tiptap holds as Markdown in the canonical form. */
export function docToMarkdown(doc: unknown): string {
  const blocks: string[] = [];
  for (const node of (doc as Json | null)?.content ?? []) {
    if (node.type === "paragraph") {
      const text = linesOf(node)
        .map(lineToMarkdown)
        .join("\n")
        .replace(/^\s*\n|\n\s*$/g, "");
      if (text.trim()) blocks.push(text);
    } else if (node.type === "bulletList" || node.type === "orderedList") {
      const items = (node.content ?? [])
        .map((item) =>
          flatLines(item)
            .map(lineToMarkdown)
            .map((l) => l.trim())
            .filter(Boolean)
            .join(" "),
        )
        .filter(Boolean);
      if (items.length) blocks.push(items.map((item, i) => (node.type === "bulletList" ? `- ${item}` : `${i + 1}. ${item}`)).join("\n"));
    }
  }
  return blocks.join("\n\n");
}

/**
 * What a reader sees of a document: its paragraphs and lists, their text and the marks of every
 * visible character. Two Markdown texts with the same signature render the same email.
 */
export function docSignature(doc: RichDoc): string {
  return doc.content
    .map((node) => {
      if (node.type === "paragraph") {
        const lines = linesOf(node).filter((l) => l.length);
        return lines.length ? `p\u0002${lines.map((l) => inkOf(l)).join("\u0003")}` : "";
      }
      return `${node.type}\u0002${node.content.map((item) => inkOf(flatLines(item).flat())).join("\u0003")}`;
    })
    .filter(Boolean)
    .join("\u0004");
}

/**
 * Whether typing in place is safe for this Markdown: read into the editor and written back, it
 * still renders the same. When false the editor keeps the block as Markdown text.
 */
export function isRoundTripSafe(markdown: string): boolean {
  const known = safe.get(markdown);
  if (known !== undefined) return known;
  const doc = markdownToDoc(markdown);
  const answer = docSignature(markdownToDoc(docToMarkdown(doc))) === docSignature(doc);
  // The canvas asks for every text block on every render: remember the answers, within bounds.
  if (safe.size >= 500) safe.clear();
  safe.set(markdown, answer);
  return answer;
}
const safe = new Map<string, boolean>();
