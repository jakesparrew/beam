/**
 * Saved sections (the builder's "Save as section"): the actions need `email.write` and write
 * nothing without it; every staff member with it sees, renames and deletes every section; each
 * write is audited; a section is one leaf or `columns` block per language and must hold the
 * language it was saved from.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, makeUser } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { auditLog, emailSections, roles } from "@beam/db/schema";
import type { Block } from "@beam/core/email";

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

const actions = await import("./actions");
const { createAuthSession, SESSION_COOKIE } = await import("@/lib/auth");
const { eq, setAppDb } = await import("@/lib/ctx");
const { resetRuntime } = await import("@/lib/testing");

let handle: DbHandle;

/** A staff session whose role has exactly `perms` (each call its own role key, so sessions do not share one). */
async function asStaff(perms: string[], roleKey: "sales" | "marketing" = "sales") {
  const user = await makeUser(handle.db, { roleKey });
  await handle.db.update(roles).set({ permissions: perms }).where(eq(roles.key, roleKey));
  const { token } = await createAuthSession(handle.db, { userId: user.id, audience: "staff", roleKey, now: new Date(), mfaAt: new Date() });
  jar.set(SESSION_COOKIE, token);
  return user;
}

beforeAll(async () => {
  handle = await createTestDb();
  setAppDb(handle.db);
});
afterAll(async () => {
  resetRuntime();
  await handle.close();
});
beforeEach(async () => {
  jar.clear();
  await handle.db.delete(emailSections);
});

const heading = (text: string): Block => ({ id: "hd00000001", type: "heading", level: 2, text, align: "center" });
const columns: Block = {
  id: "co00000001",
  type: "columns",
  stackOnMobile: true,
  background: "#fffaef",
  columns: [
    { width: 50, blocks: [{ id: "tx00000001", type: "text", markdown: "Left" }] },
    { width: 50, blocks: [{ id: "up00000001", type: "upcoming", kind: "events", count: 2, ctaLabel: "Sign up" }] },
  ],
};

describe("saved sections", () => {
  it("refuse staff without email.write and write nothing", async () => {
    await asStaff(["persons.read"]);
    const id = "11111111-1111-4111-8111-111111111111";
    for (const result of [
      await actions.listEmailSections({}),
      await actions.saveEmailSection({ name: "Header", sourceLocale: "nl-BE", content: { "nl-BE": heading("Welkom") } }),
      await actions.renameEmailSection({ sectionId: id, name: "Other" }),
      await actions.deleteEmailSection({ sectionId: id }),
    ]) {
      expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } });
    }
    expect(await handle.db.select().from(emailSections)).toEqual([]);
  });

  it("are saved per language, shared by every staff member with email.write, renamed and deleted, each write audited", async () => {
    const author = await asStaff(["email.write"]);
    const saved = await actions.saveEmailSection({ name: "  Intro block  ", sourceLocale: "nl-BE", content: { "nl-BE": heading("Welkom"), en: heading("Welcome") } });
    expect(saved).toMatchObject({ ok: true, data: { name: "Intro block", sourceLocale: "nl-BE", content: { "nl-BE": heading("Welkom"), en: heading("Welcome") } } });
    const sectionId = saved.ok ? saved.data.id : "";
    expect((await handle.db.select().from(emailSections))[0]).toMatchObject({ createdByUserId: author.id });
    // A section with a columns block keeps its contents.
    expect(await actions.saveEmailSection({ name: "A two-column row", sourceLocale: "en", content: { en: columns } })).toMatchObject({ ok: true });

    // A colleague (another role, also with email.write) sees both, by name, and can rename and delete.
    await asStaff(["email.write"], "marketing");
    const list = await actions.listEmailSections({});
    expect(list.ok && list.data.map((s) => s.name)).toEqual(["A two-column row", "Intro block"]);
    expect(await actions.renameEmailSection({ sectionId, name: "Welcome block" })).toEqual({ ok: true, data: { name: "Welcome block" } });
    expect(await actions.deleteEmailSection({ sectionId })).toEqual({ ok: true, data: { sectionId } });
    expect(await actions.deleteEmailSection({ sectionId })).toMatchObject({ ok: false, error: { code: "not_found" } });
    const after = await actions.listEmailSections({});
    expect(after.ok && after.data.map((s) => s.name)).toEqual(["A two-column row"]);

    const audits = (await handle.db.select().from(auditLog).where(eq(auditLog.entityType, "email_section"))).map((a) => a.action).sort();
    expect(audits).toEqual(["email.section_delete", "email.section_rename", "email.section_save", "email.section_save"]);
  });

  it("must hold the language they were saved from, one leaf or columns block per language, and a name", async () => {
    await asStaff(["email.write"]);
    const dynamic = { id: "dy00000001", type: "dynamic", variants: [{ when: { status: "member" }, blocks: [] }], fallback: [] };
    for (const input of [
      { name: "No source", sourceLocale: "fr-BE", content: { "nl-BE": heading("Welkom") } },
      { name: "Dynamic", sourceLocale: "nl-BE", content: { "nl-BE": dynamic } },
      { name: "Two blocks", sourceLocale: "nl-BE", content: { "nl-BE": [heading("a"), heading("b")] } },
      { name: " ", sourceLocale: "nl-BE", content: { "nl-BE": heading("Welkom") } },
      { name: "Unknown language", sourceLocale: "nl-BE", content: { "nl-BE": heading("Welkom"), de: heading("Willkommen") } },
    ]) {
      expect(await actions.saveEmailSection(input)).toMatchObject({ ok: false, error: { code: "validation" } });
    }
    expect(await handle.db.select().from(emailSections)).toEqual([]);
  });
});
