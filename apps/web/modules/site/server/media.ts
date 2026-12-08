/**
 * The intake of the media library, as functions of a `Ctx`: the upload action and platform's Claude
 * connector (photo from a URL, one-time upload link) store an image through the same checks. JPEG,
 * PNG, WebP or GIF up to 10 MB; the type and the dimensions come from the file header, so SVG, AVIF
 * and renamed files are refused. The caller checks the permission.
 */
import { mediaAssets, products, sessions } from "@beam/db/schema";
import type { LocalizedText } from "@beam/core/i18n";
import { imageSize } from "@beam/core/site";
import { eq, NotFoundError, ValidationError, type Ctx, type DbOrTx } from "@/lib/ctx";
import { IMAGE_MIMES, storeFile } from "@/lib/files";

export type AddImageInput = {
  bytes: Uint8Array;
  /** The type the sender declared; it must be the type the bytes have. Left out: the bytes decide. */
  mime?: string | undefined;
  name?: string | undefined;
  alt: LocalizedText;
  isDecorative: boolean;
};

export async function addImageRecord(ctx: Ctx, input: AddImageInput): Promise<{ mediaId: string; fileId: string; width: number; height: number }> {
  if (input.mime !== undefined && !(IMAGE_MIMES as readonly string[]).includes(input.mime)) throw new ValidationError("type_not_allowed", { file: "type_not_allowed" });
  const size = imageSize(input.bytes);
  if (!size || (input.mime !== undefined && size.mime !== input.mime)) throw new ValidationError("not_an_image", { file: "not_an_image" });
  const name = input.name || `image.${size.mime.split("/")[1]}`;
  const { fileId } = await storeFile(ctx, { kind: "image", name, mime: size.mime, bytes: input.bytes, isPublic: true });
  const [row] = await ctx.tx
    .insert(mediaAssets)
    .values({
      fileId,
      alt: input.alt,
      isDecorative: input.isDecorative,
      width: size.width,
      height: size.height,
      source: "upload",
      uploadedByUserId: ctx.actor.kind === "staff" ? ctx.actor.userId : null,
    })
    .returning({ id: mediaAssets.id });
  await ctx.audit({ action: "site.media.upload", entityType: "media_asset", entityId: row!.id, newValue: { fileId, name, mime: size.mime, width: size.width, height: size.height, sizeBytes: input.bytes.byteLength } });
  return { mediaId: row!.id, fileId, width: size.width, height: size.height };
}

/** Sets the alt text of the languages given; the other languages, the caption and the credit stay. */
export async function setAltRecord(ctx: Ctx, input: { mediaId: string; alt: LocalizedText }): Promise<{ alt: LocalizedText; isDecorative: boolean }> {
  const [row] = await ctx.tx.select().from(mediaAssets).where(eq(mediaAssets.id, input.mediaId)).for("update");
  if (!row) throw new NotFoundError("media_not_found");
  const next = { alt: { ...row.alt, ...input.alt }, isDecorative: false };
  await ctx.tx.update(mediaAssets).set({ ...next, updatedAt: ctx.now }).where(eq(mediaAssets.id, row.id));
  await ctx.audit({ action: "site.media.update", entityType: "media_asset", entityId: row.id, oldValue: { alt: row.alt, isDecorative: row.isDecorative }, newValue: next });
  return next;
}

/** True when an email, an event or a product shows the file: deleting it would break what they show (sent mails load it too). */
export async function isFileUsedElsewhere(db: DbOrTx, fileId: string): Promise<boolean> {
  const [session] = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.imageFileId, fileId)).limit(1);
  if (session) return true;
  const [product] = await db.select({ id: products.id }).from(products).where(eq(products.imageFileId, fileId)).limit(1);
  if (product) return true;
  const { isImageInEmails } = await import("@/modules/email/api");
  return isImageInEmails(db, fileId);
}
