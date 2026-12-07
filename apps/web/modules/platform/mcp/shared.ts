/**
 * What the tool files of the Claude connector share: the small-audience rule, the removal of
 * person ids, paging, the size budget of a result and links into BEAM's back-office.
 */
import { z } from "zod";
import { MARKETING_PURPOSES, type MarketingPurpose } from "@beam/core/email";
import { appUrl } from "@/lib/auth";
import type { AudienceEstimate } from "@/modules/email/api";

export const NONE = z.strictObject({});
export const PAGE_SIZE = 50;
export const page = z.number().int().min(1).max(1000).optional().describe("Page number, starting at 1 (50 items per page).");

/** One page of a list a module returns whole. ponytail: sliced in memory; page in SQL when a list reaches thousands of rows. */
export function paged<T>(all: readonly T[], pageNo = 1): { total: number; page: number; pageSize: number; items: T[] } {
  return { total: all.length, page: pageNo, pageSize: PAGE_SIZE, items: all.slice((pageNo - 1) * PAGE_SIZE, pageNo * PAGE_SIZE) };
}

export const NO_SENDING = "This connector reads and prepares. It can never send, schedule, publish or switch on anything that reaches customers; a staff member does that in BEAM.";

/** Below this many members a count or a breakdown describes single people (security review). */
export const SMALL_AUDIENCE = 5;
export const SMALL_AUDIENCE_NOTE = `Fewer than ${SMALL_AUDIENCE} people (possibly none). BEAM gives no counts for an audience this small, so that an answer never describes one person; a staff member sees the number in BEAM.`;

/**
 * The size of an audience a rule defines, or null under `SMALL_AUDIENCE` (zero included): a rule
 * is written through this connector, so an exact small count would say whether one person has
 * some property. A static segment is a list staff picked in BEAM; its size is given as it is.
 */
export const ruleCount = (n: number | null): number | null => (n !== null && n >= SMALL_AUDIENCE ? n : null);

/** A key that holds a person's id (`owner_person_id`, `data.owner_person_id`, `personId`). */
export const PERSON_ID_KEY = /person_?id/i;

/** A segment rule without the person a booking rule may name (`where.owner_person_id`): no person id leaves through the connector. */
export function withoutPersonIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPersonIds);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PERSON_ID_KEY.test(key))
      .map(([key, v]) => [key, withoutPersonIds(v)]),
  );
}

/** True when `withoutPersonIds` would take something out: the rule or definition names a person. */
export function namesPerson(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(namesPerson);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, v]) => PERSON_ID_KEY.test(key) || namesPerson(v));
}

/**
 * How many people of an audience can be emailed for a purpose. Under `SMALL_AUDIENCE` a breakdown
 * would say why one person cannot be mailed: totals only, and with `blur` (an audience a rule
 * defines) not even those.
 */
export function reachability(purpose: MarketingPurpose, e: AudienceEstimate, opts: { blur: boolean }) {
  if (e.total >= SMALL_AUDIENCE) return { purpose, total: e.total, reachable: e.reachable, reachableByLocale: e.byLocale, blockedByReason: e.blockedByReason };
  return opts.blur ? { purpose, total: null, reachable: null, smallAudience: true } : { purpose, total: e.total, reachable: e.reachable };
}

/** An object with one optional value per language. */
export const perLocale = <T extends z.ZodType>(value: T) => z.strictObject({ "nl-BE": value.optional(), "fr-BE": value.optional(), en: value.optional() });

export const purposesOf = (purpose: MarketingPurpose | undefined): readonly MarketingPurpose[] => (purpose ? [purpose] : MARKETING_PURPOSES);

/** Where a staff member opens the thing in BEAM's back-office. */
export const beamLink = {
  segment: (id: string) => appUrl(`/admin/segments/${id}`),
  template: (id: string) => appUrl(`/admin/templates/${id}`),
  preview: (id: string, query: Record<string, string>) => appUrl(`/admin/templates/${id}/preview?${new URLSearchParams(query).toString()}`),
  campaign: (id: string, step?: "audience" | "review") => appUrl(`/admin/campaigns/${id}${step ? `?step=${step}` : ""}`),
  automation: (id: string) => appUrl(`/admin/automations/${id}`),
  page: (id: string) => appUrl(`/admin/site/pages/${id}`),
  form: (id: string) => appUrl(`/admin/forms/${id}`),
  session: (id: string) => appUrl(`/admin/sessions/${id}`),
  product: (id: string) => appUrl(`/admin/products/${id}`),
};

/** What one tool spends on its largest part (a document, a rendered text), in characters; the hard limit is `MAX_RESULT_CHARS`. */
export const CONTENT_BUDGET = 36_000;

/** A document that cannot be cut, because a write sends it back whole, is given up to this size or not at all. */
export const MAX_CONTENT = 50_000;

/** The first items of `list` whose JSON fits `budget` characters (always at least one). */
export function fit<T>(list: readonly T[], budget: number): T[] {
  let used = 0;
  const out: T[] = [];
  for (const item of list) {
    used += JSON.stringify(item).length + 1;
    if (out.length && used > budget) break;
    out.push(item);
  }
  return out;
}
