"use client";

import { useState } from "react";
import { Alert, AlertDescription, Button } from "@beam/ui";
import { shrinkImage } from "@/lib/shrink-image";
import { uploadLinkPhoto } from "../actions";

/** Vercel refuses a request above 4.5 MB before the app sees it; a 2000 px photo stays far below. */
const MAX_BYTES = 4 * 1024 * 1024;

/** `failed` is keyed by the action's refusal, with `other` for the rest. */
export type PhotoUploadLabels = { choose: string; busy: string; added: string; left: string[]; done: string; failed: Record<string, string> };

/** The form behind a photo upload link: choosing photos sends them one by one; `left` counts down. */
export function PhotoUpload({ code, left: initial, labels }: { code: string; left: number; labels: PhotoUploadLabels }) {
  const [left, setLeft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ name: string; error?: string }[]>([]);

  async function send(files: File[]) {
    setBusy(true);
    setResults([]);
    for (const file of files) {
      let error: string | undefined;
      try {
        const photo = await shrinkImage(file, 2000);
        if (photo.size > MAX_BYTES) error = "file_too_large";
        else {
          const form = new FormData();
          form.set("code", code);
          form.set("file", photo, file.name);
          const result = await uploadLinkPhoto(form);
          if (result.ok) setLeft(result.data.left);
          else error = result.error.message;
        }
      } catch {
        error = "other";
      }
      setResults((all) => [...all, error ? { name: file.name, error: labels.failed[error] ?? labels.failed.other! } : { name: file.name }]);
      if (error === "link_not_valid") {
        setLeft(0);
        break;
      }
    }
    setBusy(false);
  }

  const added = results.some((r) => !r.error);
  return (
    <div className="grid gap-4">
      {left > 0 ? (
        <>
          <p className="text-sm text-muted-foreground">{labels.left[left]}</p>
          <Button asChild className="h-12 has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:opacity-60">
            <label>
              {busy ? labels.busy : labels.choose}
              <input
                type="file"
                className="sr-only"
                // Naming the types makes an iPhone hand over a JPEG instead of HEIC.
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                disabled={busy}
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = "";
                  if (files.length) void send(files);
                }}
              />
            </label>
          </Button>
        </>
      ) : null}
      <div aria-live="polite" className="grid gap-3">
        {results.length ? (
          <ul className="grid gap-1 text-sm">
            {results.map((r, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-3">
                <span className="max-w-full truncate">{r.name}</span>
                <span className={r.error ? "text-destructive" : "text-muted-foreground"}>{r.error ?? labels.added}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {added && !busy ? (
          <Alert>
            <AlertDescription>{labels.done}</AlertDescription>
          </Alert>
        ) : null}
      </div>
    </div>
  );
}
