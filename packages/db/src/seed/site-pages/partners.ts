/**
 * The partners page (beam.be/partners and /en/partners, nl and en verbatim, fr translated): one
 * card per partner, linked to the partner's own site. `legal.coverage.test.ts` fails when a
 * line of the old pages goes missing.
 */
import type { Block, Link } from "@beam/core/site";
import { cards, cta, rt, type BuildCtx, type L3, type PageModule } from "../site-kit";

const site = (href: string): Link => ({ kind: "url", href });

const PARTNERS: { h: L3; t: L3; href: L3 }[] = [
  {
    h: ["Energy Enhancement System", "Energy Enhancement System", "Energy Enhancement System"],
    t: [
      "De basistechnologie die de kern vormt van de BEAM-ruimte. Het EESystem, ontwikkeld door Dr. Sandra Rose Michael en geïnstalleerd in centra in meer dan 57 landen, vormt de wetenschappelijke en energetische basis waarop BEAM is gebouwd.",
      "La technologie de base au cœur de l'espace BEAM. L'EESystem, développé par le Dr Sandra Rose Michael et installé dans des centres de plus de 57 pays, constitue la base scientifique et énergétique sur laquelle BEAM est construit.",
      "The foundational technology at the heart of the BEAM environment. Developed by Dr. Sandra Rose Michael and installed in centres across more than 57 countries, the EESystem is the scientific and energetic core around which BEAM is designed.",
    ],
    href: ["https://www.eesystem.com/", "https://www.eesystem.com/", "https://www.eesystem.com/"],
  },
  {
    h: ["Live the Connection", "Live the Connection", "Live the Connection"],
    t: [
      "Live The Connection, opgericht door Dr. Marina Riemslagh, bevindt zich op het snijvlak van leiderschap, menselijk potentieel en organisatorische coherentie. Deze samenwerking weerspiegelt onze gedeelde overtuiging dat duurzame prestaties beginnen bij de omstandigheden waarbinnen mensen functioneren.",
      "Live the Connection, fondé par le Dr Marina Riemslagh, se situe au croisement du leadership, du potentiel humain et de la cohérence organisationnelle. Cette collaboration reflète notre conviction commune que la performance durable commence par les conditions dans lesquelles les gens fonctionnent.",
      "Founded by Dr. Marina Riemslagh, Live the Connection works at the intersection of leadership, human potential and organisational coherence. Our collaboration reflects a shared understanding that sustainable performance begins with the conditions in which people operate.",
    ],
    href: ["https://livetheconnection.com/nl/", "https://livetheconnection.com/nl/", "https://livetheconnection.com/nl/"],
  },
  {
    h: ["BRANDEPIC", "BRANDEPIC", "BRANDEPIC"],
    t: [
      "De studio voor merkarchitectuur achter de strategische positionering en identiteit van BEAM. BRANDEPIC is gespecialiseerd in het vormgeven van merken binnen de nieuwe wellness-economie en helpt ondernemers en organisaties om helder, authentiek en met een langetermijnvisie te communiceren.",
      "Le studio d'architecture de marque derrière le positionnement stratégique et l'identité de BEAM. BRANDEPIC est spécialisé dans la création de marques pour la nouvelle économie du bien-être et aide les entrepreneurs et les organisations à communiquer avec clarté, crédibilité et une vision à long terme.",
      "The brand architecture studio behind BEAM’s strategic positioning and identity. BRANDEPIC specialises in shaping the brands of the new wellness economy — helping founders and organisations communicate with clarity, credibility and long-term vision.",
    ],
    href: ["https://brandepic.com/", "https://brandepic.com/", "https://brandepic.com/"],
  },
  {
    h: ["Auberge du Pecheur", "Auberge du Pecheur", "Auberge du Pecheur"],
    t: [
      "Dit toonaangevende horeca-adres in Sint-Martens-Latem biedt BEAM-gasten accommodatie en gastronomie van hoog niveau. Voor wie een BEAM-sessie combineert met een overnachting en/of ontbijt, bevelen wij deze uitzonderlijke locatie van harte aan.",
      "Cette adresse de référence à Sint-Martens-Latem offre aux hôtes de BEAM un hébergement et une gastronomie de haut niveau. Si vous combinez une séance BEAM avec une nuitée ou un petit-déjeuner, nous vous recommandons chaleureusement ce lieu d'exception.",
      "A landmark hospitality address in Sint-Martens-Latem, Auberge du Pecheur provides BEAM guests with accommodation and dining of the highest quality. For those combining a BEAM session with an overnight stay, we are pleased to recommend this exceptional address.",
    ],
    href: ["https://www.auberge-du-pecheur.be/", "https://www.auberge-du-pecheur.be/", "https://www.auberge-du-pecheur.be/en"],
  },
  {
    h: ["Joie de Vivre Expo", "Joie de Vivre Expo", "Joie de Vivre Expo"],
    t: [
      "Joie de Vivre is meer dan alleen een beurs: het brengt mensen, ideeën en ervaringen samen die persoonlijke groei, verbinding en welzijn stimuleren. Als officiële vitaliteitspartner van de beurs ondersteunt BEAM deze gezamenlijke visie en zal het bedrijf ook als spreker het podium betreden om inzichten te delen over menselijke energie, herstel en de kracht van de juiste omgeving.",
      "Plus qu'un salon, Joie de Vivre réunit des personnes, des idées et des expériences qui stimulent le développement personnel, le lien et le bien-être. En tant que partenaire vitalité officiel du salon, BEAM soutient cette vision commune et montera aussi sur scène pour partager ses idées sur l'énergie humaine, la récupération et la force du bon environnement.",
      "More than an exhibition, Joie de Vivre brings together people, ideas and experiences that inspire personal growth, connection and wellbeing. As the Official Vitality Partner of the exhibition, BEAM supports this shared vision and will also take the stage as a speaker, sharing insights on human energy, recovery and the power of the right environment.",
    ],
    href: ["https://jdvexpo.eu/", "https://jdvexpo.eu/", "https://jdvexpo.eu/"],
  },
];

const BUILD = (i: number, c: BuildCtx): Block[] => [
  rt(i, c, "intro", [{ p: [["De partners waarmee BEAM samenwerkt.", "Les partenaires avec lesquels BEAM collabore.", "The partners BEAM works with."]] }]),
  cards(i, c, "partners", null, PARTNERS.map((p) => ({ h: p.h, t: p.t, link: site(p.href[i]!) }))),
  cta(i, c, "cta", ["Samenwerken met BEAM?", "Collaborer avec BEAM ?", "Work with BEAM?"], ["Neem contact op, we bekijken het graag samen.", "Contactez-nous, nous en parlons volontiers ensemble.", "Get in touch, we are happy to explore it together."], ["Contact", "Contact", "Contact"], c.page("contact")),
];

export const PAGES: Record<string, PageModule> = {
  partners: {
    build: BUILD,
    meta: {
      slug: "partners",
      kind: "standard",
      title: ["Partners", "Partenaires", "Partners"],
      path: ["partners", "partenaires", "partners"],
      description: [
        "De partners van BEAM Vitality Center: Energy Enhancement System, Live the Connection, BRANDEPIC, Auberge du Pecheur en Joie de Vivre Expo.",
        "Les partenaires de BEAM Vitality Center : Energy Enhancement System, Live the Connection, BRANDEPIC, Auberge du Pecheur et Joie de Vivre Expo.",
        "The partners of BEAM Vitality Center: Energy Enhancement System, Live the Connection, BRANDEPIC, Auberge du Pecheur and Joie de Vivre Expo.",
      ],
    },
  },
};
