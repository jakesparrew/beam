/**
 * The addresses of the WordPress site that ran on beam.be until this platform took over the domain
 * (audit and sources: `docs/research/beam-be-seo/`). `proxy.ts` answers each with one permanent
 * redirect to the page in the language of the OLD page, whatever the visitor's browser language.
 *
 * In code, not in the `redirects` table: the list then reaches every environment with the deploy,
 * and search engines follow one step instead of three. Staff redirects stay in the table. Keep the
 * list for as long as the domain is used.
 */
import { normalisePath } from "./paths";

/** Old path (no closing slash), the page that replaces it, and its WordPress id (`/?p=<id>`). */
const PAGES: readonly (readonly [from: string, to: string, wpId: number])[] = [
  // Same page, now under /nl.
  ["/beam", "/nl/beam", 769],
  ["/bedrijven", "/nl/bedrijven", 434],
  ["/blog", "/nl/blog", 607],
  ["/contact", "/nl/contact", 481],
  ["/corporate-reset-day", "/nl/corporate-reset-day", 4671],
  ["/corporate-venue", "/nl/corporate-venue", 4672],
  ["/discovery-experience", "/nl/discovery-experience", 4670],
  ["/ervaringen", "/nl/ervaringen", 658],
  ["/faq", "/nl/faq", 470],
  ["/membership", "/nl/membership", 209],
  ["/omgeving", "/nl/omgeving", 141],
  ["/oprichters", "/nl/oprichters", 113],
  ["/sessies", "/nl/sessies", 173],
  ["/technologie", "/nl/technologie", 168],

  // Same English address: listed for the short link only.
  ["/en/beam", "/en/beam", 2008],
  ["/en/blog", "/en/blog", 2099],
  ["/en/contact", "/en/contact", 2097],
  ["/en/corporate-reset-day", "/en/corporate-reset-day", 5198],
  ["/en/corporate-venue", "/en/corporate-venue", 5196],
  ["/en/corporates", "/en/corporates", 2089],
  ["/en/discovery-experience", "/en/discovery-experience", 5200],
  ["/en/environment", "/en/environment", 2025],
  ["/en/events", "/en/events", 2070],
  ["/en/experiences", "/en/experiences", 2068],
  ["/en/faq", "/en/faq", 2119],
  ["/en/founders", "/en/founders", 2103],
  ["/en/membership", "/en/membership", 2062],
  ["/en/sessions", "/en/sessions", 2056],
  ["/en/technology", "/en/technology", 2052],

  // Another address.
  ["/events", "/nl/evenementen", 339],
  ["/corporate", "/nl/bedrijven", 4673],
  ["/en/corporate", "/en/corporates", 5194],
  ["/horeca", "/nl/je-bezoek", 2359],
  ["/en/hospitality", "/en/your-visit", 2388],
  ["/beam-reviews", "/nl/ervaringen", 4485],
  ["/meer-informatie", "/nl/contact", 4109],
  ["/informatie-ontvangen", "/nl/contact", 4505],
  ["/privacybeleid", "/nl/privacy", 504],
  ["/en/privacy-policy", "/en/privacy", 2114],
  ["/algemene-voorwaarden", "/nl/voorwaarden", 499],
  ["/en/terms-and-conditions", "/en/terms", 2107],
  ["/disclaimer", "/nl/voorwaarden", 512],
  ["/en/disclaimer", "/en/terms", 1995],

  // Past concerts, lectures and webinars, and their thank-you pages.
  ["/beam-internationale-concertreeks-alexander-mercks", "/nl/evenementen", 3291],
  ["/beam-internationale-concertreeks-amber-haddad-band", "/nl/evenementen", 4643],
  ["/beam-internationale-concertreeks-praful", "/nl/evenementen", 2927],
  ["/en/beam-international-concert-series-alexander-mercks", "/en/events", 3499],
  ["/en/beam-international-concert-series-praful", "/en/events", 3489],
  ["/lezing-10-december-wat-als-2027-begint-met-een-volle-batterij", "/nl/evenementen", 5005],
  ["/lezing-met-live-the-connection", "/nl/evenementen", 2305],
  ["/en/lezing-met-live-the-connection", "/en/events", 2352],
  ["/bevestiging-van-de-lezing-beam-x-live-the-connection", "/nl/evenementen", 2528],
  ["/bevestiging-van-de-online-lezing-beam-x-live-the-connection", "/nl/evenementen", 2535],
  ["/webinar-je-bent-niet-moe", "/nl/webinars", 4272],
  ["/webinar-je-systeem-is-uit-balans", "/nl/webinars", 2567],

  // Campaign pages with an introductory price: to the prices, unless BEAM rebuilds them.
  ["/eerste-beam-ervaring", "/nl/prijzen", 2677],
  ["/ervaar-beam", "/nl/prijzen", 4350],

  // Pages still to be built at these addresses (404 until then).
  ["/eeqube", "/nl/eeqube", 5100],
  ["/partners", "/nl/partners", 129],
  ["/en/partners", "/en/partners", 2105],
];

/** Old addresses without a WordPress page id. */
const OTHER: Readonly<Record<string, string>> = {
  "/en/home": "/en",
  "/feed": "/nl/feed.xml",
  "/en/feed": "/en/feed.xml",
  "/sitemap_index.xml": "/sitemap.xml",
  "/page-sitemap.xml": "/sitemap.xml",
  "/category/niet-gecategoriseerd": "/nl/blog",
  "/wp-content/uploads/2026/04/lecture-with-marina-ntg-ghent-foyer.pdf": "/nl/evenementen",
  "/wp-content/uploads/2026/07/beam_ii_anniversary.pdf": "/nl/evenementen",
  // Gone before the move, but still known to the web archive or to the old structured data.
  "/exclusieve-kortingen-op-webinars": "/nl/webinars",
  "/lezing-9-december-wat-als-2027-begint-met-een-volle-batterij": "/nl/evenementen",
  "/organisaties": "/nl/bedrijven",
  "/webinar-je-systeem-is-uit-balans-2": "/nl/webinars",
};

/** Groups of small pages: every address below the prefix leads to one page. */
const PREFIXES: readonly (readonly [prefix: string, to: string])[] = [
  ["/event/", "/nl/evenementen"],
  ["/text-review/", "/nl/ervaringen"],
  ["/video-review/", "/nl/ervaringen"],
  ["/en/event/", "/en/events"],
  ["/en/text-review/", "/en/experiences"],
  ["/en/video-review/", "/en/experiences"],
];

const BY_PATH = new Map<string, string>([...PAGES.map(([from, to]) => [from, to] as const), ...Object.entries(OTHER)]);
const BY_ID = new Map<string, string>(PAGES.map(([, to, id]) => [String(id), to]));

/**
 * The new path of an old beam.be address, or null when the address is not an old one (or did not
 * change). `search` is read only for the short links `/?p=<id>` and `/?page_id=<id>`.
 */
export function oldSiteTarget(pathname: string, search = ""): string | null {
  const path = normalisePath(pathname);
  if (path === "/" || path === "/en") {
    const params = new URLSearchParams(search);
    return BY_ID.get(params.get("p") ?? params.get("page_id") ?? "") ?? null;
  }
  const to = BY_PATH.get(path) ?? PREFIXES.find(([prefix]) => path.startsWith(prefix))?.[1] ?? null;
  return to === path ? null : to;
}
