/**
 * Search title and description per seeded page and locale (nl-BE, fr-BE, en): what Google shows.
 * The page title stays short for the menu and the h1; these carry the words people search for.
 * Most nl and en titles are those of the old beam.be, so the pages keep their place in the results
 * (audit: `docs/research/beam-be-seo/report.md`, 1.7). Titles have at most 70 characters,
 * descriptions 50 to 170 (`checkPublishable`); `site-seo.test.ts` checks both and that no two
 * pages share a title.
 */
import type { L3 } from "./site-kit";

/** `description` is left out for pages whose module already brings a specific one. */
export const PAGE_SEO: Readonly<Record<string, { title: L3; description?: L3 }>> = {
  home: {
    title: ["BEAM Vitality Center Sint-Martens-Latem | EESystem België", "BEAM Vitality Center Sint-Martens-Latem | EESystem Belgique", "BEAM Vitality Center Sint-Martens-Latem | EESystem Belgium"],
    description: [
      "BEAM Vitality Center bij Gent: Europa's grootste 48-unit EESystem-installatie in Sint-Martens-Latem. Dagsessies, nachtsessies en pakketten.",
      "BEAM Vitality Center près de Gand : la plus grande installation EESystem de 48 unités d'Europe à Sint-Martens-Latem. Séances de jour, de nuit et forfaits.",
      "BEAM Vitality Center near Ghent: Europe's largest 48-unit EESystem installation in Sint-Martens-Latem. Day sessions, night sessions and packages.",
    ],
  },
  about: {
    title: ["Over BEAM Vitality Center | Rust, herstel en energie bij Gent", "À propos de BEAM Vitality Center | Repos et énergie près de Gand", "About BEAM Vitality Center | Rest, Recovery and Energy near Ghent"],
    description: [
      "Waarom BEAM bestaat: een rustige, doelbewust ontworpen omgeving in Sint-Martens-Latem die menselijke energie ondersteunt. Lees ons verhaal en onze visie.",
      "Pourquoi BEAM existe : un environnement calme, conçu à Sint-Martens-Latem pour soutenir l'énergie humaine. Découvrez notre histoire et notre vision.",
      "Why BEAM exists: a calm, purposefully designed environment in Sint-Martens-Latem that supports human energy. Read our story and our vision.",
    ],
  },
  founders: { title: ["Oprichters van BEAM Vitality Center | Jonathan, Sanne en Christophe", "Les fondateurs de BEAM Vitality Center | Jonathan, Sanne, Christophe", "Founders of BEAM Vitality Center | Jonathan, Sanne and Christophe"] },
  environment: {
    title: ["De BEAM-omgeving | 48-unit EESystem-ruimte in Sint-Martens-Latem", "L'environnement BEAM | Espace EESystem à Sint-Martens-Latem", "The BEAM Environment | 48-Unit EESystem Space near Ghent"],
    description: [
      "Stap binnen in de BEAM-ruimte in Sint-Martens-Latem: zetels, bedden, stilte en een EESystem van 48 units, samen ontworpen om tot rust te komen.",
      "Entrez dans l'espace BEAM à Sint-Martens-Latem : fauteuils, lits, silence et un EESystem de 48 unités, conçus ensemble pour se reposer.",
      "Step inside the BEAM space in Sint-Martens-Latem: armchairs, beds, silence and a 48-unit EESystem, designed together to help you unwind.",
    ],
  },
  technology: {
    title: ["EESystem Technologie in België | 48-unit installatie – BEAM", "Technologie EESystem en Belgique | Installation de 48 unités – BEAM", "Energy Enhancement System Belgium | 48-Unit EESystem at BEAM"],
    description: [
      "Ontdek hoe het Energy Enhancement System™ werkt bij BEAM Vitality Center in Sint-Martens-Latem, Europa's grootste 48-unit EESystem-installatie.",
      "Découvrez comment fonctionne l'Energy Enhancement System™ au BEAM Vitality Center à Sint-Martens-Latem, la plus grande installation EESystem d'Europe.",
      "Discover how Europe's largest 48-unit Energy Enhancement System works at BEAM Vitality Center in Sint-Martens-Latem, Belgium. Book your session today.",
    ],
  },
  "day-sessions": {
    title: ["EESystem Sessies bij BEAM | Dag- en Nachtsessies in Sint-Martens-Latem", "Séances EESystem chez BEAM | Jour et nuit à Sint-Martens-Latem", "EESystem Sessions at BEAM | Day and Night, Sint-Martens-Latem"],
    description: [
      "Boek een EESystem-sessie bij BEAM Vitality Center in Sint-Martens-Latem. Dagsessies van 2 uur of nachtsessies van 12 uur. Pakketten beschikbaar.",
      "Réservez une séance EESystem au BEAM Vitality Center à Sint-Martens-Latem. Séances de jour de 2 heures ou de nuit de 12 heures. Forfaits disponibles.",
      "Book an EESystem session at BEAM Vitality Center in Sint-Martens-Latem. Day sessions of 2 hours or night sessions of 12 hours. Packages available.",
    ],
  },
  nights: {
    title: ["EESystem Nachtsessies van 12 uur | BEAM Sint-Martens-Latem", "Séances de nuit EESystem de 12 heures | BEAM Sint-Martens-Latem", "12-Hour EESystem Night Sessions | BEAM Sint-Martens-Latem"],
    description: [
      "Breng de nacht door in de EESystem-ruimte van BEAM bij Gent: woensdag tot en met zondag, van 20 tot 8 uur, met maximaal 8 personen.",
      "Passez la nuit dans l'espace EESystem de BEAM près de Gand : du mercredi au dimanche, de 20 h à 8 h, avec 8 personnes au maximum.",
      "Spend the night in BEAM's EESystem space near Ghent: Wednesday to Sunday, from 20:00 to 08:00, with 8 people at most.",
    ],
  },
  memberships: {
    title: ["BEAM Sessie Pakketten & Lidmaatschap | EESystem België", "Forfaits de séances & abonnement BEAM | EESystem Belgique", "BEAM Session Packages & Membership | EESystem Belgium"],
    description: [
      "Word BEAM-member voor €396 per jaar: een gratis nachtsessie of vier dagsessies, tot 20% korting op sessies en pakketten en events voor members.",
      "Devenez membre BEAM pour 396 € par an : une séance de nuit ou quatre séances de jour offertes, jusqu'à 20 % de réduction et des rencontres membres.",
      "Become a BEAM member for €396 a year: one free night session or four day sessions, up to 20% off sessions and packages, and members-only events.",
    ],
  },
  pricing: {
    title: ["Prijzen & Pakketten EESystem Sessies | BEAM Vitality Center", "Tarifs & forfaits des séances EESystem | BEAM Vitality Center", "EESystem Session Prices & Packages | BEAM Vitality Center"],
    description: [
      "Alle prijzen van BEAM Vitality Center: dagsessie €120, nachtsessie €420 en voordelige pakketten die je met vijf personen deelt en 18 maanden gebruikt.",
      "Tous les tarifs de BEAM Vitality Center : séance de jour 120 €, séance de nuit 420 € et forfaits à partager à cinq, valables 18 mois.",
      "All prices at BEAM Vitality Center: day session €120, night session €420 and packages you can share with five people and use for 18 months.",
    ],
  },
  experiences: {
    title: ["EESystem Ervaringen België | Wat Zeggen Onze Gasten? – BEAM", "Avis EESystem en Belgique | Que disent nos hôtes ? – BEAM", "EESystem Reviews in Belgium | What Do Our Guests Say? – BEAM"],
    description: [
      "Lees en bekijk echte verhalen van BEAM-gasten na hun EESystem-sessies in Sint-Martens-Latem, met geverifieerde Google-reviews en video's.",
      "Lisez et regardez de vrais témoignages d'hôtes de BEAM après leurs séances EESystem à Sint-Martens-Latem, avec avis Google vérifiés et vidéos.",
      "Read and watch real stories from BEAM guests after their EESystem sessions in Sint-Martens-Latem, with verified Google reviews and videos.",
    ],
  },
  corporate: {
    title: ["BEAM voor Bedrijven | Energie en herstel voor teams bij Gent", "BEAM pour les entreprises | Énergie des équipes près de Gand", "BEAM for Organisations | Team Energy and Recovery near Ghent"],
    description: [
      "Een andere benadering van welzijn op het werk: teamdagen, ervaringen en een locatie voor bedrijven bij BEAM Vitality Center in Sint-Martens-Latem.",
      "Une autre approche du bien-être au travail : journées d'équipe, expériences et lieu pour entreprises au BEAM Vitality Center à Sint-Martens-Latem.",
      "A different approach to wellbeing at work: team days, experiences and a company venue at BEAM Vitality Center in Sint-Martens-Latem.",
    ],
  },
  "corporate-reset-day": { title: ["Corporate Reset Day | Teamdag rond stress en herstel – BEAM", "Corporate Reset Day | Journée d'équipe stress et récupération – BEAM", "Corporate Reset Day | Team Day on Stress and Recovery – BEAM"] },
  "corporate-venue": { title: ["Corporate Venue bij Gent | Bedrijfslocatie BEAM Vitality Center", "Corporate Venue près de Gand | Lieu d'entreprise BEAM", "Corporate Venue near Ghent | BEAM Vitality Center"] },
  "discovery-experience": { title: ["Discovery Experience voor teams | BEAM Vitality Center", "Discovery Experience pour les équipes | BEAM Vitality Center", "Discovery Experience for Teams | BEAM Vitality Center"] },
  faq: {
    title: ["Veelgestelde Vragen over EESystem & BEAM Vitality Center", "Questions fréquentes sur l'EESystem & BEAM Vitality Center", "EESystem FAQ | Frequently Asked Questions – BEAM Vitality Center"],
    description: [
      "Antwoorden op de meest gestelde vragen over het Energy Enhancement System, sessies, lidmaatschap en je eerste bezoek aan BEAM Vitality Center.",
      "Les réponses aux questions les plus fréquentes sur l'Energy Enhancement System, les séances, l'abonnement et votre première visite chez BEAM.",
      "Answers to the most common questions about the Energy Enhancement System, sessions, membership and your first visit to BEAM Vitality Center.",
    ],
  },
  events: {
    title: ["Evenementen & Workshops bij BEAM Vitality Center | Gent", "Événements & ateliers au BEAM Vitality Center | Gand", "Events & Workshops at BEAM Vitality Center | Ghent"],
    description: [
      "Bekijk de komende concerten, lezingen en workshops bij BEAM Vitality Center in Sint-Martens-Latem en reserveer je plaats online.",
      "Découvrez les prochains concerts, conférences et ateliers au BEAM Vitality Center à Sint-Martens-Latem et réservez votre place en ligne.",
      "See the upcoming concerts, talks and workshops at BEAM Vitality Center in Sint-Martens-Latem and book your place online.",
    ],
  },
  blog: {
    title: ["Blog over energie, rust en herstel | BEAM Vitality Center", "Blog sur l'énergie, le repos et la récupération | BEAM", "Blog on Energy, Rest and Recovery | BEAM Vitality Center"],
    description: [
      "Nieuws en inzichten van BEAM Vitality Center over menselijke energie, rust, herstel en het Energy Enhancement System in Sint-Martens-Latem.",
      "Actualités et réflexions de BEAM Vitality Center sur l'énergie humaine, le repos, la récupération et l'Energy Enhancement System.",
      "News and insights from BEAM Vitality Center on human energy, rest, recovery and the Energy Enhancement System in Sint-Martens-Latem.",
    ],
  },
  contact: {
    title: ["Contact & Adres BEAM Vitality Center | Sint-Martens-Latem, Gent", "Contact & adresse BEAM Vitality Center | Sint-Martens-Latem, Gand", "Contact & Address BEAM Vitality Center | Sint-Martens-Latem, Gent"],
    description: [
      "Neem contact op met BEAM Vitality Center, Xavier de Cocklaan 70 in Sint-Martens-Latem bij Gent. Openingsuren, route, telefoon en contactformulier.",
      "Contactez BEAM Vitality Center, Xavier de Cocklaan 70 à Sint-Martens-Latem, près de Gand. Horaires, itinéraire, téléphone et formulaire.",
      "Contact BEAM Vitality Center, Xavier de Cocklaan 70 in Sint-Martens-Latem near Ghent. Opening hours, directions, phone and contact form.",
    ],
  },
  "your-visit": { title: ["Je bezoek aan BEAM Vitality Center | Praktische info en huisregels", "Votre visite chez BEAM Vitality Center | Infos pratiques", "Your Visit to BEAM Vitality Center | Practical Info & House Rules"] },
  eeqube: { title: ["EEQube huren | Compact EESystem voor thuis en op kantoor – BEAM", "Louer l'EEQube | EESystem compact pour maison et bureau – BEAM", "Rent the EEQube | Compact EESystem for Home and Office – BEAM"] },
  partners: { title: ["Partners van BEAM Vitality Center | Sint-Martens-Latem", "Partenaires de BEAM Vitality Center | Sint-Martens-Latem", "Partners of BEAM Vitality Center | Sint-Martens-Latem"] },
  disclaimer: { title: ["Disclaimer | BEAM Vitality Center", "Avertissement | BEAM Vitality Center", "Disclaimer | BEAM Vitality Center"] },
  privacy: {
    title: ["Privacyverklaring | BEAM Vitality Center", "Déclaration de confidentialité | BEAM Vitality Center", "Privacy Notice | BEAM Vitality Center"],
    description: [
      "Hoe BEAM Vitality Center (Vibrant Lifestyle Collective BV) persoonsgegevens en cookies gebruikt, en welke rechten je hebt volgens de AVG.",
      "Comment BEAM Vitality Center (Vibrant Lifestyle Collective BV) utilise les données personnelles et les cookies, et quels sont vos droits selon le RGPD.",
      "How BEAM Vitality Center (Vibrant Lifestyle Collective BV) uses personal data and cookies, and which rights you have under the GDPR.",
    ],
  },
  terms: {
    title: ["Algemene voorwaarden | BEAM Vitality Center", "Conditions générales | BEAM Vitality Center", "Terms and Conditions | BEAM Vitality Center"],
    description: [
      "De algemene voorwaarden van BEAM Vitality Center: prijzen, betaling, annuleren en wijzigen, pakketten, huisregels en aansprakelijkheid.",
      "Les conditions générales de BEAM Vitality Center : prix, paiement, annulation et modification, forfaits, règlement intérieur et responsabilité.",
      "The terms and conditions of BEAM Vitality Center: prices, payment, cancellation and changes, packages, house rules and liability.",
    ],
  },
  cookies: {
    title: ["Cookieverklaring | BEAM Vitality Center", "Politique en matière de cookies | BEAM Vitality Center", "Cookie Notice | BEAM Vitality Center"],
    description: [
      "Welke cookies de website van BEAM Vitality Center gebruikt, waarvoor ze dienen en hoe je je keuze op elk moment kunt aanpassen.",
      "Quels cookies le site de BEAM Vitality Center utilise, à quoi ils servent et comment modifier votre choix à tout moment.",
      "Which cookies the BEAM Vitality Center website uses, what they are for and how you can change your choice at any time.",
    ],
  },
  accessibility: {
    title: ["Toegankelijkheidsverklaring | BEAM Vitality Center", "Déclaration d'accessibilité | BEAM Vitality Center", "Accessibility Statement | BEAM Vitality Center"],
    description: [
      "Hoe toegankelijk de website van BEAM Vitality Center is, welke norm we volgen (WCAG 2.1 AA) en hoe je een probleem meldt.",
      "L'accessibilité du site de BEAM Vitality Center, la norme suivie (WCAG 2.1 AA) et comment signaler un problème.",
      "How accessible the BEAM Vitality Center website is, which standard we follow (WCAG 2.1 AA) and how to report a problem.",
    ],
  },
  "guardian-consent": {
    title: ["Toestemming ouder of voogd | BEAM Vitality Center", "Consentement parental | BEAM Vitality Center", "Guardian Consent | BEAM Vitality Center"],
    description: [
      "De toestemming van een ouder of voogd voor minderjarigen die BEAM Vitality Center in Sint-Martens-Latem bezoeken.",
      "Le consentement d'un parent ou tuteur pour les mineurs qui visitent BEAM Vitality Center à Sint-Martens-Latem.",
      "The consent of a parent or guardian for minors who visit BEAM Vitality Center in Sint-Martens-Latem.",
    ],
  },
};
