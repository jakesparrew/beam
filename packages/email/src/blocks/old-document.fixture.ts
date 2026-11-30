/**
 * Test fixture: a document as it could be before emails got a theme, block options and the
 * upcoming and promotion blocks (every block type and option of that time), with the cards and
 * the footer it compiles with. `unchanged.test.ts` holds what it compiled to then.
 */
import type { BlockDocument } from "@beam/core/email";
import { buildFooter, DEFAULT_FOOTER_SETTINGS } from "../layout/footer";
import type { ResolvedCards } from "./to-mjml";

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const SESSION = "22222222-2222-4222-8222-222222222222";
const WEBINAR = "33333333-3333-4333-8333-333333333333";
const FILE = "44444444-4444-4444-8444-444444444444";

export const OLD_DOC: BlockDocument = {
  schemaVersion: 1,
  locales: {
    en: [
      { id: "old0000001", type: "heading", level: 1, text: "Your BEAM update, {{first_name|friend}}" },
      { id: "old0000002", type: "text", markdown: "A calm month ahead. Read [the programme](https://beam.be/en/events) & more.\n\n- **Day** sessions\n- *Night* sessions\n\n1. Book\n2. Arrive" },
      { id: "old0000003", type: "image", fileId: FILE, alt: "The BEAM space", href: "https://beam.be/en", width: 480 },
      { id: "old0000004", type: "image", fileId: FILE, alt: "" },
      { id: "old0000005", type: "button", label: "Book a session", href: "https://beam.be/en/book", style: "primary" },
      { id: "old0000006", type: "button", label: "Open the portal", href: "{{portal_url}}", style: "secondary" },
      { id: "old0000007", type: "divider" },
      { id: "old0000008", type: "spacer", height: 24 },
      { id: "old0000009", type: "heading", level: 2, text: "This month" },
      {
        id: "old0000010",
        type: "columns",
        stackOnMobile: true,
        columns: [
          { width: 60, blocks: [{ id: "old0000011", type: "text", markdown: "Left column." }] },
          { width: 40, blocks: [{ id: "old0000012", type: "button", label: "See the agenda", href: "https://beam.be/en/agenda", style: "primary" }] },
        ],
      },
      { id: "old0000013", type: "columns", stackOnMobile: false, columns: [{ width: 50, blocks: [{ id: "old0000014", type: "divider" }] }, { width: 50, blocks: [] }] },
      { id: "old0000015", type: "product", productId: PRODUCT, showPrice: true, ctaLabel: "View the offer" },
      { id: "old0000016", type: "event", sessionId: SESSION, ctaLabel: "Sign up", showLeadWindow: true },
      { id: "old0000017", type: "webinar", webinarId: WEBINAR, ctaLabel: "Join the webinar" },
      {
        id: "old0000018",
        type: "dynamic",
        variants: [{ when: { status: "member" }, blocks: [{ id: "old0000019", type: "heading", level: 3, text: "For members" }] }],
        fallback: [{ id: "old0000020", type: "text", markdown: "Discover BEAM." }],
      },
    ],
  },
};

export const OLD_CARDS: ResolvedCards = {
  products: { [PRODUCT]: { id: PRODUCT, name: "Five day sessions", sku: "PACK-5", priceCents: 22000, active: true, imageUrl: null } },
  events: { [SESSION]: { id: SESSION, title: "Sound concert", startsAt: "2027-05-01T18:00:00.000Z", url: "https://beam.be/en/events/sound-concert", active: true, opensForCustomersAt: "2027-04-20T08:00:00.000Z" } },
  webinars: { [WEBINAR]: { id: WEBINAR, title: "Sleep better", startsAt: "2027-06-03T17:30:00.000Z", landingUrl: "https://beam.be/en/webinars/sleep-better" } },
};

export const OLD_FOOTER = buildFooter({
  company: { legal_name: "Vibrant Lifestyle Collective BV", trade_name: "BEAM Vitality Center", vat_number: "BE0123456789", address: { street: "Voorbeeldstraat 1", postal_code: "9000", city: "Gent", country: "BE" }, support_email: "support@demo.beam.be" },
  footerSettings: DEFAULT_FOOTER_SETTINGS,
  legalLinks: { privacy: "https://beam.be/privacy", terms: null },
  purpose: "newsletter",
  locale: "en",
});
