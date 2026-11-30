/**
 * The email builder's server side (owner's review: "fully buildable like Mailchimp, with input
 * from the platform"): renaming from the top bar, and the frame the canvas draws around the
 * blocks (sender and legal footer).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, makeUser } from "@beam/db/testing";
import type { DbHandle } from "@beam/db";
import { auditLog, emailTemplates } from "@beam/db/schema";
import { LOCALES } from "@beam/core/i18n";
import { eq } from "@/lib/ctx";
import { makeCtx, resetRuntime, staffActor } from "@/lib/testing";

const { completeCompany } = await import("./email-p3.fixtures");
const { getEditorFrame } = await import("./queries");
const tpl = await import("./server/templates");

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
