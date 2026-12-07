import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestDb, makePerson } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { validateSegmentRule } from "@beam/core/crm";
import { countStarters, SEGMENT_STARTERS, STARTER_KEYS } from "./starters";

let handle: DbHandle;
beforeAll(async () => {
  handle = await createTestDb();
});
afterAll(() => handle.close());

it.each(STARTER_KEYS)("%s is a rule the builder accepts", (key) => {
  expect(validateSegmentRule(SEGMENT_STARTERS[key])).toMatchObject({ ok: true });
});

it("counts a person without a visit as never visited, and in no other group", async () => {
  await makePerson(handle.db);
  expect(await countStarters(handle.db, new Date())).toEqual({ newsletter: 0, members: 0, lapsed: 0, leads: 1, credits: 0, events: 0 });
});
