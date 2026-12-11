/**
 * The names of the event categories staff added (setting `event_categories`, owner review,
 * December 2026), by key. An event with `category_key` shows that name; a key that was removed
 * falls back to the event's built-in category.
 */
import type { DbOrTx } from "@beam/db";
import type { LocalizedText } from "@beam/core/i18n";
import { getSetting } from "@/lib/settings";

export async function customCategoryLabels(db: DbOrTx): Promise<Map<string, LocalizedText>> {
  return new Map((await getSetting(db, "event_categories")).map((c) => [c.key, c.label]));
}
