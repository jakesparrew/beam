/** Search titles and descriptions: complete, within the limits the page editor enforces, and not repeated. */
import { describe, expect, it } from "vitest";
import { SEO_DESCRIPTION_MAX, SEO_DESCRIPTION_MIN, SEO_TITLE_MAX } from "@beam/core/site";
import { SITE_SEED_PAGES } from "./site";
import { PAGE_SEO } from "./site-seo";

describe("search titles", () => {
  it("every entry belongs to a seeded page", () => {
    const slugs = SITE_SEED_PAGES.map((p) => p.slug);
    expect(Object.keys(PAGE_SEO).filter((s) => !slugs.includes(s))).toEqual([]);
  });

  it("fit the limits in every language", () => {
    const wrong = SITE_SEED_PAGES.flatMap((p) =>
      [0, 1, 2].flatMap((i) => [
        ...(p.seoTitle[i]!.length > SEO_TITLE_MAX ? [`${p.slug} ${i} title ${p.seoTitle[i]!.length}`] : []),
        ...(p.description[i]!.length > SEO_DESCRIPTION_MAX || p.description[i]!.length < SEO_DESCRIPTION_MIN ? [`${p.slug} ${i} description ${p.description[i]!.length}`] : []),
      ]),
    );
    expect(wrong).toEqual([]);
  });

  it("no two pages share a title or description, and every title names BEAM", () => {
    for (const i of [0, 1, 2] as const) {
      expect(new Set(SITE_SEED_PAGES.map((p) => p.seoTitle[i])).size).toBe(SITE_SEED_PAGES.length);
      expect(new Set(SITE_SEED_PAGES.map((p) => p.description[i])).size).toBe(SITE_SEED_PAGES.length);
      expect(SITE_SEED_PAGES.filter((p) => !p.seoTitle[i].includes("BEAM")).map((p) => p.slug)).toEqual([]);
    }
  });
});
