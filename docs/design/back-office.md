# Back-office design

The look of every staff page under `/admin`, after the four reference dashboards the owner
shared in November 2026 as design inspiration. Later slices follow this page; when something is missing, add it
here and to `@beam/ui` rather than styling one page by hand. The public site and the customer
portal have their own looks and are not covered.

## Where things live

| What | Where |
| --- | --- |
| Tokens (CSS variables) | `apps/web/app/globals.css`, section "Back-office", scoped to `[data-slot="admin-shell"], .admin-theme` |
| Textures (`texture-hatch`, `texture-dots`) | `packages/ui/src/tokens.css` (`@utility`) |
| Primitives | `packages/ui/src/back-office.tsx` (exported from `@beam/ui`) |
| Shell (frame, sidebar, top bar) | `packages/ui/src/admin-shell.tsx`, wired in `apps/web/app/(admin)/admin/layout.tsx` |
| Page kit (headers, toolbars, tables) | `apps/web/modules/platform/ui/admin-kit.tsx`, `admin-list-kit.tsx` (app pages only; module components use `@beam/ui`, PL-82) |
| Reference screen | `/admin/dashboard` (`apps/web/app/(admin)/admin/dashboard/overview.tsx`) |

## Tokens

**Frame and surfaces**

| Token | Value | Use |
| --- | --- | --- |
| `--bo-canvas` | `#f3f3f1` | App canvas and sidebar background |
| `--background`, `--card` | `#ffffff` | The white container and every card |
| `--bo-frame-border`, `--border` | `#e4e3df`, `#e9e8e4` | 1px hairlines (container, cards, rows) |
| `--muted` | `#f6f6f4` | Table header row, segmented track, disabled fields |
| `--bo-row-hover` | `#fafaf9` | Row hover |
| `--bo-track` | `#e9e8e4` | Empty ticks of a mini progress |
| `--bo-shadow` | `0 1px 2px rgb(16 16 20 / 0.04)` | The only shadow on cards and buttons |
| `--input` | `#dddbd6` | Field borders |

**Text**: `--foreground` `#18181b`; `--muted-foreground` `#64625d` (6.1:1 on white, 5.5:1 on the canvas).

**Brand**: navy `--primary` / `--bo-navy` `#212842` (primary buttons, active language, user avatar, "full");
gold `--bo-gold` / `--ring` `#c9973a` (focus rings, selection, the main chart series, the selected day),
gold text `--status-gold` `#8a5a14` on `--status-gold-soft` `#f7eedc`.

**Status** (text / soft background / solid for dots, bars and tiles; every text on its soft background is 4.5:1 or more)

| Tone | Text | Soft | Solid | Means |
| --- | --- | --- | --- | --- |
| `ok` | `#17734b` | `#e7f5ed` | `#1f9d61` | Paid, confirmed, places free |
| `warn` | `#8f5600` | `#fff2d9` | `#e08a12` | Attention, almost full, ending soon |
| `bad` | `#b4380a` | `#fdeae2` | `#dc4a1a` | Overdue, failed, no-show |
| `info` | `#1e5fbf` | `#e8f0fc` | `#2f6fe0` | Running, new, neutral information |
| `member` | `#6b3fd4` | `#f1ecfd` | `#7c4ddf` | Memberships |
| `gold` | `#8a5a14` | `#f7eedc` | `#c9973a` | Brand highlight, booked places |
| `full` | white | `#212842` | `#212842` | Full |
| `muted` | `#64625d` | `#f6f6f4` | `#b3b1ab` | Over, nothing to do |

**Chart series**: `--chart-1` gold `#c9973a`, `--chart-2` navy `#212842`, `--chart-3` blue `#2f6fe0`,
`--chart-4` orange `#ea7a24`, `--chart-5` purple `#7c4ddf`, `--chart-6` grey `#c9c7c1` ("other").
Use them in that order; a series keeps its colour on every chart.

**Shape**: container 16px corners, inset 8px from the window (`lg` and up); cards 12px
(`rounded-xl`); buttons, fields and segmented tracks 8px (`rounded-lg`); pills fully round.

**Type** (Inter, tabular figures in `main`):

| Role | Size / weight |
| --- | --- |
| Page title (`h1`) | 20px / 600, -0.018em |
| Card title | 15px / 600, -0.01em |
| Body, table cells, nav | 13-14px / 400-500 |
| Secondary line, hints | 12px muted |
| Group labels, table headers | 11px / 600, uppercase, 0.06-0.08em tracking |
| Stat number | 32px / 500, -0.03em |

