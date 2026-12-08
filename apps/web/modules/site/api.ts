/**
 * site's cross-module door (02-data-model section 6.11, site spec section 4). A barrel created by
 * site-P1: every function another module calls, with its final signature, re-exported from the
 * `server/<area>.ts` file of the package that implements it (legal: site-P5, urls: site-P2,
 * settings: site-P3, referral: site-P9). Until then the functions throw `NotImplementedError`,
 * except `portalUrl` (pure) and `readReferralCode` (`null` before R3, build order section 2).
 * `PortalSiteChrome` is site-internal and not exported (cross-module D65).
 */
import type { DbOrTx } from "@beam/db";
import type { Locale, LocalizedText } from "@beam/core/i18n";
import { actorHasPermission, type Ctx } from "@/lib/ctx";
import type { NewPageInput, PageDraftReport, PagePatch } from "./server/connector";

export type { LegalKey, PortalRoute, SiteSettings, TermsContext } from "@beam/core/site";
export { getCurrentLegalVersion, getLegalLinks, hasAcceptedCurrentTerms, recordTermsAcceptance } from "./server/legal";
export type { CurrentLegalVersion, RecordTermsAcceptanceInput } from "./server/legal";
export { getEventPageUrl, getPageUrl, portalUrl } from "./server/urls";
export { getSiteSettings } from "./server/settings";
export { readReferralCode } from "./server/referral";
/** The kind of the published page at `/<prefix>/<path>` in `locale`, or null (forms rule A2 branch 7). */
export { getPageKindByPath } from "./server/page-kind";
/**
 * The visit's stored UTM landing (rule 40). Client-safe itself, but this barrel also carries
 * server-only code: a client component imports it from `@beam/core/site`.
 */
export { readStoredUtm, UTM_STORAGE_KEY } from "@beam/core/site";
export type { StoredUtm } from "@beam/core/site";

/*
 * The website for platform's Claude connector, as the staff actor of `ctx`: the media library,
 * page drafts and the booking links. Nothing here publishes. Loaded on use: `@/lib/auth` and the
 * admin queries' forms and webinar apis import this barrel.
 */
export type { NewPageInput, PageDraftReport, PagePatch } from "./server/connector";

/** The address behind a "Book" button, one per channel; `campaign` counts one campaign apart. */
export async function listBookingLinks(input: { locale: Locale; campaign?: string | undefined }): Promise<{ channel: string; url: string }[]> {
  const { BOOKING_LINK_CHANNELS, bookingLink } = await import("./server/booking-links");
  return BOOKING_LINK_CHANNELS.map((c) => ({ channel: c.key, url: bookingLink(c, input) }));
}

/** The image library is the website's, but the newsletter editor stores images too: either permission opens it. */
function requireLibrary(ctx: Ctx): void {
  if (!actorHasPermission(ctx.actor, "email.write")) ctx.require("site.edit");
}

/** Images newest first, 60 per page; `q` searches the file name and the alt texts. */
export async function listLibraryImages(db: DbOrTx, input: { q?: string | undefined; cursor?: string | undefined } = {}) {
  const { listMedia } = await import("./queries/admin");
  return listMedia({ ...(input.q ? { q: input.q } : {}), ...(input.cursor ? { cursor: input.cursor } : {}) }, db);
}

/** The library's own intake: type and size from the bytes, at most 10 MB, no SVG. */
export async function addLibraryImage(ctx: Ctx, input: { bytes: Uint8Array; name?: string | undefined; alt?: LocalizedText | undefined }) {
  requireLibrary(ctx);
  const { addImageRecord } = await import("./server/media");
  return addImageRecord(ctx, { bytes: input.bytes, name: input.name, alt: input.alt ?? {}, isDecorative: false });
}

/** The alt text of the languages given. Live pages that show the image use it at once, hence `site.edit`. */
export async function setLibraryImageAlt(ctx: Ctx, input: { mediaId: string; alt: LocalizedText }) {
  ctx.require("site.edit");
  const [{ setAltRecord }, { MEDIA_TAGS, revalidateSite }] = await Promise.all([import("./server/media"), import("./server/cache")]);
  const result = await setAltRecord(ctx, input);
  // ponytail: before the commit; a visit in that instant keeps the old alt text until the next change or the cache's end.
  revalidateSite(MEDIA_TAGS);
  return result;
}

/** Every page with its state, as the back-office lists them. */
export async function listSitePages(db: DbOrTx, input: { q?: string | undefined; locale: Locale }) {
  const { listPagesForAdmin } = await import("./queries/admin");
  return listPagesForAdmin(input.q ? { q: input.q } : {}, input.locale, db);
}

/** One page: what is live, the draft, and what publishing the newest of the two would still refuse. */
export async function getSitePage(db: DbOrTx, pageId: string) {
  const { getPageEditor } = await import("./queries/admin");
  return getPageEditor(pageId, db);
}

export async function createPageDraft(ctx: Ctx, input: NewPageInput): Promise<PageDraftReport> {
  ctx.require("site.edit");
  const connector = await import("./server/connector");
  return connector.createPageDraft(ctx, input);
}

/** Changes a page's draft (made from the live version on the first change); the live page stays as it is. */
export async function updatePageDraft(ctx: Ctx, pageId: string, patch: PagePatch): Promise<PageDraftReport> {
  ctx.require("site.edit");
  const connector = await import("./server/connector");
  return connector.patchPageDraft(ctx, pageId, patch);
}
