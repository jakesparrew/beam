/** Who may see personal data in the chat: the signed-in customer, on the website and in the account. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle, Tx } from "@beam/db";
import { createTestDb, makePerson } from "@beam/db/testing";
import { makeCtx, resetRuntime } from "@/lib/testing";
import { importGrant } from "@/modules/credits/api";
import { runTool, toolsFor, type ToolCtx } from "./tools";

let h: DbHandle;
let personId = "";
beforeAll(async () => {
  h = await createTestDb();
  personId = (await makePerson(h.db)).id;
  await importGrant(h.db as unknown as Tx, makeCtx(h.db), { personId, productId: null, creditKind: "day", units: 4, expiresAt: null, idempotencyKey: `import:${randomUUID()}:row:1` });
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const ctx = (over: Partial<ToolCtx>): ToolCtx => ({
  db: h.db,
  locale: "nl-BE",
  role: "guide",
  personId: null,
  customerId: null,
  contactKnown: false,
  checkins: "allowed",
  now: new Date(),
  effects: { contactOffered: false, handoff: null, unanswered: [], bookingLinks: 0, shownLinks: [] },
  ...over,
});
const mine = (role: "guide" | "coach", signedIn: boolean) => toolsFor(role, signedIn).map((t) => t.name).filter((n) => n.startsWith("my_"));

describe("personal tools", () => {
  it("gives the website's guide the bookings and the balance of a signed-in customer, never the check-ins", async () => {
    expect(mine("guide", false)).toEqual([]);
    expect(mine("guide", true)).toEqual(["my_bookings", "my_balance"]);
    expect(mine("coach", true)).toEqual(["my_bookings", "my_balance", "my_checkins"]);
    const { result } = await runTool(ctx({ customerId: personId, personId }), "my_balance", {});
    expect(result).toMatchObject({ byKind: [{ kind: "day", remainingUnits: 4 }] });
    expect((await runTool(ctx({ customerId: personId, personId }), "my_checkins", {})).result).toEqual({ error: "unknown_tool: my_checkins" });
  });

  it("keeps a person known only by a typed email address out", async () => {
    expect((await runTool(ctx({ personId }), "my_balance", {})).result).toEqual({ error: "unknown_tool: my_balance" });
    expect((await runTool(ctx({ role: "coach", personId }), "my_balance", {})).result).toEqual({ error: "not_signed_in" });
  });
});
