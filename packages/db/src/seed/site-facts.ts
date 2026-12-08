/**
 * BEAM's own details and opening hours, as published on beam.be, and the step that puts them in a
 * database that still holds the sample values of the first demo.
 */
import { eq } from "drizzle-orm";
import { DEFAULT_BUSINESS_HOURS, type BusinessHours } from "@beam/core/booking";
import type { DbOrTx } from "../client";
import { settings } from "../schema/platform";

/** `settings.company`. */
export const BEAM_COMPANY = {
  legal_name: "Vibrant Lifestyle Collective BV",
  trade_name: "BEAM Vitality Center",
  vat_number: "BE0805085449",
  enterprise_number: "0805.085.449",
  address: { street: "Xavier de Cocklaan 70 bus 7", postal_code: "9831", city: "Sint-Martens-Latem", country: "BE" as const },
  support_email: "welcome@beam.be",
  phone: "+32 9 39 12 422",
  website: "https://beam.be",
};

const day = { opens_at: "10:00", closes_at: "18:00" };
/**
 * `settings.business_hours`. A day has one opening and one closing time, so the three day blocks
 * are one span; the note names the blocks and the nights. Tuesday is closed, Wednesday has a night only.
 */
export const BEAM_BUSINESS_HOURS: BusinessHours = {
  week: { 1: day, 2: null, 3: null, 4: day, 5: day, 6: day, 7: day },
  reception_phone: null,
  note: {
    "nl-BE": "Dagsessies van 10 tot 12, van 13 tot 15 en van 16 tot 18 uur. Nachtsessies van woensdag tot en met zondag, van 20 tot 8 uur.",
    "fr-BE": "Séances de jour de 10 h à 12 h, de 13 h à 15 h et de 16 h à 18 h. Séances de nuit du mercredi au dimanche, de 20 h à 8 h.",
    en: "Day sessions from 10:00 to 12:00, 13:00 to 15:00 and 16:00 to 18:00. Night sessions from Wednesday to Sunday, 20:00 to 08:00.",
  },
};

/** The VAT number of the sample company: a setting with another number was filled in by staff. */
const SAMPLE_VAT = "BE0123456749";
const OLD_ORIGIN = "https://www.beam.be";

const sameWeek = (a: unknown, b: BusinessHours["week"]) =>
  [1, 2, 3, 4, 5, 6, 7].every((d) => {
    const x = (a as Record<string, { opens_at?: string; closes_at?: string } | null> | undefined)?.[d] ?? null;
    const y = b[d as 1];
    return x?.opens_at === y?.opens_at && x?.closes_at === y?.closes_at;
  });

/**
 * Replaces the sample company, the sample opening hours and the `www` main domain, each only while
 * it still has its first seeded value. Returns the keys it changed; a second run changes nothing.
 */
export async function replaceSampleSettings(db: DbOrTx): Promise<string[]> {
  const changed: string[] = [];
  const put = async (key: string, next: (value: Record<string, unknown>) => unknown) => {
    const [row] = await db.select({ value: settings.value, version: settings.version }).from(settings).where(eq(settings.key, key));
    const value = row && next(row.value as Record<string, unknown>);
    if (!row || !value) return;
    await db.update(settings).set({ value, version: row.version + 1 }).where(eq(settings.key, key));
    changed.push(key);
  };
  await put("company", (v) => (v.vat_number === SAMPLE_VAT ? { ...v, ...BEAM_COMPANY } : null));
  await put("business_hours", (v) => (sameWeek(v.week, DEFAULT_BUSINESS_HOURS.week) && !v.note ? { ...v, ...BEAM_BUSINESS_HOURS, reception_phone: v.reception_phone ?? null } : null));
  await put("site", (v) => (v.canonical_origin === OLD_ORIGIN ? { ...v, canonical_origin: BEAM_COMPANY.website } : null));
  return changed;
}
