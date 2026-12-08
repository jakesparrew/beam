/**
 * The EEQube page (beam.be/eeqube, published in November 2026): the compact EESystem people rent
 * for their home or office. nl verbatim, fr and en translated: the old site had it in Dutch only.
 * `legal.coverage.test.ts` fails when a line of the old page goes missing. The old rental and
 * business-proposal buttons lead to the contact page.
 */
import type { Block } from "@beam/core/site";
import { BOOK, cards, cta, faq, hero, imageText, portal, rt, statement, type BuildCtx, type L3, type MediaSeed, type PageModule } from "../site-kit";

const ASK: L3 = ["Informeer naar de EEQube", "Demander des informations sur l'EEQube", "Ask about the EEQube"];

const media: Record<string, MediaSeed> = {
  "eeqube-home": { file: "EEQube-Thuis-of-op-kantoor-card-1200-x-560.webp", alt: ["Een vrouw rust in een zetel naast een EEQube", "Une femme se repose dans un fauteuil à côté d'un EEQube", "A woman resting in an armchair next to an EEQube"] },
  "eeqube-what": { file: "Wat-is-de-EEQube-1000-x-920.webp", alt: ["Een EEQube op wieltjes in een woonkamer", "Un EEQube sur roulettes dans un salon", "An EEQube on castors in a living room"] },
  "eeqube-bedroom": { file: "EEQube-Bedroom-1200-x-700.webp", alt: ["Een EEQube in een slaapkamer, met een hond op het bed", "Un EEQube dans une chambre, avec un chien sur le lit", "An EEQube in a bedroom, with a dog on the bed"] },
  "eeqube-office": { file: "EEQube-Office-1200-x-700.webp", alt: ["Een man werkt aan zijn bureau met een EEQube in de hoek", "Un homme travaille à son bureau, un EEQube dans le coin", "A man working at his desk with an EEQube in the corner"] },
  "eeqube-beam": { file: "EEQube-BIJ-BEAM-card-1200-x-560.webp", alt: ["Gasten rusten in zetels en bedden in de BEAM-ruimte", "Des hôtes se reposent dans des fauteuils et des lits dans l'espace BEAM", "Guests resting in armchairs and beds in the BEAM space"] },
};

