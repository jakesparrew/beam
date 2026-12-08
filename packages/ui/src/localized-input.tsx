"use client";

import { useId, useState } from "react";
import { cn } from "./cn";
import { Input } from "./components/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/tabs";
import { Textarea } from "./components/textarea";

/** Structural twin of `@beam/core/i18n` `LocalizedText` (ui imports no core code). */
export type LocalizedValue<L extends string = string> = Partial<
  Record<L, string>
>;

export type LocalizedInputLabels<L extends string = string> = {
  /** Visible label of the field, for example "Title". */
  field: string;
  /** Name of each locale, for example `{ 'nl-BE': 'Nederlands', 'fr-BE': 'Français', en: 'English' }`. */
  locales: Record<L, string>;
  /** What the hollow dot of an empty locale says, for example "Missing". */
  missing: string;
  /** What the filled dot of a filled locale says, for example "Complete". */
  complete: string;
};

export type LocalizedInputProps<L extends string = string> = {
  /** Form name: a hidden input carries the whole value as JSON under this name. */
  name: string;
  value: LocalizedValue<L>;
  /** Controlled mode when given; otherwise the component keeps its own state from `value`. */
  onChange?: (value: LocalizedValue<L>) => void;
  /** The locales to edit, in tab order (for example `LOCALES` or `webinars.locales`). */
  locales: readonly L[];
  multiline?: boolean;
  labels: LocalizedInputLabels<L>;
  /** Field-level error, shown under the tabs and linked to every locale input. */
  error?: string | null;
  disabled?: boolean;
  className?: string;
};

/** True when the locale has non-blank text (drafts may be partial; publishing checks all). */
function isFilled(value: LocalizedValue, locale: string): boolean {
  return (value[locale] ?? "").trim().length > 0;
}

/**
 * One text per locale in tabs, each tab with a completeness dot, filled or hollow
 * (architecture section 6). Publishing modules still call `assertComplete`.
 */
export function LocalizedInput<L extends string>({
  name,
  value,
  onChange,
  locales,
  multiline = false,
  labels,
  error,
  disabled,
  className,
}: LocalizedInputProps<L>) {
  const baseId = `localized-${useId().replace(/:/g, "")}`;
  const [inner, setInner] = useState<LocalizedValue<L>>(value);
  const current = onChange ? value : inner;
  const errorId = error ? `${baseId}-error` : undefined;

  const update = (locale: L, text: string) => {
    const next = { ...current, [locale]: text } as LocalizedValue<L>;
    if (onChange) onChange(next);
    else setInner(next);
  };

  const Control = multiline ? Textarea : Input;

  return (
    <div data-slot="localized-input" className={cn("grid gap-2", className)}>
      <span id={`${baseId}-label`} className="text-sm leading-none font-medium">
        {labels.field}
      </span>
      <input type="hidden" name={name} value={JSON.stringify(current)} />
      <Tabs defaultValue={locales[0]}>
        <TabsList aria-labelledby={`${baseId}-label`}>
          {locales.map((locale) => {
            const filled = isFilled(current, locale);
            return (
              <TabsTrigger
                key={locale}
                value={locale}
                data-locale={locale}
                data-complete={filled}
              >
                <span lang={locale}>{labels.locales[locale]}</span>
                <span
                  data-slot="locale-badge"
                  data-locale={locale}
                  title={filled ? labels.complete : labels.missing}
                  className={cn(
                    "ml-1 size-2 rounded-full border",
                    filled
                      ? "border-[var(--status-ok)] bg-[var(--status-ok)]"
                      : "border-current opacity-50",
                  )}
                >
                  <span className="sr-only">
                    {filled ? labels.complete : labels.missing}
                  </span>
                </span>
              </TabsTrigger>
            );
          })}
        </TabsList>
        {locales.map((locale) => {
          const inputId = `${baseId}-${locale}`;
          return (
            <TabsContent
              key={locale}
              value={locale}
              forceMount
              className="data-[state=inactive]:hidden"
            >
              <label htmlFor={inputId} className="sr-only">
                {`${labels.field} (${labels.locales[locale]})`}
              </label>
              <Control
                id={inputId}
                lang={locale}
                value={current[locale] ?? ""}
                disabled={disabled}
                aria-invalid={error ? true : undefined}
                aria-describedby={errorId}
                onChange={(e: { target: { value: string } }) =>
                  update(locale, e.target.value)
                }
              />
            </TabsContent>
          );
        })}
      </Tabs>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
