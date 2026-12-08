/**
 * The photo upload link of the Claude connector: a chat cannot hand over a file, so Claude gives
 * the staff member a short-lived address where they (or someone they pass it to, on any phone)
 * choose a few photos. Each photo goes into the media library as that staff member.
 *
 * No table of its own: a link is `UPLOAD_LINK.photos` rows of `auth_verification_tokens`, one per
 * photo, that share the hash of the code. A photo takes one row away in the transaction that
 * stores it. The hash is salted with the purpose, so a code can never pass as a sign-in, invite or
 * reset token (or the other way round), and the daily purge removes what expired. On every use the
 * connection, the account and its permissions are read again: disconnecting ends the link too.
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { authVerificationTokens } from "@beam/db/schema";
import { appUrl } from "@/lib/auth";
import { and, ConflictError, createCtx, eq, gt, NotFoundError, sql, ValidationError, type Ctx, type DbOrTx } from "@/lib/ctx";
import { MAX_FILE_BYTES } from "@/lib/files";
import { rateLimit } from "@/lib/rate-limit";
import { addLibraryImage } from "@/modules/site/api";
import { mcpEnabled, resolveGrant, type BearerIdentity } from "../oauth/server";

export const UPLOAD_LINK = { photos: 5, ttlMs: 30 * 60_000 } as const;
/** Images one staff member can add through the connector per day, from a web address or a link. */
export const DAILY_IMAGES = 60;

const PURPOSE = "connector-photo:";
const CODE = /^[A-Za-z0-9_-]{43}$/;
const ofLink = (grant = "") => sql`${authVerificationTokens.identifier} like ${`${PURPOSE}${grant}%`}`;
const hashed = (code: string): string => createHash("sha256").update(`${PURPOSE}${code}`).digest("hex");

/** Counts one image of `userId`'s day; refused with `image_limit` above `DAILY_IMAGES`. */
export async function countImage(tx: DbOrTx, userId: string, now: Date): Promise<void> {
  const verdict = await rateLimit(tx, { key: `mcp:images:${userId}`, limit: DAILY_IMAGES, windowSeconds: 86_400 }, now);
  if (!verdict.ok) throw new ConflictError("image_limit");
}

/** A new link of this connection; the one before it stops working. */
export async function createUploadLink(tx: DbOrTx, grantId: string, now: Date): Promise<{ url: string; photos: number; expiresAt: Date }> {
  const code = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + UPLOAD_LINK.ttlMs);
  await tx.delete(authVerificationTokens).where(ofLink(`${grantId}:`));
  await tx.insert(authVerificationTokens).values(Array.from({ length: UPLOAD_LINK.photos }, (_, n) => ({ identifier: `${PURPOSE}${grantId}:${n}`, token: hashed(code), expires: expiresAt })));
  return { url: appUrl(`/admin/photos/${code}`), photos: UPLOAD_LINK.photos, expiresAt };
}

export type OpenUploadLink = { identity: BearerIdentity; left: number };

/** The link behind `code` while it can still take a photo, else null: unknown, used up, expired, disconnected or the connector switched off. */
export async function readUploadLink(db: DbOrTx, code: string, now: Date = new Date()): Promise<OpenUploadLink | null> {
  if (!CODE.test(code)) return null;
  const slots = await db
    .select({ identifier: authVerificationTokens.identifier })
    .from(authVerificationTokens)
    .where(and(eq(authVerificationTokens.token, hashed(code)), ofLink(), gt(authVerificationTokens.expires, now)));
  if (!slots.length || !(await mcpEnabled(db))) return null;
  const identity = await resolveGrant(db, slots[0]!.identifier.slice(PURPOSE.length).split(":")[0]!);
  return identity && { identity, left: slots.length };
}

/** Stores one photo of a link as its staff member. A photo that is refused does not use the link up. */
export async function storeLinkPhoto(ctx: Ctx, input: { code: string; file: Blob; name: string }): Promise<{ left: number }> {
  const link = await readUploadLink(ctx.tx, input.code, ctx.now);
  if (!link) throw new NotFoundError("link_not_valid");
  // Two photos at the same moment take different rows; the transaction gives the row back on a refusal.
  const taken = await ctx.tx
    .delete(authVerificationTokens)
    .where(
      sql`(${authVerificationTokens.identifier}, ${authVerificationTokens.token}) in (
        select identifier, token from auth_verification_tokens
        where token = ${hashed(input.code)} and identifier like ${`${PURPOSE}%`} and expires_at > ${ctx.now.toISOString()}::timestamptz
        limit 1 for update skip locked)`,
    )
    .returning({ identifier: authVerificationTokens.identifier });
  if (!taken.length) throw new NotFoundError("link_not_valid");
  if (input.file.size === 0) throw new ValidationError("not_an_image", { file: "required" });
  if (input.file.size > MAX_FILE_BYTES) throw new ValidationError("file_too_large", { file: "too_large" });
  const { identity } = link;
  await countImage(ctx.tx, identity.user.id, ctx.now);
  const asStaff = createCtx({ tx: ctx.tx, actor: identity.actor, requestId: ctx.requestId, ip: ctx.ip, locale: identity.user.locale, now: ctx.now });
  await addLibraryImage(asStaff, { bytes: new Uint8Array(await input.file.arrayBuffer()), name: input.name });
  return { left: link.left - 1 };
}
