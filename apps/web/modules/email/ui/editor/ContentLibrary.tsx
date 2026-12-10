"use client";
/**
 * "BEAM content" (owner's review: "input from the platform, e.g. being able to drag events into
 * it"): what the platform has right now that an email can show.
 *
 * - `ContentLibrary`, the second tab of the palette: a search box and grouped, scrollable lists of
 *   upcoming events and sessions, shop products and webinars. A row shows the title and the fact
 *   that matters (date and time, or price). Drag a row onto the canvas, or press it to insert it
 *   after the selected block: either way a `product`, `event` or `webinar` block that already
 *   points at the item.
 * - `ContentPicker`, in the side panel of such a block: the same list as a searchable picker,
 *   with the chosen item's title and date or price, and a way to clear the choice.
 *
 * Both read `listEmailContent` (`email.write`), which searches on the server and returns at most
 * 50 rows per group. Titles and dates are in the language of the open tab.
 */
import { useEffect, useState, type RefObject } from "react";
import { Button, cn, Input } from "@beam/ui";
import { promotionLastMoment } from "@beam/core/email";
import { formatDate, formatDateTime, formatMoney, type Locale } from "@beam/core/i18n";
import { listEmailContent } from "../../actions";
import { Icon } from "./icons";
import { BEAM_DRAG, lab, type ContentItem, type ContentKind, type DragPayload, type EditorLabels } from "./shared";

/** The groups in library order. */
const GROUPS = ["events", "sessions", "packages", "memberships", "vouchers", "items", "webinars", "promotions"] as const;

/** The fact that matters of a row: the price of a product, the start of an event, session or webinar, the name and end date of a promotion. */
export function contentFact(item: Pick<ContentItem, "kind" | "startsAt" | "priceCents" | "note" | "endsAt">, locale: Locale, labels: EditorLabels): string {
  if (item.kind === "promotion") return [item.note, item.endsAt ? lab(labels, "promotion_until", { date: formatDate(promotionLastMoment(item.endsAt), locale, "medium") }) : null].filter(Boolean).join(" · ");
  if (item.priceCents !== null) return formatMoney(item.priceCents, locale);
  if (item.startsAt) return formatDateTime(item.startsAt, locale, "medium");
  return item.kind === "webinar" ? lab(labels, "on_demand") : "";
}

/**
 * The rows for `q` in `locale`, searched on the server 250 ms after the last keystroke. `rows` is
 * null until the first answer and keeps the previous answer while the next one loads.
 */