const EEQUBE = (i: number, c: BuildCtx): Block[] => [
  hero(i, c, ["EEQube™: het Energy Enhancement System™ voor thuis en op kantoor", "EEQube™ : l'Energy Enhancement System™ pour la maison et le bureau", "EEQube™: the Energy Enhancement System™ for home and office"], [
    "Ontdek de compacte versie van de technologie achter BEAM Vitality Center. De EEQube brengt een zorgvuldig ontworpen energetische omgeving naar de plek waar je leeft, werkt of ontspant.",
    "Découvrez la version compacte de la technologie derrière BEAM Vitality Center. L'EEQube amène un environnement énergétique soigneusement conçu là où vous vivez, travaillez ou vous détendez.",
    "Discover the compact version of the technology behind BEAM Vitality Center. The EEQube brings a carefully designed energetic environment to the place where you live, work or relax.",
  ], { label: ASK, link: c.page("contact") }, "eeqube-home"),
  imageText(i, c, "what", "eeqube-what", "right", [{
    h: ["Wat is de **EEQube™**?", "Qu'est-ce que l'**EEQube™** ?", "What is the **EEQube™**?"],
    p: [
      [
        "De EEQube™ is een compacte uitvoering van het Energy Enhancement System™ (EESystem™), de technologie die centraal staat in de BEAM-ruimte. Het toestel bestaat uit vier schermen die samen één kubus vormen en naar buiten gericht zijn.",
        "L'EEQube™ est une version compacte de l'Energy Enhancement System™ (EESystem™), la technologie au cœur de l'espace BEAM. L'appareil se compose de quatre écrans qui forment ensemble un cube et sont orientés vers l'extérieur.",
        "The EEQube™ is a compact version of the Energy Enhancement System™ (EESystem™), the technology at the heart of the BEAM space. The device consists of four screens that together form one cube and face outwards.",
      ],
      [
        "De EEQube is ontwikkeld voor kleinere omgevingen, zoals een woonkamer, slaapkamer of kantoor. Zo kun je ook buiten BEAM bewust ruimte maken voor rust en ontspanning.",
        "L'EEQube est conçu pour des espaces plus petits, comme un salon, une chambre ou un bureau. Vous pouvez ainsi, en dehors de BEAM aussi, faire consciemment de la place au repos et à la détente.",
        "The EEQube was developed for smaller spaces, such as a living room, bedroom or office. This way you can consciously make room for rest and relaxation outside BEAM too.",
      ],
    ],
  }]),
  cards(i, c, "specs", ["Technische gegevens", "Données techniques", "Technical details"], [
    { h: ["Geluidsniveau", "Niveau sonore", "Noise level"], t: ["Ventilatorloos en nagenoeg geruisloos", "Sans ventilateur et pratiquement silencieux", "Fanless and virtually silent"] },
    { h: ["Gewicht en afmetingen", "Poids et dimensions", "Weight and dimensions"], t: ["36 kg; hoogte 51 cm; breedte 65 cm", "36 kg ; hauteur 51 cm ; largeur 65 cm", "36 kg; height 51 cm; width 65 cm"] },
    { h: ["Stroomverbruik", "Consommation électrique", "Power consumption"], t: ["110 W; geaard stopcontact", "110 W ; prise de courant avec terre", "110 W; earthed socket"] },
    { h: ["Aanbevolen omgevingstemperatuur", "Température ambiante recommandée", "Recommended room temperature"], t: ["Lager dan 26 °C", "Inférieure à 26 °C", "Below 26 °C"] },
    { h: ["Technische configuratie", "Configuration technique", "Technical configuration"], t: ["Vier geïntegreerde schermen", "Quatre écrans intégrés", "Four integrated screens"] },
  ]),
  statement(i, c, "statement", [[
    "Je omgeving heeft een **grote impact** op hoe je je voelt. Elke dag opnieuw.",
    "Votre environnement a un **grand impact** sur ce que vous ressentez. Chaque jour.",
    "Your surroundings have a **big impact** on how you feel. Every single day.",
  ]]),
  rt(i, c, "daily", [{
    p: [
      [
        "Bij BEAM neem je bewust tijd voor jezelf, tijdens een dagsessie van twee uur of een nachtsessie van twaalf uur. Daarna keer je terug naar je vertrouwde omgeving: thuis, op het werk of in je slaapkamer.",
        "Chez BEAM, vous prenez consciemment du temps pour vous, lors d'une séance de jour de deux heures ou d'une séance de nuit de douze heures. Ensuite, vous retrouvez votre environnement familier : à la maison, au travail ou dans votre chambre.",
        "At BEAM you consciously take time for yourself, during a two-hour day session or a twelve-hour night session. Afterwards you return to your familiar surroundings: at home, at work or in your bedroom.",
      ],
      [
        "Met de EEQube kan ook daar een plek ontstaan waar rust en aandacht voor jouw vitaliteit centraal staan.",
        "Avec l'EEQube, un lieu centré sur le repos et l'attention à votre vitalité peut naître là aussi.",
        "With the EEQube, a place centred on rest and attention to your vitality can take shape there too.",
      ],
    ],
  }]),
  cards(i, c, "moments", null, [
    { h: ["’s Avonds", "Le soir", "In the evening"], t: ["Kom thuis na een drukke dag en neem de tijd om te lezen, tot rust te komen of samen te zijn.", "Rentrez chez vous après une journée chargée et prenez le temps de lire, de vous poser ou d'être ensemble.", "Come home after a busy day and take the time to read, unwind or be together."] },
    { h: ["Tijdens de nacht", "Pendant la nuit", "During the night"], t: ["De EEQube is ontworpen om stil te werken en kan, volgens de gebruiksvoorschriften, ook in een slaapkamer worden geplaatst.", "L'EEQube est conçu pour fonctionner en silence et peut aussi, selon les consignes d'utilisation, être placé dans une chambre.", "The EEQube is designed to work silently and can, in line with the instructions for use, also be placed in a bedroom."] },
    { h: ["Tussen je bezoeken aan BEAM", "Entre vos visites chez BEAM", "Between your visits to BEAM"], t: ["Maak ook thuis bewust ruimte voor de rust en regelmaat die je tijdens je bezoeken aan BEAM waardeert.", "Faites aussi de la place, chez vous, au calme et à la régularité que vous appréciez lors de vos visites chez BEAM.", "Make room at home too for the calm and regularity you value during your visits to BEAM."] },
  ]),
  imageText(i, c, "at-beam", "eeqube-beam", "left", [{
    h: ["BEAM en de EEQube™: **twee complementaire ervaringen**", "BEAM et l'EEQube™ : **deux expériences complémentaires**", "BEAM and the EEQube™: **two complementary experiences**"],
  }, {
    h3: ["Bij BEAM: de volledige ervaring", "Chez BEAM : l'expérience complète", "At BEAM: the full experience"],
    p: [[
      "Een zorgvuldig ontworpen omgeving met een Energy Enhancement System™ van 48 units, comfortabele faciliteiten en persoonlijke aandacht. Kies voor een dagsessie van twee uur of een nachtsessie van twaalf uur.",
      "Un environnement soigneusement conçu avec un Energy Enhancement System™ de 48 unités, des installations confortables et une attention personnelle. Choisissez une séance de jour de deux heures ou une séance de nuit de douze heures.",
      "A carefully designed environment with a 48-unit Energy Enhancement System™, comfortable facilities and personal attention. Choose a two-hour day session or a twelve-hour night session.",
    ]],
  }, {
    h3: ["Thuis of op kantoor: een compacte aanvulling", "À la maison ou au bureau : un complément compact", "At home or at the office: a compact addition"],
    p: [[
      "De EEQube brengt een compacte EESystem™-configuratie naar je eigen leef- of werkomgeving. Een praktische aanvulling voor wie ook tussen bezoeken aan BEAM aandacht wil besteden aan rust en vitaliteit.",
      "L'EEQube apporte une configuration EESystem™ compacte dans votre propre lieu de vie ou de travail. Un complément pratique pour celles et ceux qui veulent aussi accorder de l'attention au repos et à la vitalité entre deux visites chez BEAM.",
      "The EEQube brings a compact EESystem™ configuration to your own living or working environment. A practical addition for anyone who also wants to pay attention to rest and vitality between visits to BEAM.",
    ]],
  }]),
  cards(i, c, "audience", ["Voor wie is de EEQube™ bedoeld?", "À qui s'adresse l'EEQube™ ?", "Who is the EEQube™ for?"], [
    {
      h: ["Voor particulieren", "Pour les particuliers", "For individuals"],
      t: [
        "Voor wie thuis een rustige omgeving wil creëren, bewust tijd maakt voor ontspanning en de BEAM-ervaring graag aanvult in het dagelijkse leven.",
        "Pour celles et ceux qui veulent créer un environnement calme à la maison, prennent consciemment le temps de se détendre et aiment prolonger l'expérience BEAM au quotidien.",
        "For anyone who wants to create a calm environment at home, consciously makes time to relax and likes to extend the BEAM experience into daily life.",
      ],
      link: c.page("contact"),
      img: "eeqube-bedroom",
    },
    {
      h: ["Voor bedrijven en professionals", "Pour les entreprises et les professionnels", "For companies and professionals"],
      t: [
        "Voor organisaties, ondernemers en teams die een rustige, aangename ruimte willen voorzien op kantoor of in een professionele omgeving. We bekijken graag samen welke opstelling en huurperiode passend zijn.",
        "Pour les organisations, les entrepreneurs et les équipes qui veulent offrir un espace calme et agréable au bureau ou dans un cadre professionnel. Nous voyons volontiers ensemble quelle installation et quelle période de location conviennent.",
        "For organisations, entrepreneurs and teams who want to provide a calm, pleasant space at the office or in a professional setting. We are happy to look together at which set-up and rental period suit you.",
      ],
      link: c.page("contact"),
      img: "eeqube-office",
    },
    {
      h: ["BEAM nog niet ervaren?", "Vous ne connaissez pas encore BEAM ?", "Not experienced BEAM yet?"],
      t: [
        "Een bezoek aan BEAM is een mooie eerste kennismaking met de technologie en onze visie op rust, herstel en vitaliteit. Zo ontdek je zelf hoe een sessie in onze omgeving aanvoelt.",
        "Une visite chez BEAM est une belle première rencontre avec la technologie et notre vision du repos, de la récupération et de la vitalité. Vous découvrez ainsi par vous-même ce que l'on ressent lors d'une séance dans notre environnement.",
        "A visit to BEAM is a lovely first introduction to the technology and our view of rest, recovery and vitality. You discover for yourself what a session in our environment feels like.",
      ],
      link: c.page("day-sessions"),
      img: "eeqube-beam",
    },
  ]),
  rt(i, c, "rental", [
    { h: ["Huren en praktische informatie", "Location et informations pratiques", "Rental and practical information"] },
    { h3: ["Huurperiodes", "Périodes de location", "Rental periods"], p: [["Eén maand: **€ 890**, exclusief btw. Informeer naar beschikbaarheid.", "Un mois : **890 €**, hors TVA. Renseignez-vous sur les disponibilités.", "One month: **€890**, excluding VAT. Ask us about availability."]] },
    { h3: ["Waarborg", "Caution", "Deposit"], p: [["Bij het huren van de EEQube wordt een waarborg van **€250** gevraagd.", "Une caution de **250 €** est demandée pour la location de l'EEQube.", "A deposit of **€250** is required when renting the EEQube."]] },
    {
      h3: ["Levering en installatie", "Livraison et installation", "Delivery and installation"],
      p: [
        [
          "We leveren de EEQube op het afgesproken adres, installeren het toestel en leggen je uit hoe het werkt. Na afloop van de huurperiode halen we het opnieuw op.",
          "Nous livrons l'EEQube à l'adresse convenue, installons l'appareil et vous expliquons son fonctionnement. À la fin de la période de location, nous venons le rechercher.",
          "We deliver the EEQube to the agreed address, install the device and explain how it works. At the end of the rental period we collect it again.",
        ],
        [
          "Voor transport en installatie geldt een standaardvergoeding van **€150**. Afhankelijk van je locatie kunnen bijkomende leveringskosten van toepassing zijn.",
          "Le transport et l'installation font l'objet d'un forfait standard de **150 €**. Selon votre adresse, des frais de livraison supplémentaires peuvent s'appliquer.",
          "A standard fee of **€150** applies to transport and installation. Depending on your location, additional delivery costs may apply.",
        ],
      ],
    },
    {
      h3: ["Wat heb je nodig?", "De quoi avez-vous besoin ?", "What do you need?"],
      p: [[
        "Een geschikte plaats voor het toestel, een geaard stopcontact en een ruimte die voldoet aan de technische gebruiksvoorschriften.",
        "Un endroit adapté à l'appareil, une prise de courant avec terre et une pièce conforme aux consignes techniques d'utilisation.",
        "A suitable place for the device, an earthed socket and a room that meets the technical instructions for use.",
      ]],
    },
  ]),
  faq(i, c, "faq", ["Veelgestelde vragen", "Questions fréquentes", "Frequently asked questions"], [
    {
      q: ["Is de EEQube hetzelfde als een sessie bij BEAM?", "L'EEQube est-il identique à une séance chez BEAM ?", "Is the EEQube the same as a session at BEAM?"],
      a: [[
        "Nee. De EEQube is een compacte EESystem™-configuratie voor kleinere ruimtes. Bij BEAM ervaar je een volledig ontworpen omgeving met een installatie van 48 units, comfortabel ingerichte faciliteiten en persoonlijke begeleiding. Beide ervaringen vullen elkaar aan, maar zijn niet hetzelfde.",
        "Non. L'EEQube est une configuration EESystem™ compacte pour de plus petits espaces. Chez BEAM, vous découvrez un environnement entièrement conçu avec une installation de 48 unités, des espaces confortables et un accompagnement personnel. Les deux expériences se complètent, mais ne sont pas identiques.",
        "No. The EEQube is a compact EESystem™ configuration for smaller spaces. At BEAM you experience a fully designed environment with a 48-unit installation, comfortably furnished facilities and personal guidance. The two experiences complement each other, but they are not the same.",
      ]],
    },
    {
      q: ["Moet ik zelf iets doen om de EEQube te gebruiken?", "Dois-je faire quelque chose pour utiliser l'EEQube ?", "Do I have to do anything to use the EEQube?"],
      a: [[
        "Bij de levering installeren we het toestel en krijg je uitleg over de bediening en de gebruiksvoorschriften. Daarna kun je het volgens die instructies gebruiken.",
        "À la livraison, nous installons l'appareil et vous expliquons la commande et les consignes d'utilisation. Vous pouvez ensuite l'utiliser selon ces instructions.",
        "On delivery we install the device and explain the controls and the instructions for use. After that you can use it according to those instructions.",
      ]],
    },
    {
      q: ["Kan de EEQube ’s nachts in mijn slaapkamer staan?", "L'EEQube peut-il rester dans ma chambre la nuit ?", "Can the EEQube stay in my bedroom at night?"],
      a: [[
        "De EEQube is ontworpen voor stille werking. We bekijken bij de installatie samen waar het toestel veilig en passend kan worden geplaatst. Volg steeds de meegeleverde gebruiksvoorschriften.",
        "L'EEQube est conçu pour un fonctionnement silencieux. Lors de l'installation, nous voyons ensemble où placer l'appareil de manière sûre et adaptée. Suivez toujours les consignes d'utilisation fournies.",
        "The EEQube is designed for silent operation. During installation we look together at where the device can be placed safely and suitably. Always follow the instructions for use supplied with it.",
      ]],
    },
    {
      q: ["Waar leveren jullie?", "Où livrez-vous ?", "Where do you deliver?"],
      a: [[
        "Levering is mogelijk binnen ons afgesproken servicegebied. Neem contact met ons op voor je postcode, dan bevestigen we de beschikbaarheid en eventuele transportkosten.",
        "La livraison est possible dans notre zone de service. Contactez-nous avec votre code postal : nous vous confirmerons la disponibilité et les éventuels frais de transport.",
        "Delivery is possible within our service area. Contact us with your postcode and we will confirm availability and any transport costs.",
      ]],
    },
    {
      q: ["Kan ik na de huurperiode ook een EEQube aankopen?", "Puis-je acheter un EEQube après la période de location ?", "Can I also buy an EEQube after the rental period?"],
      a: [[
        "Ja, dat kan. Neem gerust contact met ons op om de actuele aankoopmogelijkheden en voorwaarden te bespreken.",
        "Oui, c'est possible. Contactez-nous pour discuter des possibilités d'achat et des conditions actuelles.",
        "Yes, you can. Feel free to contact us to discuss the current purchase options and conditions.",
      ]],
    },
  ]),
  cta(i, c, "cta", ["De EEQube™ ontdekken in jouw eigen omgeving?", "Découvrir l'EEQube™ dans votre propre environnement ?", "Discover the EEQube™ in your own surroundings?"], [
    "Of je nu een toestel voor thuis zoekt of de mogelijkheden voor jouw organisatie wilt bespreken: we helpen je graag bij het kiezen van een passende formule.",
    "Que vous cherchiez un appareil pour la maison ou souhaitiez discuter des possibilités pour votre organisation : nous vous aidons volontiers à choisir la formule qui convient.",
    "Whether you are looking for a device for your home or want to discuss the options for your organisation: we are happy to help you choose a suitable formula.",
  ], ASK, c.page("contact")),
  cta(i, c, "cta-visit", ["Eerst BEAM zelf ervaren?", "Découvrir d'abord BEAM ?", "Experience BEAM first?"], [
    "Boek een sessie bij BEAM in Sint-Martens-Latem.",
    "Réservez une séance chez BEAM à Sint-Martens-Latem.",
    "Book a session at BEAM in Sint-Martens-Latem.",
  ], BOOK, portal("book")),
];

export const PAGES: Record<string, PageModule> = {
  eeqube: {
    build: EEQUBE,
    media,
    meta: {
      slug: "eeqube",
      kind: "standard",
      title: ["EEQube", "EEQube", "EEQube"],
      path: ["eeqube", "eeqube", "eeqube"],
      description: [
        "Huur de EEQube, het compacte Energy Enhancement System voor thuis of op kantoor. Geruisloos, geleverd en geïnstalleerd door BEAM Vitality Center.",
        "Louez l'EEQube, l'Energy Enhancement System compact pour la maison ou le bureau. Silencieux, livré et installé par BEAM Vitality Center.",
        "Rent the EEQube, the compact Energy Enhancement System for your home or office. Silent, delivered and installed by BEAM Vitality Center.",
      ],
    },
  },
};