**Spacing**: 16-20px padding inside cards, 12px between stat cards, 20-24px between blocks.

## Components (`@beam/ui`)

| Component | Use it for |
| --- | --- |
| `StatCard` | One key figure: label (+ `info` tooltip), solid `IconBadge` top right, the number, a `delta` against the previous comparable period (green up, red down; `goodWhen: "down"` for no-shows) or a `hint`. For a report page; an overview or a list uses the slim `KpiStrip`. |
| `ChartCard` | Any titled block: title, muted subtitle, compact `actions` on the right (a `SegmentedTabs`, a "View all" link), optional `footer`. `flush` for lists and tables. |
| `StatusPill` | Every status word: soft background, coloured dot, the word. Never colour alone. |
| `IconBadge` | Small rounded icon tile: soft in lists ("Upcoming", follow-up lists), solid in stat cards. Decorative. |
| `SegmentedTabs` | One choice among 2-5 views as links: `pill` for filters and periods, `underline` for sub-views under a page header, `chip` for quick filters in narrow places (they wrap). Pass `linkAs={Link}`. |
| `HatchedBar` | Capacity: the taken part solid over the free part hatched. Vertical as a chart column, horizontal as a thin bar in a row. |
| `StackedBar` | Parts of a whole (revenue by kind) as thin rounded bars with a dot legend. |
| `MiniProgress` | A compact 5-tick progress next to a figure in a table row. |
| `EmptyState` | An empty list: a sentence, an optional icon and the next action. |
| `texture-hatch`, `texture-dots` | The "remaining" fill and the faint dot grid in a stat card's corner. |

Page kit (`admin-kit`, app pages): `PageHeader`, `PrimaryAction` (navy, one per page),
`SecondaryAction` (outlined), `MoreMenu` (⋯), `Segmented`, `PeriodSwitch`, `Surface`,
`OccupancyBar`, `StatusPill`, and the `th` / `td` cell classes; `admin-list-kit`: `ListToolbar`,
`KpiStrip` (one slim row: label, figure, note; never repeat numbers the filter chips already show), `Notice`, `Initials`, `rowClass`. Module client components use the `@beam/ui`
primitives (their own `ui/kit.tsx` delegates to them).

## The frame

- Sidebar on the canvas: logo; entries under small uppercase group labels (Daily, Clients &
  sales, Growth); 18px line icons; the active page a grey pill; sub-pages fold out along a thin
  guide line with counts muted on the right; Help and Settings at the bottom; the user card
  (name, role) opens the account menu.
- Top bar inside the white container: breadcrumb (section / page), the one search field in the
  middle (Ctrl+K or ⌘K), the "+" with quick actions, the tester badge and the language switch.
- One search field per screen: the top bar suggests clients, companies and pages from the first
  letter and, on a list, also filters that list (`ListSearch` registers it). A list has no own field.
- One pop-up for details (`BookingCardHost`): a plain click on a link to a booking, a day, a weekly
  time or an email opens its card over the page; the same card is the link's own page. A new booking
  and "Send an email" have their own pop-ups. A new kind of card is one line in `CARDS` and a server
  action that returns the card.
- Every click on a link shows the gold bar at the top at once (`NavProgress`).
- Below `lg` the sidebar moves into the menu sheet and the container goes edge to edge.

## Do

- Make what you see the way in (owner, December 2026): a figure or a card opens its section, a row opens that one booking, payment or session, a client's name opens the client.
- Put one primary (navy) action per screen; everything else outlined or a link.
- Show status as `StatusPill` with a word; show capacity as `HatchedBar`.
- Give every chart a text alternative: an `aria-label` per bar link, an sr-only summary or table.
- Compare a figure with the previous comparable period (same weekday last week) when the data allows.
- Keep tables on the kit: grey header row with uppercase labels, 12px row padding, figures right-aligned.

## Don't

- No large figure cards, no empty sections, no button that repeats the menu.
- No visible scroll bars in tabs or pop-ups, no columns of unequal height, no rows of unequal height.
- No new colours: pick a tone or a chart series. No hex values in pages when a token exists.
- No heavy borders, no strong shadows, no gradients.
- No chart library: charts are HTML and CSS.
- No icon-only button without an accessible name; no text below 4.5:1.
- Do not restyle the email editor (`apps/web/modules/email/ui/`) from here; it has its own full-screen layout.
