/**
 * email/api reads for platform's Claude connector: `getAudienceEstimate`, `listCampaigns`,
 * `getCampaignOverview`, `listTemplates` and `getTemplateContent`. Counts, settings and content;
 * no recipient, person or staff id.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ after: () => undefined }));

import { createTestDb } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { setAppDb } from "@/lib/ctx";
import { resetRuntime } from "@/lib/testing";
import * as api from "./api";
import { bulkPersons, campaignRow, publishedTemplate, staff, staticSegment } from "./email-p6.fixtures";

const UNKNOWN = "00000000-0000-4000-8000-00000000abcd";

let h: DbHandle;
let author: { id: string; email: string };
let personIds: string[];
let segmentId: string;
let excludedId: string;
let templateId: string;
let campaignId: string;

beforeAll(async () => {
  h = await createTestDb();
  setAppDb(h.db);
  author = await staff(h.db);
  const dutch = await bulkPersons(h.db, 2, { locale: "nl-BE" });
  const french = await bulkPersons(h.db, 2, { locale: "fr-BE" });
  const silent = await bulkPersons(h.db, 1, { consent: false });
  personIds = [...dutch, ...french, ...silent];
  segmentId = await staticSegment(h.db, "Connector audience", personIds);
  excludedId = await staticSegment(h.db, "Connector exclusion", [french[0]!]);
  templateId = await publishedTemplate(h.db, "newsletter", ["nl-BE", "fr-BE"]);
  const campaign = await campaignRow(h.db, { name: "Connector spring news", templateId, createdByUserId: author.id, segmentId, excludeSegmentIds: [excludedId], recipientsCount: 3 });
  campaignId = campaign.id;
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

/** Nothing about a person or a staff member is in the value. */
function expectNoIdentity(value: unknown) {
  const text = JSON.stringify(value);
  for (const id of [...personIds, author.id, author.email]) expect(text).not.toContain(id);
}

describe("getAudienceEstimate", () => {
  it("splits the segment by reachability for the purpose and the reachable ones by language", async () => {
    const estimate = await api.getAudienceEstimate(h.db, { segmentId, purpose: "newsletter" });
    expect(estimate).toEqual({ total: 5, reachable: 4, byLocale: { "nl-BE": 2, "fr-BE": 2, en: 0 }, blockedByReason: { no_consent: 1 } });
    expectNoIdentity(estimate);
  });

  it("leaves the excluded segments out and counts another purpose on its own consent", async () => {
    expect(await api.getAudienceEstimate(h.db, { segmentId, excludeSegmentIds: [excludedId], purpose: "newsletter" })).toMatchObject({ total: 4, reachable: 3, byLocale: { "fr-BE": 1 } });
    expect(await api.getAudienceEstimate(h.db, { segmentId, purpose: "events" })).toMatchObject({ total: 5, reachable: 0 });
  });
});

describe("listCampaigns and getCampaignOverview", () => {
  it("lists campaigns with their segment name and recipient count, filtered by status and name", async () => {
    const list = await api.listCampaigns(h.db, { q: "Connector spring" });
    expect(list).toMatchObject({ total: 1, page: 1 });
    expect(list.items[0]).toMatchObject({ id: campaignId, name: "Connector spring news", status: "draft", purpose: "newsletter", segmentId, segmentName: "Connector audience", recipients: 3 });
    expect((await api.listCampaigns(h.db, { q: "Connector spring", status: "sent" })).items).toEqual([]);
    expectNoIdentity(list);
  });

  it("gives one campaign's status, template, audience and schedule", async () => {
    expect(await api.getCampaignOverview(h.db, UNKNOWN)).toBeNull();
    const overview = await api.getCampaignOverview(h.db, campaignId);
    expect(overview).toMatchObject({
      id: campaignId,
      name: "Connector spring news",
      status: "draft",
      purpose: "newsletter",
      template: { id: templateId, status: "published" },
      segment: { id: segmentId, name: "Connector audience" },
      excludedSegments: [{ id: excludedId, name: "Connector exclusion" }],
      scheduledAt: null,
      startedAt: null,
      recipientsCount: 3,
      sentCount: 0,
    });
    expect(Object.keys(overview!)).not.toContain("createdByUserId");
    expectNoIdentity(overview);
  });
});

describe("listTemplates and getTemplateContent", () => {
  it("lists templates with kind, purpose, status and the languages of the published version", async () => {
    const list = await api.listTemplates(h.db, { kind: "marketing" });
    expect(list.items.find((t) => t.id === templateId)).toMatchObject({ kind: "marketing", purpose: "newsletter", status: "published", locales: ["nl-BE", "fr-BE"], currentVersion: 1, hasDraft: false });
    expect((await api.listTemplates(h.db, { kind: "transactional" })).items.find((t) => t.id === templateId)).toBeUndefined();
  });

  it("gives the subject, preheader and block document of the current version, without compiled HTML", async () => {
    expect(await api.getTemplateContent(h.db, UNKNOWN)).toBeNull();
    const content = await api.getTemplateContent(h.db, templateId);
    expect(content).toMatchObject({ id: templateId, kind: "marketing", purpose: "newsletter", status: "published", isSystem: false, draft: null });
    expect(content!.current).toMatchObject({ version: 1, locales: ["nl-BE", "fr-BE"], subject: { "nl-BE": "Subject nl-BE", "fr-BE": "Subject fr-BE" }, document: { schemaVersion: 1 }, copy: null });
    expect(Object.keys(content!.current!.document!.locales).sort()).toEqual(["fr-BE", "nl-BE"]);
    expect(Object.keys(content!.current!).sort()).toEqual(["copy", "document", "locales", "preheader", "publishedAt", "subject", "version"]);
    expectNoIdentity(content);
  });
});
