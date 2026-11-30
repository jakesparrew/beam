/**
 * Test helpers of the connector's tool suites (not a test file itself): a connected staff member
 * with exactly the given permissions, a runner that calls a tool the way `tools/call` does, and
 * the check that no person-level key or seeded person value is in a result.
 */
import { expect } from "vitest";
import type { Db } from "@beam/db";
import { personTags, tags, type RoleKey } from "@beam/db/schema";
import { connect } from "../oauth/test-helpers";
import { resolveAccessToken } from "../oauth/server";
import { callTool } from "./protocol";

export type Identity = NonNullable<Awaited<ReturnType<typeof resolveAccessToken>>>;

/** Keys that would carry a person or a staff identity. `name` and `recipients` (a count) are checked by value. */
export const PERSON_KEY = /^(e-?mail|first_?name|last_?name|full_?name|phone(_?e164)?|address|birth.*|person_?ids?|members?|user_?id|created_?by_?user_?id|updated_?by_?user_?id)$/i;

/** A connection of a new staff member in `roleKey`, whose role is set to exactly `permissions`. */
export async function connectStaff(db: Db, permissions: readonly string[], roleKey: RoleKey = "marketing") {
  const c = await connect(db, permissions, roleKey);
  return { ...c, identity: (await resolveAccessToken(db, c.accessToken))! };
}

export function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysOf(v, out);
    }
  }
  return out;
}

/** No person-level key and none of `needles` (seeded names, emails, phones, ids) anywhere in the result. */
export function expectNoPerson(name: string, data: unknown, needles: readonly string[]) {
  const personKeys = [...keysOf(data)].filter((k) => PERSON_KEY.test(k));
  expect(personKeys, `${name} keys`).toEqual([]);
  const text = JSON.stringify(data);
  for (const needle of needles) expect(text.includes(needle), `${name} leaks ${needle}`).toBe(false);
}

/** `run` expects success and returns the structured result; `refused` expects a tool error and returns its text; `raw` returns what `tools/call` got (null: no such tool for this staff member). */
export function toolRunner(db: () => Db, identity: () => Identity) {
  const raw = (name: string, args: Record<string, unknown> = {}, as: Identity = identity()) => callTool(db(), as, name, args, { requestId: `req_${name}_${Math.random().toString(36).slice(2)}`, ip: null });
  return {
    raw,
    async run(name: string, args: Record<string, unknown> = {}, as?: Identity) {
      const result = await raw(name, args, as);
      expect(result, name).not.toBeNull();
      expect(result!.isError, `${name}: ${result!.content[0]?.text}`).toBe(false);
      return result!.structuredContent as Record<string, unknown>;
    },
    async refused(name: string, args: Record<string, unknown> = {}, as?: Identity) {
      const result = await raw(name, args, as);
      expect(result, name).not.toBeNull();
      expect(result!.isError, `${name} should be refused`).toBe(true);
      return result!.content[0]!.text;
    },
  };
}

/** A tag with `key`, on these persons. */
export async function tagPersons(db: Db, key: string, personIds: readonly string[]): Promise<void> {
  const [tag] = await db
    .insert(tags)
    .values({ key, name: { "nl-BE": key, "fr-BE": key, en: key } })
    .returning({ id: tags.id });
  if (personIds.length) await db.insert(personTags).values(personIds.map((personId) => ({ personId, tagId: tag!.id, source: "manual" as const, addedBy: { kind: "system" as const, id: null } })));
}
