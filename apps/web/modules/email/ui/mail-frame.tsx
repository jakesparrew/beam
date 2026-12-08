"use client";
/** A stored mail at its full height, to look at: no scroll bar of its own, no scripts, no clicks. */
import { useState } from "react";

export function MailFrame({ title, html }: { title: string; html: string }) {
  const [height, setHeight] = useState(480);
  return (
    <iframe
      title={title}
      srcDoc={html}
      // Same origin only to measure the height; without `allow-scripts` nothing in the mail runs.
      sandbox="allow-same-origin"
      onLoad={(e) => {
        const doc = e.currentTarget.contentDocument;
        // Attached images (the check-in code) are not stored with the mail.
        for (const img of doc?.querySelectorAll<HTMLElement>('img[src^="cid:"]') ?? []) img.style.display = "none";
        setHeight(doc?.documentElement.scrollHeight ?? 480);
      }}
      style={{ height }}
      tabIndex={-1}
      className="pointer-events-none w-full rounded-xl border border-border bg-white"
    />
  );
}
