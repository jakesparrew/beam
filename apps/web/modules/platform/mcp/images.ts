/**
 * Image tools of the Claude connector: the media library of BEAM (the one staff use in
 * `/admin/site/media`), an image from a public web address, and a one-time link where a person
 * chooses photos. Every image passes the library's own intake; nothing is deleted or replaced.
 */
import { z } from "zod";
import { LocalizedTextSchema } from "@beam/core/i18n";
import { appUrl } from "@/lib/auth";
import { addLibraryImage, listLibraryImages, setLibraryImageAlt } from "@/modules/site/api";
import { fetchImage } from "./fetch-image";
import { defineTool, type McpTool } from "./registry";
import { countImage, createUploadLink, DAILY_IMAGES, UPLOAD_LINK } from "./upload-link";

const LIBRARY = ["email.write", "site.edit"] as const;
const alt = LocalizedTextSchema.describe('What the picture shows, per language, for people who cannot see it, for example { "nl-BE": "...", "fr-BE": "...", "en": "..." }.');
const imageUrl = (fileId: string): string => appUrl(`/api/public/files/${fileId}`);
const USE = "Newsletters and events take the 'fileId' (image block: fileId; event: imageFileId); website pages take the 'mediaId'.";

export const imageTools: readonly McpTool[] = [
  defineTool({
    name: "list_images",
    title: "Find images in the library",
    description:
      "The images of BEAM's media library, newest first, 60 per page: file name, size in pixels, alt text per language, a public address to look at it, and the two ids. " +
      `${USE} Search by file name or alt text with 'q'. Use it before asking for a new photo, and after a person has used an upload link: their photos are then the first in the list.`,
    input: z.strictObject({
      q: z.string().trim().max(100).optional().describe("Part of the file name or the alt text."),
      cursor: z.iso.datetime({ offset: true }).optional().describe("The 'next' of the page before."),
    }),
    permissions: LIBRARY,
    access: "read",
    run: async (ctx, input) => {
      const { rows, next } = await listLibraryImages(ctx.tx, input);
      return {
        images: rows.map((m) => ({ mediaId: m.mediaId, fileId: m.fileId, fileName: m.name, width: m.width, height: m.height, alt: m.alt, isDecorative: m.isDecorative, addedAt: m.createdAt, url: imageUrl(m.fileId) })),
        next,
      };
    },
  }),

  defineTool({
    name: "add_image_from_url",
    title: "Add an image from a web address",
    description:
      "Copies one image from a public https address into BEAM's media library (JPEG, PNG, WebP or GIF, at most 10 MB). Give the address of the image file itself, not of a page that shows it. " +
      "Only use an image the staff member may use: their own site, or one they say they have the rights to. Returns the two ids. " +
      `${USE} Refused: addresses that are not public, files that are not an image, and more than ${DAILY_IMAGES} images per person per day.`,
    input: z.strictObject({
      url: z.string().trim().min(1).max(2000).describe("The https address of the image file."),
      alt: alt.optional(),
    }),
    permissions: LIBRARY,
    access: "write",
    openWorld: true,
    run: async (ctx, input) => {
      if (ctx.actor.kind === "staff") await countImage(ctx.tx, ctx.actor.userId, ctx.now);
      // ponytail: the download (10 s at most) holds this call's transaction; download first, in its own step, if connections run short.
      const { bytes, name } = await fetchImage(input.url);
      const image = await addLibraryImage(ctx, { bytes, name, alt: input.alt });
      return { ...image, url: imageUrl(image.fileId) };
    },
  }),

  defineTool({
    name: "create_upload_link",
    title: "Make a photo upload link",
    description:
      `A photo in this chat cannot be passed to BEAM. This makes a link the person opens on a phone or computer to choose photos: at most ${UPLOAD_LINK.photos}, within ${UPLOAD_LINK.ttlMs / 60_000} minutes, no sign-in needed. ` +
      "Give the person the link and ask them to say when they are done; then call list_images, where their photos come first. A new link ends the one before it. The photos go into the media library and are shown nowhere until they are used.",
    input: z.strictObject({}),
    permissions: LIBRARY,
    access: "write",
    run: async (ctx, _input, { grantId }) => ({
      ...(await createUploadLink(ctx.tx, grantId, ctx.now)),
      next: "Give the person this link. When they say they are done, call list_images.",
    }),
  }),

  defineTool({
    name: "set_image_alt",
    title: "Describe an image",
    description:
      "Sets the alt text of an image in the media library: one plain sentence per language on what the picture shows. Languages you leave out keep their text. A website page needs it in every language before it can go live. " +
      "It has no draft: pages that already show the image use the new text at once.",
    input: z.strictObject({ mediaId: z.uuid().describe("A 'mediaId' from list_images."), alt }),
    permissions: ["site.edit"],
    access: "write",
    run: async (ctx, input) => ({ mediaId: input.mediaId, ...(await setLibraryImageAlt(ctx, input)) }),
  }),
];
