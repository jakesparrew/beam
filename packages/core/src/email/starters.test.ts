import { describe, expect, it } from "vitest";
import { LOCALES } from "../i18n/locales";
import { validateDocument } from "./blocks";
import { completenessIssues, templateCompleteness } from "./completeness";
import { CreateCampaignInput, CreateTemplateInput } from "./inputs";
import { PLACEHOLDER_ID, STARTER_KEYS, starterDocument, starterInbox, starterOutline } from "./starters";

const full = { "nl-BE": "Onderwerp", "fr-BE": "Sujet", en: "Subject" };

describe("starters", () => {
  it("are valid documents, complete in all three languages, on BEAM's own look", () => {
    for (const key of STARTER_KEYS.filter((k) => k !== "blank")) {
      const doc = starterDocument(key);
      expect(validateDocument(doc)).toEqual({ ok: true });
      expect(doc.theme).toBeUndefined();
      expect(Object.keys(doc.locales).sort()).toEqual([...LOCALES].sort());
      expect(completenessIssues(templateCompleteness({ subject: full, preheader: full, document: doc }))).toEqual([]);
      // Real copy in each language, not the same words three times.
      const texts = LOCALES.map((l) => JSON.stringify(doc.locales[l]!.map((b) => ("text" in b ? b.text : "markdown" in b ? b.markdown : ""))));
      expect(new Set(texts).size).toBe(3);
    }
  });

  it("have what the brief lists, in order, with what staff must still choose on the placeholder", () => {
    expect(starterOutline("monthly")).toEqual(["heading", "text", "upcoming", "product", "button"]);
    expect(starterOutline("event")).toEqual(["image", "heading", "event", "text"]);
    expect(starterOutline("offer")).toEqual(["heading", "text", "promotion", "button"]);
    expect(starterOutline("blank")).toEqual([]);
    expect(starterDocument("blank")).toEqual({ schemaVersion: 1, locales: {} });
    const event = starterDocument("event").locales.en!;
    expect(event[0]).toMatchObject({ type: "image", fileId: PLACEHOLDER_ID, alt: "" });
    expect(event[2]).toMatchObject({ type: "event", sessionId: PLACEHOLDER_ID });
  });

  it("give a block the same id in every language and fresh ids on every call", () => {
    const a = starterDocument("monthly");
    const ids = (l: (typeof LOCALES)[number]) => a.locales[l]!.map((b) => b.id);
    expect(ids("fr-BE")).toEqual(ids("nl-BE"));
    expect(ids("en")).toEqual(ids("nl-BE"));
    expect(new Set(ids("en")).size).toBe(5);
    expect(starterDocument("monthly").locales.en!.map((b) => b.id)).not.toEqual(ids("en"));
  });

  it("announce one event when it is given: its card, its picture or none, and its title as the subject", () => {
    const sessionId = "11111111-1111-4111-8111-111111111111";
    const subject = { "nl-BE": "Lezing", "fr-BE": "Conférence", en: "" };
    const withPicture = starterDocument("event", { sessionId, imageFileId: "22222222-2222-4222-8222-222222222222", subject }).locales["nl-BE"]!;
    expect(withPicture.map((b) => b.type)).toEqual(["image", "heading", "event", "text"]);
    expect(withPicture[0]).toMatchObject({ fileId: "22222222-2222-4222-8222-222222222222" });
    expect(withPicture[2]).toMatchObject({ type: "event", sessionId });
    expect(starterDocument("event", { sessionId, imageFileId: null, subject }).locales.en!.map((b) => b.type)).toEqual(["heading", "event", "text"]);
    // An empty title in one language keeps the starter's own subject there.
    expect(starterInbox("event", { sessionId, imageFileId: null, subject }).subject).toEqual({ "nl-BE": "Lezing", "fr-BE": "Conférence", en: "An invitation from BEAM" });
    expect(starterDocument("monthly", { sessionId, imageFileId: null, subject }).locales.en!.some((b) => b.type === "event")).toBe(false);
  });

  it("are asked for by name when a template or campaign is created", () => {
    expect(CreateTemplateInput.parse({ name: "Mei", kind: "marketing", purpose: "newsletter", starter: "offer" })).toMatchObject({ starter: "offer" });
    expect(CreateCampaignInput.safeParse({ name: "Mei", purpose: "newsletter", starter: "weekly" }).success).toBe(false);
    expect(CreateCampaignInput.parse({ name: "Mei", purpose: "newsletter" })).not.toHaveProperty("starter");
  });
});
