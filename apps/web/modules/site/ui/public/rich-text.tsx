/**
 * In-house renderer of `RichDoc` (rule 19): paragraphs, headings 2-4, lists, blockquote, bold,
 * italic, links and hard breaks become React elements; no HTML string is ever injected. External
 * links stay in the same tab with `rel="noopener"` (rule 20). A list of "**Label**: part · part"
 * lines (opening hours, price lists) shows as rows with the label and its parts, not as running text.
 */
import { Fragment, type ReactNode } from "react";
import { externalLinkRel, isSafeHref, type RichBlockNode, type RichDoc, type RichInline, type RichListItem } from "@beam/core/site";

function inline(nodes: readonly RichInline[] | undefined): ReactNode[] {
  return (nodes ?? []).map((n, i) => {
    if (n.type === "hardBreak") return <br key={i} />;
    let el: ReactNode = n.text;
    for (const m of n.marks ?? []) {
      if (m.type === "bold") el = <strong>{el}</strong>;
      else if (m.type === "italic") el = <em>{el}</em>;
      else if (m.type === "link" && isSafeHref(m.attrs.href)) {
        el = (
          <a href={m.attrs.href} rel={externalLinkRel(m.attrs.href)} className="underline underline-offset-2 hover:no-underline">
            {el}
          </a>
        );
      }
    }
    return <Fragment key={i}>{el}</Fragment>;
  });
}

function listItem(item: RichListItem, key: number): ReactNode {
  return <li key={key}>{item.content.map((c, i) => block(c, i))}</li>;
}

type FactRow = { label: string; parts: RichInline[][] };

/** The rows of a list whose lines all read "**Label**: part · part"; null for any other list. */
export function factRows(items: readonly RichListItem[]): FactRow[] | null {
  const rows = items.map((item): FactRow | null => {
    const p = item.content.length === 1 && item.content[0]!.type === "paragraph" ? item.content[0]!.content : undefined;
    const [label, next, ...rest] = p ?? [];
    if (label?.type !== "text" || !label.marks?.some((m) => m.type === "bold") || next?.type !== "text" || !/^\s*:/.test(next.text)) return null;
    const parts: RichInline[][] = [[]];
    for (const n of [{ ...next, text: next.text.replace(/^\s*:\s*/, "") }, ...rest]) {
      if (n.type !== "text") return null;
      n.text.split(" · ").forEach((text, i) => {
        if (i) parts.push([]);
        if (text) parts.at(-1)!.push({ ...n, text });
      });
    }
    return { label: label.text, parts: parts.filter((x) => x.length) };
  });
  return rows.length > 1 && rows.every((r) => r !== null) && rows.some((r) => r.parts.length > 1) ? rows : null;
}

function facts(rows: FactRow[], key: number): ReactNode {
  return (
    <dl key={key} className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 px-5 py-4 sm:grid-cols-[minmax(7rem,1fr)_2fr] sm:items-center sm:gap-6">
          <dt className="text-base leading-snug font-semibold">{r.label}</dt>
          <dd className="flex flex-wrap gap-2 text-sm leading-snug">
            {r.parts.map((part, n) => (
              <span key={n} className="rounded-full bg-[#f4ead3] px-3 py-1.5 text-[#212842] tabular-nums">
                {inline(part)}
              </span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function block(node: RichBlockNode, key: number): ReactNode {
  switch (node.type) {
    case "paragraph":
      return <p key={key}>{inline(node.content)}</p>;
    case "heading": {
      const content = inline(node.content);
      if (node.attrs.level === 2) return <h2 key={key}>{content}</h2>;
      if (node.attrs.level === 3) return <h3 key={key}>{content}</h3>;
      return <h4 key={key}>{content}</h4>;
    }
    case "bulletList": {
      const rows = factRows(node.content);
      if (rows) return facts(rows, key);
      return (
        <ul key={key} className="list-disc pl-6">
          {node.content.map(listItem)}
        </ul>
      );
    }
    case "orderedList":
      return (
        <ol key={key} className="list-decimal pl-6" start={node.attrs?.start}>
          {node.content.map(listItem)}
        </ol>
      );
    case "blockquote":
      return (
        <blockquote key={key} className="border-l-4 border-border pl-4 italic">
          {node.content.map((c, i) => block(c, i))}
        </blockquote>
      );
    default:
      return null;
  }
}

export function RichText({ doc, className }: { doc: RichDoc | null | undefined; className?: string }) {
  if (!doc?.content?.length) return null;
  return <div className={className ?? "max-w-none space-y-4 leading-relaxed"}>{doc.content.map((n, i) => block(n, i))}</div>;
}
