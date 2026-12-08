/**
 * The filters of the Audience step: every option is a rule the database can run, the saved rule
 * opens as the same filters (whatever key order jsonb returns), and the same filters reuse the
 * audience they were saved as.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "@beam/db/testing";
import { makePerson } from "@beam/db/testing/factories";
import type { DbHandle } from "@beam/db";
import { makeCtx, resetRuntime, staffActor } from "@/lib/testing";
import { checkSegmentDefinition, findSegmentByRule, getSegmentDetail, saveSegment, segmentRuleAudienceSql } from "@/modules/crm/api";
import { AUDIENCE_FILTERS, AUDIENCE_PRESETS, filterRule, filtersOf, type AudienceFilters } from "./audience-filters";
import { staff } from "./email-p6.fixtures";
import { getAudienceEstimate, getAudienceSample } from "./server/plan";

let h: DbHandle;
let userId: string;
const NOW = new Date("2027-03-24T10:00:00Z");
const total = async (f: AudienceFilters) => (await getAudienceEstimate(h.db, { purpose: "newsletter", audience: segmentRuleAudienceSql(filterRule(f), [], NOW) })).total;

beforeAll(async () => {
  h = await createTestDb();
  userId = (await staff(h.db)).id;
  await makePerson(h.db, { locale: "nl-BE" });
  await makePerson(h.db, { locale: "fr-BE" });
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

describe("audience filters", () => {
  it("every option is a valid rule, runs, and opens as the same filter", async () => {
    for (const [key, options] of Object.entries(AUDIENCE_FILTERS)) {
      for (const option of Object.keys(options)) {
        const filters: AudienceFilters = { [key]: option };
        await checkSegmentDefinition(h.db, { definition: filterRule(filters), excludeSegmentIds: [] });
        expect(await total(filters), `${key}=${option}`).toBeGreaterThanOrEqual(0);
        expect(filtersOf(filterRule(filters)), `${key}=${option}`).toEqual(filters);
      }
    }
    for (const preset of Object.values(AUDIENCE_PRESETS)) expect(filtersOf(filterRule(preset))).toEqual(preset);
  });

  it("combines filters, and no filter is everyone", async () => {
    const everyone = await total({});
    expect(everyone).toBeGreaterThanOrEqual(2);
    expect(await total({ language: "fr-BE" })).toBeGreaterThanOrEqual(1);
    expect(await total({ language: "fr-BE" })).toBeLessThan(everyone);
    expect(await total({ language: "fr-BE", member: "yes" })).toBe(0);
    expect(await getAudienceSample(h.db, { purpose: "newsletter", audience: segmentRuleAudienceSql(filterRule({ member: "yes" }), [], NOW) })).toEqual([]);
  });

  it("finds the audience saved with the same filters; a rule built another way is not filters", async () => {
    const ctx = makeCtx(h.db, { actor: staffActor({ userId, roleKey: "marketing", permissions: ["email.write"] }), now: NOW });
    const filters: AudienceFilters = { language: "nl-BE", credits: "none", tag: "vip" };
    expect(await findSegmentByRule(h.db, filterRule(filters))).toBeNull();
    const { id } = await saveSegment(ctx, { name: "Dutch, no sessions left", kind: "dynamic", definition: filterRule(filters), excludeSegmentIds: [] });
    expect(await findSegmentByRule(h.db, filterRule(filters))).toBe(id);
    expect(filtersOf((await getSegmentDetail(h.db, id))!.definition)).toEqual(filters);
    expect(filtersOf({ op: "or", rules: [] })).toBeNull();
    expect(filtersOf({ op: "and", rules: [{ type: "field", field: "visits", cmp: "gt", value: 42 }] })).toBeNull();
  });
});
