/**
 * The starting points of a new newsletter, offered when a template or campaign is created and in
 * the builder's empty email: Blank, a monthly newsletter, an event announcement and an offer.
 * Each is a block document in the three languages, in BEAM's own calm voice and on BEAM's look
 * (no theme). The image, product, event and promotion a starter cannot know start on
 * `PLACEHOLDER_ID`, which the builder shows as "choose one". A block has the same id in every
 * language, so a section saved from a starter keeps its other languages. Pure.
 */
import { LOCALES, URL_SEGMENT, type Locale } from "../i18n/locales";
import type { LocalizedText } from "../i18n";
import { newBlockId, type Block, type BlockDocument } from "./blocks";

export const STARTER_KEYS = ["blank", "monthly", "event", "offer"] as const;
export type StarterKey = (typeof STARTER_KEYS)[number];

/** The id of an image, product, event, webinar or promotion that is not chosen yet. */
export const PLACEHOLDER_ID = "00000000-0000-4000-8000-000000000000";

type Copy = Readonly<Record<Locale, string>>;

/**
 * An event announcement about one event (owner review, December 2026: "after creating an event,
 * invite people about it"): the event's card, its picture (none = no picture block) and its title
 * as the subject. Without it the event and picture start on `PLACEHOLDER_ID`.
 */
export type StarterFill = { sessionId: string; imageFileId: string | null; subject: LocalizedText };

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
const STARTERS: Record<Exclude<StarterKey, "blank">, (l: Locale, id: (n: number) => string, fill?: StarterFill) => Block[]> = {
  monthly: (l, id) => [
    { id: id(0), type: "heading", level: 1, text: COPY.monthly.heading[l] },
    { id: id(1), type: "text", markdown: COPY.monthly.intro[l] },
    { id: id(2), type: "upcoming", kind: "events", count: 3, ctaLabel: COPY.monthly.list[l] },
    { id: id(3), type: "product", productId: PLACEHOLDER_ID, showPrice: true, ctaLabel: COPY.monthly.product[l] },
    { id: id(4), type: "button", label: COPY.monthly.button[l], href: home(l), style: "primary" },
  ],
  event: (l, id, fill) => [
    ...(fill && !fill.imageFileId ? [] : [{ id: id(0), type: "image" as const, fileId: fill?.imageFileId ?? PLACEHOLDER_ID, alt: "", width: 600 }]),
    { id: id(1), type: "heading", level: 1, text: COPY.event.heading[l] },
    { id: id(2), type: "event", sessionId: fill?.sessionId ?? PLACEHOLDER_ID, ctaLabel: COPY.event.cta[l] },
    { id: id(3), type: "text", markdown: COPY.event.text[l] },
  ],
  offer: (l, id) => [
    { id: id(0), type: "heading", level: 1, text: COPY.offer.heading[l] },
    { id: id(1), type: "text", markdown: COPY.offer.text[l] },
    { id: id(2), type: "promotion", promotionId: PLACEHOLDER_ID, text: COPY.offer.code[l] },
    { id: id(3), type: "button", label: COPY.offer.button[l], href: home(l), style: "primary" },
  ],
};

/**
 * The inbox line of a starter (subject and preview text per language): without it every language
 * of a new newsletter read "incomplete" before anyone typed a word. Blank has none.
 */
const INBOX: Record<Exclude<StarterKey, "blank">, { subject: Copy; preheader: Copy }> = {
  monthly: {
    subject: { "nl-BE": "Deze maand bij BEAM", "fr-BE": "Ce mois-ci chez BEAM", en: "This month at BEAM" },
    preheader: { "nl-BE": "Wat er de komende weken op het programma staat", "fr-BE": "Le programme des semaines à venir", en: "What is coming up in the weeks ahead" },
  },
  event: {
    subject: { "nl-BE": "Een uitnodiging van BEAM", "fr-BE": "Une invitation de BEAM", en: "An invitation from BEAM" },
    preheader: { "nl-BE": "De plaatsen zijn beperkt", "fr-BE": "Les places sont limitées", en: "Places are limited" },
  },
  offer: {
    subject: { "nl-BE": "Iets kleins voor jou", "fr-BE": "Une petite attention pour vous", en: "A little something for you" },
    preheader: { "nl-BE": "Een klein bedankje van ons", "fr-BE": "Un petit merci de notre part", en: "A small thank-you from us" },
  },
};

/** The subject and preview text a starter begins with, per language; empty for Blank. */
export function starterInbox(key: StarterKey, fill?: StarterFill): { subject: LocalizedText; preheader: LocalizedText } {
  if (key === "blank") return { subject: {}, preheader: {} };
  const subject = Object.fromEntries(LOCALES.map((l) => [l, (key === "event" && fill?.subject[l]) || INBOX[key].subject[l]]));
  return { subject, preheader: { ...INBOX[key].preheader } };
}

/** A new document from a starter, with fresh block ids; Blank is the empty document. */
export function starterDocument(key: StarterKey, fill?: StarterFill): BlockDocument {
  if (key === "blank") return { schemaVersion: 1, locales: {} };
  const ids = new Map<number, string>();
  const id = (n: number) => ids.get(n) ?? ids.set(n, newBlockId()).get(n)!;
  return { schemaVersion: 1, locales: Object.fromEntries(LOCALES.map((l) => [l, STARTERS[key](l, id, key === "event" ? fill : undefined)])) };
}

/** The block types of a starter, in order: its schematic thumbnail. */
export function starterOutline(key: StarterKey): Block["type"][] {
  return key === "blank" ? [] : STARTERS[key]("nl-BE", () => "outline000").map((b) => b.type);
}
