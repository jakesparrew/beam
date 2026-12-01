/**
 * The few icons of the block editor (drag handle, block toolbar, formatting bar, undo and redo)
 * as inline SVG: 16 px, drawn with the text colour, hidden from assistive technology (the control
 * that holds one carries the name).
 */
import type { ReactNode } from "react";

const PATHS = {
  grip: (
    <>
      <circle cx="6" cy="4" r="1" fill="currentColor" />
      <circle cx="10" cy="4" r="1" fill="currentColor" />
      <circle cx="6" cy="8" r="1" fill="currentColor" />
      <circle cx="10" cy="8" r="1" fill="currentColor" />
      <circle cx="6" cy="12" r="1" fill="currentColor" />
      <circle cx="10" cy="12" r="1" fill="currentColor" />
    </>
  ),
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  down: <path d="M8 3v10M4 9l4 4 4-4" />,
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
    </>
  ),
  trash: <path d="M2.5 4.5h11M6.5 4.5v-2h3v2M4 4.5l.6 8a1 1 0 0 0 1 1h4.8a1 1 0 0 0 1-1l.6-8M6.75 7v4M9.25 7v4" />,
  plus: <path d="M8 3v10M3 8h10" />,
  move: <path d="M3 8h9M9 4.5 12.5 8 9 11.5M3 3.5v9" />,
  undo: <path d="M5.5 3 2.5 6l3 3M2.5 6h6.75a3.75 3.75 0 0 1 0 7.5H6" />,
  redo: <path d="M10.5 3l3 3-3 3M13.5 6H6.75a3.75 3.75 0 0 0 0 7.5H10" />,
  link: <path d="M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2-2a2.75 2.75 0 0 0-3.9-3.9l-.75.75M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2 2a2.75 2.75 0 0 0 3.9 3.9l.75-.75" />,
  bullets: (
    <>
      <path d="M6.5 4h7M6.5 8h7M6.5 12h7" />
      <circle cx="3" cy="4" r="0.9" fill="currentColor" />
      <circle cx="3" cy="8" r="0.9" fill="currentColor" />
      <circle cx="3" cy="12" r="0.9" fill="currentColor" />
    </>
  ),
  numbers: <path d="M7 4h6.5M7 8h6.5M7 12h6.5M2.5 3.25 3.5 2.75v3.5M2.5 10.25c.4-.6 2-.5 1.9.5-.1.7-1.9 1.4-1.9 2.25h2" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.25 10.25 3.25 3.25" />
    </>
  ),
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  back: <path d="M13 8H3M7 4 3 8l4 4" />,
  desktop: (
    <>
      <rect x="2" y="3" width="12" height="8" rx="1" />
      <path d="M6 13.5h4M8 11v2.5" />
    </>
  ),
  mobile: (
    <>
      <rect x="4.5" y="2" width="7" height="12" rx="1.5" />
      <path d="M7.25 11.75h1.5" />
    </>
  ),
  more: (
    <>
      <circle cx="3.5" cy="8" r="1" fill="currentColor" />
      <circle cx="8" cy="8" r="1" fill="currentColor" />
      <circle cx="12.5" cy="8" r="1" fill="currentColor" />
    </>
  ),
  eye: (
    <>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  panel: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M10 3v10" />
    </>
  ),
  check: <path d="m3.5 8.5 3 3 6-7" />,
  bookmark: <path d="M4.5 2.5h7v11L8 11l-3.5 2.5z" />,
  alignLeft: <path d="M2.5 4h11M2.5 8h7M2.5 12h9" />,
  alignCenter: <path d="M2.5 4h11M4.5 8h7M3.5 12h9" />,
  alignRight: <path d="M2.5 4h11M6.5 8h7M4.5 12h9" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>
      {PATHS[name]}
    </svg>
  );
}

const BLOCK_PATHS: Record<string, ReactNode> = {
  heading: <path d="M6 5v14M18 5v14M6 12h12" />,
  text: <path d="M4 7h16M4 12h16M4 17h10" />,
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m4 17 5-4.5 3.5 3 3-2.5 4.5 4" />
    </>
  ),
  button: (
    <>
      <rect x="3.5" y="8" width="17" height="8" rx="4" />
      <path d="M9 12h6" />
    </>
  ),
  divider: (
    <>
      <path d="M3.5 12h17" />
      <path d="M8 7.5h8M8 16.5h8" opacity="0.4" />
    </>
  ),
  spacer: <path d="M12 4v16M8.5 7.5 12 4l3.5 3.5M8.5 16.5 12 20l3.5-3.5" />,
  columns: (
    <>
      <rect x="3.5" y="5" width="7" height="14" rx="1.5" />
      <rect x="13.5" y="5" width="7" height="14" rx="1.5" />
    </>
  ),
  dynamic: (
    <>
      <circle cx="5.5" cy="12" r="2" />
      <path d="M7.5 12H10c2.5 0 2-5 5-5h4M10 12c2.5 0 2 5 5 5h4M17 5l2 2-2 2M17 15l2 2-2 2" />
    </>
  ),
  event: (
    <>
      <rect x="4" y="5.5" width="16" height="14" rx="2" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  product: (
    <>
      <path d="M5.5 8.5h13l-1 11h-11z" />
      <path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" />
    </>
  ),
  webinar: (
    <>
      <rect x="3.5" y="5" width="17" height="11.5" rx="2" />
      <path d="m10.5 8.75 3.75 2-3.75 2zM8.5 20h7" />
    </>
  ),
  upcoming: (
    <>
      <rect x="3.5" y="5" width="4" height="4" rx="1" />
      <rect x="3.5" y="10" width="4" height="4" rx="1" />
      <rect x="3.5" y="15" width="4" height="4" rx="1" />
      <path d="M10.5 7h10M10.5 12h10M10.5 17h10" />
    </>
  ),
  promotion: (
    <>
      <path d="M4 9.5a2.5 2.5 0 0 0 0 5V18h16v-3.5a2.5 2.5 0 0 0 0-5V6H4z" />
      <path d="m10 14.5 4-5" />
      <circle cx="9.75" cy="9.75" r="0.6" fill="currentColor" />
      <circle cx="14.25" cy="14.25" r="0.6" fill="currentColor" />
    </>
  ),
  section: (
    <>
      <rect x="3.5" y="4.5" width="17" height="6" rx="1.5" />
      <rect x="3.5" y="13.5" width="17" height="6" rx="1.5" />
    </>
  ),
};

/** The 24 px line icon of a block type, for the tiles of the panel and the header of a block's settings. */
export function BlockIcon({ type, className }: { type: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>
      {BLOCK_PATHS[type] ?? <rect x="4.5" y="4.5" width="15" height="15" rx="2" />}
    </svg>
  );
}
