/** `refreshSite` (`pnpm site:refresh`): an older demo database gets the current site; what staff edited stays. */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS_HOURS } from "@beam/core/booking";
import { DEFAULT_SITE_SETTINGS } from "@beam/core/site";
import type { DbHandle } from "../client";
import { settings } from "../schema/platform";
import { navMenus, pageRoutes, pages, pageVersions } from "../schema/site";
import { createTestDb } from "../testing";
import { seedDefaults } from "./run";
import { refreshSite, SITE_SEED_PAGES } from "./site";
import { BEAM_BUSINESS_HOURS, BEAM_COMPANY } from "./site-facts";

const now = new Date("2026-12-08T10:00:00Z");
let h: DbHandle;
beforeAll(async () => {
  h = await createTestDb();
});
afterAll(() => h.close());

const live = async (slug: string) => (await h.db.select({ v: pageVersions, pageId: pages.id }).from(pages).innerJoin(pageVersions, eq(pages.currentVersionId, pageVersions.id)).where(eq(pages.slug, slug)))[0]!;
const put = (key: string, value: unknown) => h.db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
const setting = async (key: string) => (await h.db.select().from(settings).where(eq(settings.key, key)))[0]!.value;

describe("refreshSite", () => {
  it("updates seeded pages and sample settings, keeps staff edits, and then has nothing left to do", async () => {
    await seedDefaults(h.db);
    // As the first demo was: short search titles, no EEQube page, sample company and hours, www.
    const terms = await live("terms");
    await h.db.update(pageVersions).set({ seo: { en: { title: "Terms", description: "The terms" } } }).where(eq(pageVersions.id, terms.v.id));
    const faq = await live("faq");
    await h.db.update(pageVersions).set({ changeSummary: "Edited by BEAM", seo: { en: { title: "Our own title", description: "x" } } }).where(eq(pageVersions.id, faq.v.id));
    const menus = await h.db.select().from(navMenus);
    const eeqube = await live("eeqube");
    for (const m of menus) {
      const without = (m.items as { target: { pageId?: string }; children?: { target: { pageId?: string } }[] }[]).map((it) => (it.children ? { ...it, children: it.children.filter((ch) => ch.target.pageId !== eeqube.pageId) } : it));
      await h.db.update(navMenus).set({ items: without as never }).where(eq(navMenus.key, m.key));
    }
    await h.db.delete(pageRoutes).where(eq(pageRoutes.pageId, eeqube.pageId));
    await h.db.update(pages).set({ currentVersionId: null, status: "draft" }).where(eq(pages.id, eeqube.pageId));
    await h.db.delete(pageVersions).where(eq(pageVersions.pageId, eeqube.pageId));
    await h.db.delete(pages).where(eq(pages.id, eeqube.pageId));
    await put("company", { ...BEAM_COMPANY, trade_name: "BEAM", vat_number: "BE0123456749", phone: "+32 9 000 00 00" });
    await put("business_hours", DEFAULT_BUSINESS_HOURS);
    await put("site", { ...DEFAULT_SITE_SETTINGS, canonical_origin: "https://www.beam.be", social_links: { instagram: "https://instagram.com/x" } });

    const result = await refreshSite(h.db, now);
    expect(result).toEqual({ created: ["eeqube"], updated: ["terms"], menus: ["header"], settings: ["company", "business_hours", "site"], keptAsEdited: ["faq"] });

    const after = await live("terms");
    expect(after.v).toMatchObject({ version: 2, state: "published", basedOnVersionId: terms.v.id });
    expect(after.v.seo.en!.title).toBe(SITE_SEED_PAGES.find((p) => p.slug === "terms")!.seoTitle[2]);
    expect((await h.db.select().from(pageRoutes).where(eq(pageRoutes.pageId, terms.pageId))).every((r) => r.versionId === after.v.id)).toBe(true);
    expect((await live("faq")).v.seo.en!.title).toBe("Our own title");
    expect(await setting("company")).toEqual(BEAM_COMPANY);
    expect(await setting("business_hours")).toEqual(BEAM_BUSINESS_HOURS);
    expect(await setting("site")).toMatchObject({ canonical_origin: "https://beam.be", social_links: { instagram: "https://instagram.com/x" } });

    expect(await refreshSite(h.db, now)).toEqual({ created: [], updated: [], menus: [], settings: [], keptAsEdited: ["faq"] });
  });

  it("leaves settings that staff filled in", async () => {
    await put("company", { ...BEAM_COMPANY, phone: "+32 9 111 11 11" });
    await put("business_hours", { ...DEFAULT_BUSINESS_HOURS, note: { en: "Own note" } });
    await put("site", { ...DEFAULT_SITE_SETTINGS, canonical_origin: "https://staging.beam.be" });
    expect((await refreshSite(h.db, now)).settings).toEqual([]);
  });
});
