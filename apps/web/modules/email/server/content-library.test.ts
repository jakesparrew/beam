/**
 * The editor's "BEAM content" library (`listEmailContent`, `resolveEmailContent`): both need
 * `email.write`; the library offers upcoming events and sessions, the shop's products and webinars
 * that have not started, never a started one, at most 50 per group, searched on the server; a row
 * carries an id, a title, a date or a price and an image URL and nothing else; `resolve` returns
 * the cards of the ids a document already points at.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, makeProduct, makeSession, makeUser } from "@beam/db/testing";
import { makeWebinar } from "@beam/db/testing/webinar-factories";
import type { DbHandle } from "@beam/db";
import { files, roles } from "@beam/db/schema";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
      set: (name: string, value: string) => void jar.set(name, value),
      delete: (name: string) => void jar.delete(name),
    }),
  headers: () => Promise.resolve(new Headers({ "x-forwarded-for": "192.0.2.56" })),
}));
vi.mock("next/server", () => ({ after: () => undefined }));

const actions = await import("../actions");
const { createAuthSession, SESSION_COOKIE } = await import("@/lib/auth");
const { eq, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");
const { CONTENT_GROUP_LIMIT, listContent } = await import("./content-library");

const HOUR = 3_600_000;
let handle: DbHandle;
const id: Record<string, string> = {};

async function asStaff(perms: string[]) {
  const user = await makeUser(handle.db, { roleKey: "sales" });
  await handle.db.update(roles).set({ permissions: perms }).where(eq(roles.key, "sales"));
  const { token } = await createAuthSession(handle.db, { userId: user.id, audience: "staff", roleKey: "sales", now: new Date(), mfaAt: new Date() });
  jar.set(SESSION_COOKIE, token);
}

beforeAll(async () => {
  handle = await createTestDb();
  setAppDb(handle.db);
  const db = handle.db;
  const soon = (hours: number) => new Date(Date.now() + hours * HOUR);
  const published = { publishedAt: soon(-48) };
  const [image] = await db
    .insert(files)
    .values({ kind: "image", name: "concert.png", mime: "image/png", sizeBytes: 1, bytes: new Uint8Array([1]), sha256: "0".repeat(64), isPublic: true })
    .returning({ id: files.id });
  id.concert = (await makeSession(db, { ...published, kind: "event", startsAt: soon(48), imageFileId: image!.id, title: { "nl-BE": "Klankconcert", "fr-BE": "Concert sonore", en: "Sound concert" } })).id;
  id.day = (await makeSession(db, { ...published, kind: "day", startsAt: soon(5) })).id;
  id.startedEvent = (await makeSession(db, { ...published, kind: "event", startsAt: soon(-1) })).id;
  id.pack = (await makeProduct(db, { kind: "package", priceCents: 22000, isShopVisible: true })).id;
  id.item = (await makeProduct(db, { kind: "item", itemCategory: "merchandise", priceCents: 1900, isShopVisible: true })).id;
  id.deskOnly = (await makeProduct(db, { kind: "item", itemCategory: "merchandise", priceCents: 500, isShopVisible: false })).id;
  id.webinar = (await makeWebinar(db, { startsAt: soon(72) }, { published: true })).id;
  id.startedWebinar = (await makeWebinar(db, { startsAt: soon(-1) }, { published: true })).id;
}, 120_000);
afterAll(async () => {
  resetRuntime();
  await handle.close();
});
beforeEach(() => jar.clear());

const list = async (input: Parameters<typeof actions.listEmailContent>[0]) => {
  const result = await actions.listEmailContent(input);
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
};

describe("BEAM content library", () => {
  it("needs email.write: forbidden without it, unauthorized for a customer", async () => {
    const calls = [() => actions.listEmailContent({ locale: "en" }), () => actions.resolveEmailContent({ locale: "en", sessionIds: [id.concert!] })];
    await asStaff(["persons.read", "bookings.read"]);
    for (const run of calls) expect(await run()).toMatchObject({ ok: false, error: { code: "forbidden" } });
    jar.clear();
    const customer = await makeUser(handle.db, { audience: "customer" });
    const { token } = await createAuthSession(handle.db, { userId: customer.id, audience: "customer", roleKey: null, now: new Date() });
    jar.set(SESSION_COOKIE, token);
    for (const run of calls) expect(await run()).toMatchObject({ ok: false, error: { code: "unauthorized" } });
  });

  it("offers upcoming events and sessions, shop products and webinars, never a started one", async () => {
    await asStaff(["email.write"]);
    const rows = await list({ locale: "en" });
    const ids = rows.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([id.concert, id.day, id.pack, id.item, id.webinar]));
    for (const hidden of [id.startedEvent, id.startedWebinar, id.deskOnly]) expect(ids).not.toContain(hidden);
    for (const r of rows.filter((x) => x.startsAt)) expect(new Date(r.startsAt!).getTime()).toBeGreaterThan(Date.now());
    // Grouped in library order: events, sessions, the product groups, webinars.
    expect([...new Set(rows.map((r) => r.group))]).toEqual(["events", "sessions", "packages", "items", "webinars"]);
    // A row is exactly these fields (the place is the session's own): nothing about people.
    const concert = rows.find((r) => r.id === id.concert)!;
    expect(Object.keys(concert).sort()).toEqual(["group", "id", "imageUrl", "kind", "location", "priceCents", "startsAt", "title"]);
    expect(concert).toMatchObject({ kind: "event", group: "events", title: "Sound concert", priceCents: null });
    expect(concert.startsAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(concert.imageUrl).toMatch(/^\/api\/public\/files\/[0-9a-f-]{36}$/);
    expect(rows.find((r) => r.id === id.pack)).toMatchObject({ kind: "product", group: "packages", startsAt: null, priceCents: 22000, imageUrl: null });
    expect(rows.find((r) => r.id === id.webinar)).toMatchObject({ kind: "webinar", group: "webinars", priceCents: null });
  });

  it("searches on the server, in the asked locale, and narrows to one kind for a picker", async () => {
    await asStaff(["email.write"]);
    expect((await list({ locale: "fr-BE", q: "sonore" })).map((r) => r.id)).toEqual([id.concert]);
    expect(await list({ locale: "en", q: "sonore" })).toEqual([]);
    expect(new Set((await list({ locale: "en", kind: "product" })).map((r) => r.kind))).toEqual(new Set(["product"]));
    expect(await actions.listEmailContent({ locale: "en", q: "x".repeat(81) })).toMatchObject({ ok: false, error: { code: "validation" } });
  });

  it("caps every group at 50", async () => {
    for (let i = 0; i < CONTENT_GROUP_LIMIT + 5; i++) {
      await makeSession(handle.db, { publishedAt: new Date(Date.now() - HOUR), kind: "event", startsAt: new Date(Date.now() + (100 + i) * HOUR), title: { "nl-BE": `Reeks ${i}`, "fr-BE": `Série ${i}`, en: `Series ${i}` } });
    }
    const events = (await listContent(handle.db, { locale: "en" })).filter((r) => r.group === "events");
    expect(events).toHaveLength(CONTENT_GROUP_LIMIT);
    // The soonest ones win the cap.
    expect(events[0]!.id).toBe(id.concert);
    expect((await listContent(handle.db, { locale: "en", q: "Series 5" })).map((r) => r.title)).toEqual(expect.arrayContaining(["Series 5", "Series 54"]));
  });

  it("resolves the cards of the ids a document points at, started ones included", async () => {
    await asStaff(["email.write"]);
    const result = await actions.resolveEmailContent({ locale: "nl-BE", sessionIds: [id.concert!, id.startedEvent!], productIds: [id.deskOnly!], webinarIds: [id.webinar!, "00000000-0000-4000-8000-000000000000"] });
    expect(result.ok && result.data.map((r) => r.id).sort()).toEqual([id.concert, id.startedEvent, id.deskOnly, id.webinar].sort());
    expect(result.ok && result.data.find((r) => r.id === id.concert)?.title).toBe("Klankconcert");
    expect(await actions.resolveEmailContent({ locale: "en", sessionIds: ["nope"] })).toMatchObject({ ok: false, error: { code: "validation" } });
  });
});
