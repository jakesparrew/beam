/**
 * `listWebinarOptions` (email's content library and webinar picker): published webinars offered
 * in the locale that have not started (soonest first), then on-demand ones; never a draft, live,
 * ended, cancelled or archived one; `q` searches the title; capped; `ids` returns exactly those
 * public webinars.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@beam/db";
import { createTestDb, makeUser } from "@beam/db/testing";
import { makeCtx } from "@/lib/testing";
import { listWebinarOptions } from "./api";
import { makeWebinar, WEBINAR_TITLE } from "./test/factories";

const HOUR = 3_600_000;
const NOW = new Date("2027-03-01T09:00:00Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);

let h: DbHandle;
const id: Record<string, string> = {};

beforeAll(async () => {
  h = await createTestDb();
  makeCtx(h.db);
  const ownerUserId = (await makeUser(h.db)).id;
  const make = async (key: string, overrides: Parameters<typeof makeWebinar>[1], published = true) => void (id[key] = (await makeWebinar(h.db, { ownerUserId, ...overrides }, { published })).id);
  await make("later", { startsAt: at(72), title: { ...WEBINAR_TITLE, en: "Breathe 100%_calm" } });
  await make("soon", { startsAt: at(3), mode: "simulive" });
  await make("onDemand", { mode: "on_demand", startsAt: null });
  await make("started", { startsAt: at(-1) });
  await make("live", { startsAt: at(-1), status: "live" });
  await make("ended", { startsAt: at(-30), status: "ended" });
  await make("draft", { startsAt: at(5) }, false);
  await make("cancelled", { startsAt: at(6), status: "cancelled", cancelledReason: "test" });
  await make("dutchOnly", { startsAt: at(7), locales: ["nl-BE"] });
}, 120_000);
afterAll(async () => {
  await h.close();
});

const list = (input: Partial<Parameters<typeof listWebinarOptions>[1]> = {}) => listWebinarOptions(h.db, { locale: "en", now: NOW, limit: 50, ...input });

describe("listWebinarOptions", () => {
  it("offers published webinars that have not started, soonest first, then on-demand ones", async () => {
    const rows = await list();
    expect(rows.map((r) => r.webinarId)).toEqual([id.soon, id.later, id.onDemand]);
    expect(rows[0]).toEqual({ webinarId: id.soon, title: WEBINAR_TITLE.en, mode: "simulive", startsAt: at(3) });
    expect(rows[2]).toMatchObject({ mode: "on_demand", startsAt: null });
  });

  it("lists a webinar only in the locales it is offered in, searches the title and caps the list", async () => {
    expect((await list({ locale: "nl-BE" })).map((r) => r.webinarId)).toContain(id.dutchOnly);
    expect((await list({ q: "100%_" })).map((r) => r.webinarId)).toEqual([id.later]);
    // `%` and `_` are literal characters, not wildcards.
    expect(await list({ q: "%calm" })).toEqual([]);
    expect(await list({ limit: 2 })).toHaveLength(2);
  });

  it("returns exactly the asked public webinars by id, started or not", async () => {
    const rows = await list({ ids: [id.later!, id.ended!, id.draft!, id.cancelled!, "not-a-uuid"] });
    expect(rows.map((r) => r.webinarId)).toEqual([id.ended, id.later]);
    expect(await list({ ids: [] })).toEqual([]);
  });
});