function useContent(locale: Locale, q: string, kind?: ContentKind): { rows: ContentItem[] | null; loading: boolean; failed: boolean; retry: () => void } {
  const [state, setState] = useState<{ key: string; rows: ContentItem[] | null; failed: boolean }>({ key: "", rows: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  const key = `${locale}|${kind ?? ""}|${q.trim()}|${attempt}`;
  useEffect(() => {
    let live = true;
    const term = q.trim();
    const timer = setTimeout(
      () => {
        listEmailContent({ locale, ...(term ? { q: term } : {}), ...(kind ? { kind } : {}) })
          .then((result) => live && setState({ key, rows: result.ok ? result.data : [], failed: !result.ok }))
          .catch(() => live && setState({ key, rows: [], failed: true }));
      },
      term ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [locale, kind, q, key]);
  const current = state.key === key;
  return { rows: state.rows, loading: !current, failed: current && state.failed, retry: () => setAttempt((n) => n + 1) };
}

function Thumb({ item }: { item: ContentItem }) {
  if (!item.imageUrl) return null;
  // eslint-disable-next-line @next/next/no-img-element -- a small artwork thumbnail from the files route
  return <img src={item.imageUrl} alt="" loading="lazy" draggable={false} className="size-11 shrink-0 rounded-md border object-cover" />;
}

export type ContentLibraryProps = {
  locale: Locale;
  labels: EditorLabels;
  disabled?: boolean;
  /** Holds what is being dragged, for the canvas. */
  dragRef: RefObject<DragPayload | null>;
  /** A row was pressed: insert it after the selected block. */
  onInsert: (item: ContentItem) => void;
  /** A row is about to land on the canvas (press or drag): its card can be drawn at once. */
  onSeen: (item: ContentItem) => void;
};

export function ContentLibrary({ locale, labels, disabled, dragRef, onInsert, onSeen }: ContentLibraryProps) {
  const [q, setQ] = useState("");
  const { rows, loading, failed, retry } = useContent(locale, q);
  const groups = GROUPS.map((group) => ({ group, items: (rows ?? []).filter((r) => r.group === group) })).filter((g) => g.items.length);
  return (
    <div className="grid gap-3" data-testid="content-library">
      {/* The search box keeps its own undo: it is not part of the email. */}
      <div className="relative" data-native-undo="">
        <Icon name="search" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lab(labels, "content_search")} aria-label={lab(labels, "content_search")} maxLength={80} className="h-9 pl-8 text-sm" data-testid="content-search" />
      </div>
      {/* While a search is under way the previous rows stay, dimmed: the list does not jump on every keystroke. */}
      <div className={cn("grid content-start gap-4 transition-opacity", loading && rows !== null && "opacity-60")} aria-busy={loading} aria-live="polite">
        {rows === null ? <p className="text-xs text-muted-foreground">{lab(labels, "content_loading")}</p> : null}
        {failed ? (
          <div className="grid justify-items-start gap-1">
            <p className="text-xs text-destructive">{lab(labels, "content_error")}</p>
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              {lab(labels, "content_retry")}
            </Button>
          </div>
        ) : null}
        {rows !== null && !loading && !failed && !groups.length ? <p className="text-xs text-muted-foreground">{lab(labels, q.trim() ? "content_no_match" : "content_empty")}</p> : null}
        {groups.map(({ group, items }) => (
          <section key={group} className="grid gap-2" aria-label={lab(labels, `group_${group}`)}>
            <h3 className="flex items-baseline justify-between text-[0.6875rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
              {lab(labels, `group_${group}`)}
              <span className="font-normal tabular-nums">{items.length}</span>
            </h3>
            {items.map((item) => (
              // Not a <button>: Firefox does not start a drag from one.
              <div
                key={item.id}
                role="button"
                tabIndex={disabled ? -1 : 0}
                aria-disabled={disabled || undefined}
                draggable={!disabled}
                data-content-kind={item.kind}
                data-content-id={item.id}
                onClick={() => {
                  if (disabled) return;
                  onSeen(item);
                  onInsert(item);
                }}
                onKeyDown={(e) => {
                  if (disabled || (e.key !== "Enter" && e.key !== " ")) return;
                  e.preventDefault();
                  onSeen(item);
                  onInsert(item);
                }}
                onDragStart={(e) => {
                  e.dataTransfer.setData(BEAM_DRAG, item.id);
                  e.dataTransfer.effectAllowed = "copy";
                  dragRef.current = { from: "content", item };
                  // After the drag has started: a render in the middle of `dragstart` can cancel it.
                  setTimeout(() => onSeen(item), 0);
                }}
                onDragEnd={() => {
                  dragRef.current = null;
                }}
                title={lab(labels, "content_hint")}
                className="flex min-h-14 cursor-grab items-center gap-3 rounded-xl border bg-card p-2 text-left select-none hover:border-foreground/40 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              >
                <Thumb item={item} />
                <span className="grid min-w-0 gap-0.5">
                  <span className="line-clamp-2 text-sm leading-snug font-medium">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground tabular-nums">{contentFact(item, locale, labels)}</span>
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

export type ContentPickerProps = {
  kind: ContentKind;
  /** The chosen id, or null when nothing is chosen. */
  value: string | null;
  /** The chosen item when it is known; null when the id points at nothing the email can show; undefined while loading. */
  chosen: ContentItem | null | undefined;
  locale: Locale;
  labels: EditorLabels;
  disabled?: boolean;
  onPick: (item: ContentItem) => void;
  onClear: () => void;
};

export function ContentPicker({ kind, value, chosen, locale, labels, disabled, onPick, onClear }: ContentPickerProps) {
  const [q, setQ] = useState("");
  // The list shows while nothing is chosen, and after "Choose another".
  const [browsing, setBrowsing] = useState(false);
  const { rows, loading } = useContent(locale, q, kind);
  if (value !== null && !browsing) {
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-card p-2" data-testid={`content-picker-${kind}`}>
        {chosen ? <Thumb item={chosen} /> : null}
        <span className="grid min-w-0 flex-1 gap-0.5">
          {chosen ? (
            <>
              <span className="line-clamp-2 text-sm leading-snug font-medium">{chosen.title}</span>
              <span className="truncate text-xs text-muted-foreground tabular-nums">{contentFact(chosen, locale, labels)}</span>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">{lab(labels, chosen === null ? "card_missing" : "content_loading")}</span>
          )}
        </span>
        <span className="grid gap-1">
          <Button type="button" size="sm" variant="outline" className="h-7 px-2" disabled={disabled} onClick={() => setBrowsing(true)} data-testid="content-picker-change">
            {lab(labels, "picker_change")}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" disabled={disabled} onClick={onClear} data-testid="content-picker-clear">
            {lab(labels, "picker_clear")}
          </Button>
        </span>
      </div>
    );
  }
  return (
    <div className="grid gap-2" data-native-undo="" data-testid={`content-picker-${kind}`}>
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lab(labels, "picker_search")} aria-label={lab(labels, `picker_${kind}`)} maxLength={80} className="h-9 pl-8 text-sm" disabled={disabled} />
      </div>
      <div className={cn("grid max-h-80 content-start gap-1.5 overflow-y-auto", loading && rows !== null && "opacity-60")} aria-busy={loading} role="listbox" aria-label={lab(labels, `picker_${kind}`)}>
        {rows === null ? <p className="text-xs text-muted-foreground">{lab(labels, "content_loading")}</p> : null}
        {rows !== null && !loading && !rows.length ? <p className="text-xs text-muted-foreground">{lab(labels, "picker_no_match")}</p> : null}
        {(rows ?? []).map((item) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={item.id === value}
            disabled={disabled}
            onClick={() => {
              onPick(item);
              setBrowsing(false);
            }}
            className={cn("flex min-h-14 items-center gap-3 rounded-xl border bg-card p-2 text-left hover:border-foreground/40 hover:bg-muted/50", item.id === value && "border-foreground")}
          >
            <Thumb item={item} />
            <span className="grid min-w-0 gap-0.5">
              <span className="line-clamp-2 text-sm leading-snug font-medium">{item.title}</span>
              <span className="truncate text-xs text-muted-foreground tabular-nums">{[contentFact(item, locale, labels), item.location].filter(Boolean).join(" · ")}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
