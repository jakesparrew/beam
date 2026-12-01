/**
 * Saved sections of the builder: a block saved under a name (a leaf block, or a `columns` block
 * with its contents) to place in any email again. Shared by every staff member with
 * `email.write`, who can rename and delete them. A section keeps the block per language: the
 * language it was saved from and every other language of the email that held a block with the
 * same id; a language without its own copy takes the one it was saved from (the editor copies it
 * with new ids on insert, `sectionBlockFor`). Only content and a staff user id: no person data.
 */
import { z } from "zod";
import type { DbOrTx } from "@beam/db";
import { emailSections } from "@beam/db/schema";
import { ColumnsBlockSchema, LeafBlockSchema, MAX_DOCUMENT_BYTES, type Block } from "@beam/core/email";
import { LOCALES, type Locale } from "@beam/core/i18n";
import { asc, eq, NotFoundError, type Ctx } from "@/lib/ctx";

/** A section is one block: a leaf, or a `columns` block (dynamic content is not saved). */
const SectionBlock = z.union([LeafBlockSchema, ColumnsBlockSchema]);
const name = z.string().trim().min(1).max(80);

export const SaveSectionInput = z
  .object({
    name,
    sourceLocale: z.enum(LOCALES),
    content: z.object({ "nl-BE": SectionBlock.optional(), "fr-BE": SectionBlock.optional(), en: SectionBlock.optional() }).strict(),
  })
  .refine((i) => !!i.content[i.sourceLocale], { message: "source_missing", path: ["content"] })
  .refine((i) => JSON.stringify(i.content).length <= MAX_DOCUMENT_BYTES, { message: "too_large", path: ["content"] });
export const RenameSectionInput = z.object({ sectionId: z.uuid(), name });
export const DeleteSectionInput = z.object({ sectionId: z.uuid() });

export type EmailSection = { id: string; name: string; sourceLocale: Locale; content: Partial<Record<Locale, Block>>; updatedAt: string };

const columns = { id: emailSections.id, name: emailSections.name, sourceLocale: emailSections.sourceLocale, content: emailSections.content, updatedAt: emailSections.updatedAt };
const view = (r: { id: string; name: string; sourceLocale: Locale; content: Partial<Record<Locale, Block>>; updatedAt: Date }): EmailSection => ({ ...r, updatedAt: r.updatedAt.toISOString() });

/** Every saved section, by name. */
export async function listSections(tx: DbOrTx): Promise<EmailSection[]> {
  return (await tx.select(columns).from(emailSections).orderBy(asc(emailSections.name), asc(emailSections.createdAt))).map(view);
}

export async function saveSectionRecord(ctx: Ctx, input: z.infer<typeof SaveSectionInput>): Promise<EmailSection> {
  const createdByUserId = ctx.actor.kind === "staff" ? ctx.actor.userId : null;
  const [row] = await ctx.tx
    .insert(emailSections)
    .values({ name: input.name, sourceLocale: input.sourceLocale, content: input.content, createdByUserId, createdAt: ctx.now, updatedAt: ctx.now })
    .returning(columns);
  return view(row!);
}

export async function renameSectionRecord(ctx: Ctx, input: z.infer<typeof RenameSectionInput>): Promise<{ name: string }> {
  const [row] = await ctx.tx.update(emailSections).set({ name: input.name, updatedAt: ctx.now }).where(eq(emailSections.id, input.sectionId)).returning({ name: emailSections.name });
  if (!row) throw new NotFoundError("section_not_found");
  return row;
}

export async function deleteSectionRecord(ctx: Ctx, input: z.infer<typeof DeleteSectionInput>): Promise<{ sectionId: string }> {
  const [row] = await ctx.tx.delete(emailSections).where(eq(emailSections.id, input.sectionId)).returning({ id: emailSections.id });
  if (!row) throw new NotFoundError("section_not_found");
  return { sectionId: row.id };
}
