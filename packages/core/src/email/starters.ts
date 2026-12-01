/**
 * The starting points of a new newsletter, offered when a template or campaign is created and in
 * the builder's empty email: Blank, a monthly newsletter, an event announcement and an offer.
 * Each is a block document in the three languages, in BEAM's own calm voice and on BEAM's look
 * (no theme). The image, product, event and promotion a starter cannot know start on
 * `PLACEHOLDER_ID`, which the builder shows as "choose one". A block has the same id in every
 * language, so a section saved from a starter keeps its other languages. Pure.
 */
import { LOCALES, URL_SEGMENT, type Locale } from "../i18n/locales";
import { newBlockId, type Block, type BlockDocument } from "./blocks";

export const STARTER_KEYS = ["blank", "monthly", "event", "offer"] as const;
export type StarterKey = (typeof STARTER_KEYS)[number];

/** The id of an image, product, event, webinar or promotion that is not chosen yet. */
export const PLACEHOLDER_ID = "00000000-0000-4000-8000-000000000000";

type Copy = Readonly<Record<Locale, string>>;

const COPY = {
  monthly: {
    heading: { "nl-BE": "Deze maand bij BEAM", "fr-BE": "Ce mois-ci chez BEAM", en: "This month at BEAM" },
    intro: {
      "nl-BE": "Neem even de tijd voor jezelf. Hieronder vind je wat er de komende weken in het centrum op het programma staat, en iets waarvan we denken dat het je goed zal doen.",
      "fr-BE": "Prenez un moment pour vous. Voici ce qui vous attend au centre dans les semaines à venir, et une attention qui, nous l'espérons, vous fera du bien.",
      en: "Take a moment for yourself. Below is what is coming up at the centre in the weeks ahead, and something we think will do you good.",
    },
    list: { "nl-BE": "Reserveer je plaats", "fr-BE": "Réservez votre place", en: "Reserve your place" },
    product: { "nl-BE": "Bekijk het aanbod", "fr-BE": "Découvrir l'offre", en: "Discover the offer" },
    button: { "nl-BE": "Bekijk alle activiteiten", "fr-BE": "Voir toutes les activités", en: "See all activities" },
  },
  event: {
    heading: { "nl-BE": "Je bent van harte welkom", "fr-BE": "Vous êtes les bienvenus", en: "You are warmly welcome" },
    cta: { "nl-BE": "Schrijf je in", "fr-BE": "Inscrivez-vous", en: "Sign up" },
    text: {
      "nl-BE": "De plaatsen zijn beperkt: zo blijft de groep klein en de sfeer rustig. We kijken ernaar uit je te ontvangen.",
      "fr-BE": "Les places sont limitées : le groupe reste ainsi petit et l'atmosphère sereine. Nous nous réjouissons de vous accueillir.",
      en: "Places are limited, so the group stays small and the atmosphere calm. We look forward to welcoming you.",
    },
  },
  offer: {
    heading: { "nl-BE": "Iets kleins voor jou", "fr-BE": "Une petite attention pour vous", en: "A little something for you" },
    text: {
      "nl-BE": "Gun jezelf een moment van rust, met een klein bedankje van ons erbij.",
      "fr-BE": "Offrez-vous un moment de calme, avec un petit merci de notre part.",
      en: "Treat yourself to a moment of calm, with a small thank-you from us.",
    },
    code: { "nl-BE": "Gebruik deze code wanneer je online boekt:", "fr-BE": "Utilisez ce code lors de votre réservation en ligne :", en: "Use this code when you book online:" },
    button: { "nl-BE": "Boek je moment", "fr-BE": "Réservez votre moment", en: "Book your moment" },
  },
} satisfies Record<string, Record<string, Copy>>;

const home = (l: Locale) => `https://beam.be/${URL_SEGMENT[l]}`;

/** The blocks of a starter in one language; `id(n)` is the n-th block's id, the same in every language. */
const STARTERS: Record<Exclude<StarterKey, "blank">, (l: Locale, id: (n: number) => string) => Block[]> = {
  monthly: (l, id) => [
    { id: id(0), type: "heading", level: 1, text: COPY.monthly.heading[l] },
    { id: id(1), type: "text", markdown: COPY.monthly.intro[l] },
    { id: id(2), type: "upcoming", kind: "events", count: 3, ctaLabel: COPY.monthly.list[l] },
    { id: id(3), type: "product", productId: PLACEHOLDER_ID, showPrice: true, ctaLabel: COPY.monthly.product[l] },
    { id: id(4), type: "button", label: COPY.monthly.button[l], href: home(l), style: "primary" },
  ],
  event: (l, id) => [
    { id: id(0), type: "image", fileId: PLACEHOLDER_ID, alt: "", width: 600 },
    { id: id(1), type: "heading", level: 1, text: COPY.event.heading[l] },
    { id: id(2), type: "event", sessionId: PLACEHOLDER_ID, ctaLabel: COPY.event.cta[l] },
    { id: id(3), type: "text", markdown: COPY.event.text[l] },
  ],
  offer: (l, id) => [
    { id: id(0), type: "heading", level: 1, text: COPY.offer.heading[l] },
    { id: id(1), type: "text", markdown: COPY.offer.text[l] },
    { id: id(2), type: "promotion", promotionId: PLACEHOLDER_ID, text: COPY.offer.code[l] },
    { id: id(3), type: "button", label: COPY.offer.button[l], href: home(l), style: "primary" },
  ],
};

/** A new document from a starter, with fresh block ids; Blank is the empty document. */
export function starterDocument(key: StarterKey): BlockDocument {
  if (key === "blank") return { schemaVersion: 1, locales: {} };
  const ids = new Map<number, string>();
  const id = (n: number) => ids.get(n) ?? ids.set(n, newBlockId()).get(n)!;
  return { schemaVersion: 1, locales: Object.fromEntries(LOCALES.map((l) => [l, STARTERS[key](l, id)])) };
}

/** The block types of a starter, in order: its schematic thumbnail. */
export function starterOutline(key: StarterKey): Block["type"][] {
  return key === "blank" ? [] : STARTERS[key]("nl-BE", () => "outline000").map((b) => b.type);
}
