/**
 * `listSessionOptions` (email's content library and session picker): only published, not
 * cancelled sessions that start after `now`, soonest first, capped; `kind` and `q` narrow the
 * list; `ids` returns exactly those sessions, started or not; never a webinar session.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@beam/db";
import { createTestDb, makeSession } from "@beam/db/testing";
import { resetRuntime } from "@/lib/testing";
import { listSessionOptions } from "./bookings";

const HOUR = 3_600_000;
const NOW = new Date("2027-03-01T09:00:00Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const published = { publishedAt: at(-48) };

let h: DbHandle;
const id: Record<string, string> = {};

beforeAll(async () => {
  h = await createTestDb();
  const make = async (key: string, overrides: Parameters<typeof makeSession>[1]) => void (id[key] = (await makeSession(h.db, { ...published, ...overrides })).id);
  await make("concert", { kind: "event", startsAt: at(72), title: { "nl-BE": "Klankconcert", "fr-BE": "Concert sonore", en: "Sound concert" } });
  await make("lecture", { kind: "event", startsAt: at(24), title: { "nl-BE": "Lezing 100%_slaap", "fr-BE": "Conférence", en: "Lecture" } });
  await make("day", { kind: "day", startsAt: at(2) });
  await make("started", { kind: "event", startsAt: at(-1) });
  await make("startsNow", { kind: "event", startsAt: NOW });
  await make("cancelled", { kind: "event", startsAt: at(30), status: "cancelled", cancelledAt: at(-2), cancelReason: "test" });
  await make("unpublished", { kind: "event", startsAt: at(31), publishedAt: null });
  await make("publishedLater", { kind: "event", startsAt: at(32), publishedAt: at(5) });
  await make("webinar", { kind: "event", startsAt: at(33), webinarId: randomUUID() });
  await make("dutchOnly", { kind: "event", startsAt: at(34), title: { "nl-BE": "Alleen Nederlands" } });
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const list = (input: Partial<Parameters<typeof listSessionOptions>[1]> = {}) => listSessionOptions(h.db, { locale: "en", now: NOW, limit: 50, ...input });

describe("listSessionOptions", () => {
  it("offers only published, live sessions that have not started, soonest first", async () => {
    const rows = await list();
    expect(rows.map((r) => r.sessionId)).toEqual([id.day, id.lecture, id.concert]);
    expect(rows[2]).toEqual({ sessionId: id.concert, kind: "event", title: "Sound concert", startsAt: at(72), imageFileId: null, location: null });
  });

  it("narrows by kind and searches the title of the locale", async () => {
    expect((await list({ kind: "event" })).map((r) => r.sessionId)).toEqual([id.lecture, id.concert]);
    expect((await list({ kind: "session" })).map((r) => r.sessionId)).toEqual([id.day]);
    expect((await list({ q: "CONCERT" })).map((r) => r.sessionId)).toEqual([id.concert]);
    expect((await list({ locale: "nl-BE", q: "klank" })).map((r) => r.title)).toEqual(["Klankconcert"]);
    // `%` and `_` are literal, and a session without a title in the locale is not offered there.
    expect((await list({ locale: "nl-BE", q: "100%_" })).map((r) => r.sessionId)).toEqual([id.lecture]);
    expect(await list({ q: "%" })).toEqual([]);
    expect((await list({ locale: "nl-BE", kind: "event" })).map((r) => r.sessionId)).toContain(id.dutchOnly);
  });

  it("caps the list", async () => {
    expect(await list({ limit: 2 })).toHaveLength(2);
    expect(await list({ limit: 0 })).toHaveLength(1);
  });

  it("returns exactly the asked ids, started or not, and nothing for none", async () => {
    const rows = await list({ ids: [id.concert!, id.started!, id.webinar!, randomUUID()] });
    expect(rows.map((r) => r.sessionId)).toEqual([id.started, id.concert]);
    expect(await list({ ids: [] })).toEqual([]);
  });
});
