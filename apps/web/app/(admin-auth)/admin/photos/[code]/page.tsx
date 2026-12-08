import { getAppDb } from "@/lib/ctx";
import { adminAuthLocale, translator } from "@/lib/i18n";
import { readUploadLink } from "@/modules/platform/mcp/upload-link";
import { PhotoUpload } from "@/modules/platform/ui/photo-upload";

export const metadata = { robots: { index: false, follow: false } };

/**
 * `/admin/photos/[code]`: the page behind a photo upload link of the Claude connector. No sign-in,
 * the code is the key (`upload-link.ts`): a few photos, half an hour, only into the media library.
 * It shows nothing of BEAM.
 */
export default async function PhotoUploadPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const tr = translator(await adminAuthLocale());
  const t = (k: string, p?: Record<string, string | number>) => tr(`platform.photos.${k}`, p);
  const link = await readUploadLink(await getAppDb(), code);
  return (
    <>
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        {link ? <p className="text-sm text-muted-foreground">{t("intro")}</p> : <p role="alert">{t("invalid")}</p>}
      </header>
      {link ? (
        <PhotoUpload
          code={code}
          left={link.left}
          labels={{
            choose: t("choose"),
            busy: t("busy"),
            added: t("added"),
            done: t("done"),
            left: Array.from({ length: link.left + 1 }, (_, count) => t("left", { count })),
            failed: { not_an_image: t("failed_type"), file_too_large: t("failed_size"), image_limit: t("failed_limit"), link_not_valid: t("invalid"), other: t("failed") },
          }}
        />
      ) : null}
    </>
  );
}
