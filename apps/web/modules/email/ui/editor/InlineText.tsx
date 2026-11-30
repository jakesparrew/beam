"use client";
/**
 * One line of plain text typed in place on the canvas: a heading, a button label, the button text
 * of a card. A `plaintext-only` editable span, so the text wraps and sits exactly where the email
 * shows it; Enter does not break the line and a paste arrives without its formatting. React never
 * rewrites the text under the caret: the span starts with the value and is only set again when
 * the value changes from outside (undo, the side panel).
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@beam/ui";

export type InlineTextProps = {
  value: string;
  onChange: (value: string) => void;
  /** The accessible name of the field. */
  label: string;
  /** Shown while the text is empty. */
  placeholder: string;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
};

export function InlineText({ value, onChange, label, placeholder, disabled, className, style }: InlineTextProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [initial] = useState(value);

  useEffect(() => {
    const el = ref.current;
    if (!el || el.textContent === value) return;
    el.textContent = value;
    if (document.activeElement !== el) return;
    // The caret was in the text that got replaced: put it at the end.
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, [value]);

  return (
    <span
      ref={ref}
      role="textbox"
      aria-label={label}
      aria-multiline="false"
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? undefined : 0}
      contentEditable={disabled ? false : "plaintext-only"}
      suppressContentEditableWarning
      spellCheck
      data-inline-text=""
      data-placeholder={placeholder}
      data-empty={value ? undefined : ""}
      onInput={(e) => {
        const el = e.currentTarget;
        const text = (el.textContent ?? "").replace(/\s*\n\s*/g, " ");
        // A browser may leave a stray line break in an emptied field.
        if (!text && el.firstChild) el.textContent = "";
        onChange(text);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      className={cn(
        "min-w-[1ch] cursor-text rounded-xs whitespace-pre-wrap break-words outline-none focus-visible:outline-none data-[empty]:before:pointer-events-none data-[empty]:before:opacity-45 data-[empty]:before:content-[attr(data-placeholder)]",
        className,
      )}
      style={style}
    >
      {initial}
    </span>
  );
}
