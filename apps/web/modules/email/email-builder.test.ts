/**
 * The email builder's server side (owner's review: "fully buildable like Mailchimp, with input
 * from the platform"): renaming from the top bar, the email's style from the draft to the
 * published HTML, and the frame the canvas draws around the blocks (sender and legal footer).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, makeUser } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { auditLog, campaigns, emailTemplates } from "@beam/db/schema";
import { newBlockId, SaveTemplateDraftInput, type BlockDocument } from "@beam/core/email";
import { LOCALES, type Locale } from "@beam/core/i18n";
import { eq } from "@/lib/ctx";
import { makeCtx, resetRuntime, staffActor } from "@/lib/testing";

const { completeCompany } = await import("./email-p3.fixtures");
const { getEditorFrame, getPreview, getTemplate } = await import("./queries");
const tpl = await import("./server/templates");
const { createCampaignRecord } = await import("./server/campaigns");

let h: DbHandle;
let userId: string;
beforeAll(async () => {
  h = await createTestDb();
  await completeCompany(h.db);
  userId = (await makeUser(h.db, { roleKey: "marketing" })).id;
});
afterAll(async () => {
  resetRuntime();
  await h.close();
});

const staff = () => makeCtx(h.db, staffActor({ userId, permissions: ["email.write", "email.send"] }));
const templateRow = async (id: string) => (await h.db.select().from(emailTemplates).where(eq(emailTemplates.id, id)))[0]!;
const all = (text: string) => Object.fromEntries(LOCALES.map((l) => [l, `${text} ${l}`])) as Record<Locale, string>;
const draftAt = async (templateId: string) => (await getTemplate(h.db, templateId))!.draftUpdatedAt!;

describe("the builder's top bar", () => {
  it("renames a marketing template, keeps its slug and audits the change", async () => {
    const { templateId } = await tpl.createTemplateRecord(staff(), { name: "Builder rename", kind: "marketing", purpose: "newsletter" });
    const before = await templateRow(templateId);
    await expect(tpl.renameTemplateRecord(staff(), { templateId, name: "Lentenieuws" })).resolves.toEqual({ name: "Lentenieuws" });
    const after = await templateRow(templateId);
    expect(after).toMatchObject({ name: "Lentenieuws", slug: before.slug });
    const audits = await h.db.select().from(auditLog).where(eq(auditLog.entityId, templateId));
    expect(audits.filter((a) => a.action === "email.template_rename")).toHaveLength(1);
    // The same name again changes and audits nothing.
    await tpl.renameTemplateRecord(staff(), { templateId, name: "Lentenieuws" });
    expect((await h.db.select().from(auditLog).where(eq(auditLog.entityId, templateId))).filter((a) => a.action === "email.template_rename")).toHaveLength(1);
  });

  it("refuses to rename an archived template", async () => {
    const { templateId } = await tpl.createTemplateRecord(staff(), { name: "Builder archived", kind: "marketing", purpose: "newsletter" });
    await tpl.archiveTemplateRecord(staff(), { templateId });
    await expect(tpl.renameTemplateRecord(staff(), { templateId, name: "Anders" })).rejects.toMatchObject({ code: "validation", message: "template_archived" });
  });
});

describe("starting points", () => {
  it("a new template or campaign can start from a starter, in every language; without one it is blank", async () => {
    const { templateId } = await tpl.createTemplateRecord(staff(), { name: "Builder starter", kind: "marketing", purpose: "newsletter", starter: "offer" });
    const doc = (await getTemplate(h.db, templateId))!.editing!.document!;
    for (const l of LOCALES) expect(doc.locales[l]!.map((b) => b.type)).toEqual(["heading", "text", "promotion", "button"]);
    const blank = await tpl.createTemplateRecord(staff(), { name: "Builder blank", kind: "marketing", purpose: "newsletter" });
    expect((await getTemplate(h.db, blank.templateId))!.editing!.document).toEqual({ schemaVersion: 1, locales: {} });

    const { campaignId } = await createCampaignRecord(staff(), { name: "Builder starter campaign", purpose: "newsletter", starter: "event" });
    const [campaign] = await h.db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    expect((await getTemplate(h.db, campaign!.templateId!))!.editing!.document!.locales["fr-BE"]!.map((b) => b.type)).toEqual(["image", "heading", "event", "text"]);
  });
});

describe("the email's style", () => {
  const styled = (theme: BlockDocument["theme"]): BlockDocument => ({
    schemaVersion: 1,
    ...(theme ? { theme } : {}),
    locales: Object.fromEntries(
      LOCALES.map((l) => [
        l,
        [
          { id: newBlockId(), type: "heading", level: 1, text: `Nieuws ${l}`, align: "center", background: "#fffaef" },
          { id: newBlockId(), type: "button", label: `Boek je sessie ${l}`, href: "https://beam.be", style: "primary", spaceAbove: "l" },
        ],
      ]),
    ),
  });

  it("is saved with the draft and reaches the preview and the published email", async () => {
    const ctx = staff();
    const { templateId } = await tpl.createTemplateRecord(ctx, { name: "Builder styled", kind: "marketing", purpose: "newsletter" });
    const document = styled({ pageBackground: "#212842", button: "#212842", buttonText: "#fffaef", buttonShape: "pill" });
    await tpl.saveTemplateDraftRecord(ctx, { templateId, draftUpdatedAt: await draftAt(templateId), subject: all("Onderwerp"), preheader: all("Voorbeeld"), document });
    expect((await getTemplate(h.db, templateId))!.editing!.document).toEqual(document);

    const preview = await getPreview(h.db, { templateId, use: "draft", locale: "nl-BE", as: { sample: "lead" } }, { canReadPersons: false });
    expect(preview!.html).toMatch(/<body[^>]*background-color:#212842/);
    expect(preview!.html).toMatch(/bgcolor="#212842"[^>]*style="[^"]*border-radius:999px/);
    expect(preview!.html).toContain("text-align:center");
    expect(preview!.html).toContain("padding-top:32px");

    const published = await tpl.publishTemplateRecord(ctx, { templateId, draftUpdatedAt: await draftAt(templateId) });
    const stored = (await getTemplate(h.db, templateId))!.current!;
    expect(stored.id).toBe(published.versionId);
    for (const l of LOCALES) expect(Object.values(stored.htmlByLocale![l]!)[0]).toMatch(/<body[^>]*background-color:#212842/);
    // The grey legal footer on a navy page: publishing goes through, with the warning.
    expect(published.warnings.some((w) => w.code === "low_contrast")).toBe(true);
  });

  it("refuses a colour that is not a colour before anything is saved", () => {
    const base = { templateId: "99999999-9999-4999-8999-999999999999", draftUpdatedAt: new Date(), subject: {}, preheader: {} };
    expect(SaveTemplateDraftInput.safeParse({ ...base, document: styled({ text: "#212842" }) }).success).toBe(true);
    expect(SaveTemplateDraftInput.safeParse({ ...base, document: styled({ text: "navy" }) }).success).toBe(false);
    expect(SaveTemplateDraftInput.safeParse({ ...base, document: { ...styled(undefined), theme: { glow: "#ffffff" } } }).success).toBe(false);
  });
});

describe("the frame around the blocks", () => {
  it("gives the sender name and the legal footer of the template's purpose in every language", async () => {
    const frame = await getEditorFrame(h.db, { kind: "marketing", purpose: "newsletter" });
    expect(frame.sender).not.toMatch(/[<>@]/);
    expect(frame.sender.length).toBeGreaterThan(0);
    for (const locale of LOCALES) expect(frame.footerHtml[locale]).toContain('class="beam-footer"');
    // A newsletter carries its unsubscribe link; a transactional email only the preferences link.
    expect(frame.footerHtml.en).toContain("Unsubscribe from the newsletter");
    const transactional = await getEditorFrame(h.db, { kind: "transactional", purpose: null });
    expect(transactional.footerHtml.en).toContain("Manage email preferences");
    expect(transactional.footerHtml.en).not.toContain("Unsubscribe");
  });
});
