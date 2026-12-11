"use server";
/**
 * booking server actions, area `event-categories` (owner review, December 2026: "make categories
 * clickable and add new ones by typing, and edit them somewhere"): staff add a category from the
 * event form and rename or remove them at `/admin/settings/event-categories`. They live in the
 * setting `event_categories`; an event points at one with `sessions.category_key`, and a removed
 * one falls back to the event's built-in category. The writes go through `setSetting`, which
 * checks the version and writes the audit row.
 */
import { z } from "zod";
import { LocalizedTextSchema } from "@beam/core/i18n";
import { action } from "@/lib/action";
import { getSettingWithVersion, setSetting } from "@/lib/settings";

const Key = z.string().regex(/^[a-z0-9-]{1,40}$/);

/** "Yoga & ademwerk" becomes "yoga-ademwerk" (accents dropped, at most 36 characters). */
const slugOf = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
    .replace(/-+$/g, "");

export const addEventCategory = action(
  { name: "booking.add_event_category", audience: "staff", permission: "bookings.override", input: z.object({ name: z.string().trim().min(1).max(60) }), audit: false },
  async (ctx, input): Promise<{ key: string; label: z.infer<typeof LocalizedTextSchema> }> => {
    const { value, version } = await getSettingWithVersion(ctx.tx, "event_categories");
    const wanted = input.name.toLowerCase();
    // Typing a name that exists picks that category instead of adding a twin.
    const same = value.find((c) => Object.values(c.label).some((l) => l?.trim().toLowerCase() === wanted));
    if (same) return same;
    const base = slugOf(input.name) || "category";
    let key = base;
    for (let i = 2; value.some((c) => c.key === key); i++) key = `${base}-${i}`;
    const entry = { key, label: { "nl-BE": input.name, "fr-BE": input.name, en: input.name } };
    await setSetting(ctx, "event_categories", [...value, entry], version);
    return entry;
  },
);

export const saveEventCategories = action(
  {
    name: "booking.save_event_categories",
    audience: "staff",
    permission: "bookings.override",
    input: z.object({ categories: z.array(z.object({ key: Key, label: LocalizedTextSchema })).max(40), expectedVersion: z.number().int().min(0) }),
    audit: false,
  },
  async (ctx, input): Promise<{ version: number }> => setSetting(ctx, "event_categories", input.categories, input.expectedVersion),
);
