/**
 * `getSegmentDetail(tx, segmentId)` (platform's Claude connector): one segment's own row with
 * its rule, exclusions and stored count. It never returns a member.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, makePerson } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { segmentMembers, segments } from "@beam/db/schema";

process.env.SENSITIVE_DATA_KEY_V1 ??= randomBytes(32).toString("base64");

const api = await import("@/modules/crm/api");
const fixtures = await import("./test-fixtures");
const { eq, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");

let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

describe("getSegmentDetail", () => {
  it("returns null for an unknown segment", async () => {
    expect(await api.getSegmentDetail(h.db, "00000000-0000-4000-8000-00000000abcd")).toBeNull();
  });

  it("returns the rule, the exclusions and the stored count, and nothing about a member", async () => {
    const excluded = await fixtures.insertSegment(h.db, { name: "Staff", kind: "static" });
    const id = await fixtures.insertSegment(h.db, { name: "VIP", kind: "dynamic", definition: fixtures.tagRule("vip"), excludeSegmentIds: [excluded] });
    const person = await makePerson(h.db);
    await h.db.insert(segmentMembers).values({ segmentId: id, personId: person.id, source: "rule" });
    const countedAt = new Date("2026-11-10T09:00:00Z");
    await h.db.update(segments).set({ lastCount: 1, lastCountedAt: countedAt, description: "Tagged vip" }).where(eq(segments.id, id));

    const detail = await api.getSegmentDetail(h.db, id);
    expect(detail).toEqual({
      id,
      name: "VIP",
      description: "Tagged vip",
      kind: "dynamic",
      definition: fixtures.tagRule("vip"),
      excludeSegmentIds: [excluded],
      isArchived: false,
      lastCount: 1,
      lastCountedAt: countedAt,
    });
    expect(JSON.stringify(detail)).not.toContain(person.id);
  });

  it("returns an archived segment too, marked as such", async () => {
    const id = await fixtures.insertSegment(h.db, { name: "Old", kind: "static", isArchived: true });
    expect(await api.getSegmentDetail(h.db, id)).toMatchObject({ id, isArchived: true, lastCount: null });
  });
});
