/**
 * The legal texts of beam.be (nl and en from the old site, fr translated): the privacy policy, the
 * terms and conditions and the disclaimer. `legal.coverage.test.ts` fails when a line goes missing
 * and lists every deliberate difference: typing errors, the server location (now Frankfurt) and the
 * payment term of invoices, which was 14 days in Dutch and 21 in English (the Dutch text counts).
 *
 * The terms keep the clause numbers of the old site. Clauses 11 to 13 are the chapters the platform
 * needs on top (site rule 62): health self-declaration, no right of withdrawal, membership.
 * BEAM has the texts checked by its lawyer before go-live.
 */
import type { Block } from "@beam/core/site";
import { rt, type BuildCtx, type L3, type PageModule, type Part } from "../site-kit";

const legalMeta = (c: BuildCtx): Block => ({ id: c.id("legal"), type: "legal_meta" });

const COMPANY: L3[] = [
  ["Vibrant Lifestyle Collective BV", "Vibrant Lifestyle Collective BV", "Vibrant Lifestyle Collective BV"],
  ["Xavier de Cocklaan, 70, bus 7, 9831 Sint-Martens-Latem, België", "Xavier de Cocklaan 70, boîte 7, 9831 Sint-Martens-Latem, Belgique", "Xavier de Cocklaan, 70, bus 7, 9831 Sint-Martens-Latem, Belgium"],
];
const EMAIL: L3 = ["E-mail: welcome@beam.be", "E-mail : welcome@beam.be", "Email: welcome@beam.be"];
const PHONE: L3 = ["Telefoon: +32 469 41 31 11", "Téléphone : +32 469 41 31 11", "Telephone: +32 469 41 31 11"];

// ---------------------------------------------------------------------------
// Privacy policy (beam.be/privacybeleid, /en/privacy-policy)
// ---------------------------------------------------------------------------

const PRIVACY: Part[] = [
  {
    h: ["1. Algemeen", "1. Généralités", "1. General"],
    p: [
      [
        "Wij respecteren uw recht op privacy. Deze privacyverklaring heeft tot doel u, als gebruiker van deze website, te informeren over de wijze, omvang en het doel van het verzamelen, gebruiken en verwerken van persoonlijke informatie (bijv. naam, adres, e-mailadres, telefoonnummer, gebruikersgedrag of IP-adres).",
        "Nous respectons votre droit à la vie privée. La présente déclaration a pour but de vous informer, en tant qu'utilisateur de ce site, de la manière, de l'étendue et de la finalité de la collecte, de l'utilisation et du traitement d'informations personnelles (p. ex. nom, adresse, adresse e-mail, numéro de téléphone, comportement d'utilisation ou adresse IP).",
        "We respect your right to privacy. This privacy policy seeks to provide you, as a user of this website, with information on the manner, extent, and purpose for collecting, using and processing of personal information (e.g. name, address, email address, telephone number, user behavior or IP address).",
      ],
      [
        "De gegevensbescherming voor deze website voldoet volledig aan de AVG (Algemene Verordening Gegevensbescherming) van de EU.",
        "La protection des données de ce site est entièrement conforme au RGPD (Règlement général sur la protection des données) de l'UE.",
        "The data protection for this website is fully GDPR (EU General Data Protection Regulation) compliant.",
      ],
      [
        "Wij zetten ons in om ervoor te zorgen dat de regelgeving inzake gegevensbescherming zowel door ons als door externe dienstverleners die wij gebruiken, wordt nageleefd.",
        "Nous veillons à ce que la réglementation sur la protection des données soit respectée tant par nous que par les prestataires externes auxquels nous faisons appel.",
        "We are committed to ensuring that data protection regulations are respected both by us and by any external service providers we use.",
      ],
      [
        "Houd er echter rekening mee dat gegevensoverdracht via internet onderhevig is aan beveiligingsrisico’s en dat volledige bescherming tegen toegang van derden tot overgedragen gegevens niet kan worden gegarandeerd.",
        "Sachez toutefois que la transmission de données par internet comporte des risques de sécurité et qu'une protection complète contre l'accès de tiers aux données transmises ne peut être garantie.",
        "However, please be aware that data transfer via the internet is subject to security risks and, therefore, complete protection against third-party access to transferred data cannot be ensured.",
      ],
      ["Persoonlijke gegevens worden alleen verzameld en verwerkt voor zover:", "Les données personnelles ne sont collectées et traitées que dans la mesure où :", "Personal data is only collected and processed as far as:"],
    ],
    list: [
      ["Dit noodzakelijk is voor de verstrekking en werking van deze website.", "Cela est nécessaire à la mise à disposition et au fonctionnement de ce site.", "This is necessary for the provision and functioning of this website."],
      ["U ons hiervoor toestemming hebt gegeven.", "Vous nous en avez donné l'autorisation.", "You have given us permission to do so."],
      ["De verzameling en verwerking vereist is op grond van de wet.", "La collecte et le traitement sont exigés par la loi.", "The collection and processing is required by law."],
    ],
  },
  {
    p: [["Persoonsgegevens worden niet aan derden verstrekt, behalve:", "Les données personnelles ne sont pas communiquées à des tiers, sauf si :", "Personal data will not be disclosed to third parties, except:"]],
    list: [
      [
        "In het kader van orderverwerking worden de gegevens doorgegeven aan dienstverleners met wie wij een gegevensverwerkingsovereenkomst (AV) hebben gesloten overeenkomstig artikel 28 AVG.",
        "Dans le cadre du traitement des commandes, les données sont transmises à des prestataires avec lesquels nous avons conclu un contrat de traitement des données conformément à l'article 28 du RGPD.",
        "In the course of order processing, the data is passed on to service providers with whom we have concluded a data processing contract (AV) in accordance with Art. 28 GDPR.",
      ],
      ["U hier uitdrukkelijk toestemming voor hebt gegeven.", "Vous y avez expressément consenti.", "You explicitly consent to this."],
      ["Wij wettelijk verplicht zijn om bekend te maken.", "Nous sommes légalement tenus de les communiquer.", "We are required by court order to disclose."],
    ],
  },
  {
    p: [["Uw persoonsgegevens worden verwijderd of geblokkeerd zodra:", "Vos données personnelles sont supprimées ou bloquées dès que :", "Your personal data will be deleted or blocked as soon as:"]],
    list: [
      ["Het doel van de opslag is vervallen.", "La finalité de la conservation n'existe plus.", "The purpose of storage is eliminated."],
      ["Geen wettelijke voorschriften de opslag vereisen.", "Aucune disposition légale n'exige la conservation.", "No statutory regulations require storage."],
    ],
  },
  {
    h: ["2. Verantwoordelijke voor gegevensbescherming", "2. Responsable de la protection des données", "2. Entity responsible for data protection"],
    list: [...COMPANY, ["BTW nummer BE0805085449", "Numéro de TVA BE0805085449", "VAT number BE0805085449"], EMAIL, PHONE],
  },
  {
    p: [[
      "Informatie over uw rechten op informatie, correctie, verwijdering, annulering, enz. kunt u vinden in clausule 7 van dit Gegevensbeschermingsbeleid.",
      "Vous trouverez des informations sur vos droits à l'information, à la rectification, à la suppression, au retrait, etc. à la clause 7 de la présente politique.",
      "Information about your rights to information, correction, deletion, cancellation etc. can be found in clause 7 of this Data Protection Policy.",
    ]],
  },
  { h: ["3. Toegankelijke gegevens", "3. Données consultées", "3. Accessed Data"] },
  {
    h3: ["i. Serverlogbestanden", "i. Fichiers journaux du serveur", "i. Server log files"],
    p: [[
      "Om technische redenen stuurt uw internetbrowser automatisch informatie naar de server van onze website. Deze informatie wordt opgeslagen in zogenaamde logbestanden en omvat de volgende informatie:",
      "Pour des raisons techniques, votre navigateur transmet automatiquement des informations au serveur de notre site. Ces informations sont enregistrées dans des fichiers journaux et comprennent :",
      "For technical reasons, your internet browser automatically transmits information to the server of our website provider. This information is stored in so-called log files, which collect the following information:",
    ]],
    list: [
      ["Datum en tijd van uw bezoek, inclusief tijdzone.", "La date et l'heure de votre visite, fuseau horaire compris.", "Date and time of your visit, including time zone."],
      ["Bestand of bron die wordt benaderd en de hoeveelheid overgedragen gegevens.", "Le fichier ou la ressource consultés et la quantité de données transmises.", "File or resource being accessed and amount of data transferred."],
      ["Verwijzings-URL.", "L'URL de provenance.", "Referrer URL."],
      ["Uw Internet Protocol (IP)-adres.", "Votre adresse IP (Internet Protocol).", "Your Internet Protocol (IP) address."],
      ["Hostnaam en besturingssysteem van uw computer.", "Le nom d'hôte et le système d'exploitation de votre ordinateur.", "Host name and operating system of your computer."],
      ["Type, taal en versie van de browser.", "Le type, la langue et la version du navigateur.", "Type, language and version of the browser."],
    ],
  },
  {
    p: [
      [
        "Wij gebruiken deze informatie uitsluitend om gebruiksstatistieken te genereren en de veilige en stabiele werking van de webserver te waarborgen. Dit is ons legitieme belang en dat van onze websiteprovider bij het verzamelen, opslaan en verwerken van gegevens.",
        "Nous utilisons ces informations uniquement pour établir des statistiques d'utilisation et garantir le fonctionnement sûr et stable du serveur web. Il s'agit de notre intérêt légitime et de celui de notre hébergeur lors de la collecte, de la conservation et du traitement des données.",
        "We use this information solely to generate usage statistics to ensure safe and stable operation of the web server.",
      ],
      ["Deze gegevens worden niet aan derden verstrekt.", "Ces données ne sont pas communiquées à des tiers.", "This data will not be disclosed to any third party."],
      [
        "Deze gegevens worden afzonderlijk opgeslagen van eventuele persoonlijke informatie die u heeft verstrekt, waardoor het onmogelijk is om deze aan een bepaalde persoon te koppelen.",
        "Ces données sont conservées séparément des informations personnelles que vous avez éventuellement fournies, de sorte qu'il est impossible de les relier à une personne précise.",
        "This data is stored separately from any personal information you may have provided, thereby making it impossible to connect it to any particular person.",
      ],
      [
        "Wij behouden ons het recht voor om deze gegevens in detail te evalueren als wij concrete aanwijzingen hebben voor onrechtmatig gebruik van de aangeboden diensten.",
        "Nous nous réservons le droit d'examiner ces données en détail si nous disposons d'indices concrets d'une utilisation illicite des services proposés.",
        "We reserve the right to evaluate this data in detail, if we have concrete evidence suggesting unlawful use of the services offered.",
      ],
      ["Deze gegevens worden automatisch verwijderd op regelmatige tijdstippen.", "Ces données sont supprimées automatiquement à intervalles réguliers.", "These data are automatically deleted at regular intervals as designated by law."],
    ],
  },
  {
    h3: ["ii. Provider en serverlocatie", "ii. Hébergeur et emplacement du serveur", "ii. Provider and server location"],
    p: [[
      "Wij exploiteren deze website met een hostingdienstverlener waarmee wij een GDPR-conforme gegevensverwerkingsovereenkomst hebben. Hierin staat het volgende:",
      "Nous exploitons ce site avec un hébergeur avec lequel nous avons un contrat de traitement des données conforme au RGPD. Celui-ci prévoit ce qui suit :",
      "We operate this website with a hosting service provider with whom we have a GDPR compliant data processing contract. This stipulates the following:",
    ]],
    list: [
      ["Website- en gebruikerspersoonsgegevens worden opgeslagen binnen de EU.", "Les données personnelles du site et de ses utilisateurs sont conservées au sein de l'UE.", "Website and user personal data will be stored within the EU."],
      ["Technici en personeel moeten volgens de stand van de techniek preventieve maatregelen nemen om gegevensverlies te voorkomen.", "Les techniciens et le personnel prennent des mesures préventives conformes à l'état de la technique pour éviter la perte de données.", "Technicians and staff take industry best practice measures to prevent data loss."],
      ["Alle gegevens worden opgeslagen en verwerkt in overeenstemming met de bepalingen van de AVG.", "Toutes les données sont conservées et traitées conformément aux dispositions du RGPD.", "All data will be stored and processed in accordance with the provisions of the GDPR."],
      ["De server en de databank van deze website bevinden zich in Frankfurt, Duitsland.", "Le serveur et la base de données de ce site se trouvent à Francfort, en Allemagne.", "This website’s server and database are located in Frankfurt, Germany."],
    ],
  },
  {
    h: ["4. Versleuteling", "4. Chiffrement", "4. Encryption"],
    p: [
      [
        "Deze website verzendt standaard versleutelde gegevens. Hiervoor wordt de zogenaamde SSL-versleuteling gebruikt. Het vereiste SSL-certificaat dat op onze server is geïnstalleerd, is uitgegeven door een onafhankelijke organisatie. Een versleutelde verbinding wordt aangegeven doordat de adresbalk van de browser verandert van http:// naar https://.",
        "Ce site transmet par défaut des données chiffrées, au moyen du chiffrement SSL. Le certificat SSL requis, installé sur notre serveur, a été délivré par une organisation indépendante. Une connexion chiffrée se reconnaît à la barre d'adresse du navigateur, qui passe de http:// à https://.",
        "This website transmits data encrypted by default. For this purpose, the so-called SSL encryption is used. The required SSL certificate installed on our server was issued by an independent organization. An encrypted connection is indicated by the browser’s address bar switching from http:// to https://.",
      ],
      [
        "Zodra de versleutelde SSL-verbinding tot stand is gebracht, kunnen uw gegevens niet langer eenvoudig worden gelezen door derden.",
        "Une fois la connexion SSL chiffrée établie, vos données ne peuvent plus être lues facilement par des tiers.",
        "As soon as the encrypted SSL connection has been established, your entries can no longer be easily read by third parties.",
      ],
    ],
  },
  {
    h: ["5. Cookies", "5. Cookies", "5. Cookies"],
    p: [
      [
        "We maken gebruik van cookies op onze website om uw apparaat te herkennen en bepaalde informatie over uw bezoek te onthouden.",
        "Nous utilisons des cookies sur notre site pour reconnaître votre appareil et retenir certaines informations sur votre visite.",
        "We utilize cookies on our website to recognize your device and remember certain information about your visit.",
      ],
      ["Soorten cookies die we gebruiken:", "Types de cookies que nous utilisons :", "Types of cookies we use:"],
    ],
  },
  {
    h3: ["i. Essentiële cookies", "i. Cookies essentiels", "i. Essential cookies"],
    p: [[
      "Deze cookies zijn noodzakelijk voor het goed functioneren van onze website. Ze stellen u in staat om de site te navigeren en de functies ervan te gebruiken.",
      "Ces cookies sont nécessaires au bon fonctionnement de notre site. Ils vous permettent de naviguer sur le site et d'en utiliser les fonctions.",
      "These cookies are necessary for the proper functioning of our website. They enable you to navigate the site and use its features.",
    ]],
  },
  {
    h3: ["ii. Analytische/prestatiecookies", "ii. Cookies analytiques et de performance", "ii. Analytical/performance cookies"],
    p: [[
      "We gebruiken deze cookies om informatie te verzamelen over hoe bezoekers onze website gebruiken. Dit helpt ons de prestaties van de website te verbeteren en een betere gebruikerservaring te bieden.",
      "Nous utilisons ces cookies pour recueillir des informations sur la manière dont les visiteurs utilisent notre site. Cela nous aide à améliorer ses performances et à offrir une meilleure expérience.",
      "We use these cookies to collect information about how visitors use our website. This helps us improve the Website’s performance and provide a better user experience.",
    ]],
  },
  {
    h3: ["iii. Functionaliteitscookies", "iii. Cookies de fonctionnalité", "iii. Functionality cookies"],
    p: [[
      "Deze cookies stellen onze website in staat om keuzes die u maakt (zoals taalvoorkeuren) te onthouden en verbeterde functies te bieden.",
      "Ces cookies permettent à notre site de retenir vos choix (comme la langue) et de proposer des fonctions améliorées.",
      "These cookies allow our website to remember choices you make (such as language preferences) and provide enhanced features.",
    ]],
  },
  {
    h3: ["iv. Targeting/advertentiecookies", "iv. Cookies de ciblage et publicitaires", "iv. Targeting/advertising cookies"],
    p: [
      [
        "We kunnen deze cookies gebruiken om relevante advertenties te leveren en de effectiviteit van onze advertentiecampagnes te meten.",
        "Nous pouvons utiliser ces cookies pour proposer des publicités pertinentes et mesurer l'efficacité de nos campagnes publicitaires.",
        "We may use these cookies to deliver relevant advertisements and measure the effectiveness of our advertising campaigns.",
      ],
      [
        "De meeste webbrowsers stellen u in staat om cookies te beheren via hun instellingen. U kunt deze instellingen meestal vinden in het menu “Opties” of “Voorkeuren” van uw browser. Het uitschakelen van bepaalde cookies kan echter van invloed zijn op de functionaliteit van de website.",
        "La plupart des navigateurs vous permettent de gérer les cookies dans leurs paramètres, généralement dans le menu « Options » ou « Préférences ». La désactivation de certains cookies peut toutefois influencer le fonctionnement du site.",
        "Most web browsers allow you to control cookies through their settings. You can usually find these settings in the “Options” or “Preferences” menu of your browser. However, disabling certain cookies may affect the functionality of the Website.",
      ],
      [
        "We kunnen gebruik maken van diensten van derden die cookies gebruiken. Deze diensten omvatten aanbieders van analyses, advertentienetwerken en socialemediaplatforms. Raadpleeg de privacy- en cookiebeleidsregels van deze derde partijen voor meer informatie.",
        "Nous pouvons faire appel à des services de tiers qui utilisent des cookies, comme des fournisseurs d'analyses, des réseaux publicitaires et des réseaux sociaux. Consultez les politiques de confidentialité et de cookies de ces tiers pour en savoir plus.",
        "We may use third-party services that use cookies. These services include analytics providers, advertising networks, and social media platforms. Please review the privacy and cookie policies of these third parties for more information.",
      ],
      [
        "We kunnen dit cookiebeleid van tijd tot tijd bijwerken om veranderingen in technologie, geldende wetten of onze zakelijke praktijken weer te geven. Wij raden u aan dit beleid regelmatig te bekijken.",
        "Nous pouvons mettre à jour cette politique de cookies de temps à autre pour tenir compte de l'évolution de la technologie, de la législation ou de nos pratiques. Nous vous conseillons de la consulter régulièrement.",
        "We may update this Cookie Policy from time to time to reflect changes in technology, applicable laws, or our business practices. We encourage you to review this policy periodically.",
      ],
    ],
  },
  {
    h: ["6. Contactformulieren / e-mail", "6. Formulaires de contact / e-mail", "6. Contact forms / e-mail"],
    p: [
      [
        "Als u contact met ons opneemt via formulieren of e-mail, zullen wij uw informatie opslaan en verwerken. Indien nodig kan dit ook uw IP-adres en mail-logbestanden omvatten. De opslag en verwerking van deze gegevens is uitsluitend bedoeld om de communicatie met u te vergemakkelijken en misbruik van communicatiekanalen te voorkomen.",
        "Si vous nous contactez par formulaire ou par e-mail, nous conservons et traitons vos informations. Si nécessaire, cela peut aussi comprendre votre adresse IP et les journaux de messagerie. La conservation et le traitement de ces données servent uniquement à faciliter la communication avec vous et à prévenir l'abus des canaux de communication.",
        "If you contact us via forms or e-mail, we will save and process your information. If necessary, this could also include your IP address and mail log files. The storage and processing of this data is solely in order to facilitate communication with you and to prevent misuse of communication channels.",
      ],
      [
        "De informatie die u verstrekt, inclusief uw persoonlijke gegevens, zal verder worden verwerkt en beantwoord door speciaal opgeleid personeel. Als we ervoor kiezen om onderaannemers in te schakelen, kunnen uw gegevens ook aan hen worden doorgegeven, maar alleen als ze een verwerkingsovereenkomst hebben ondertekend die voldoet aan de AVG.",
        "Les informations que vous fournissez, y compris vos données personnelles, sont traitées par du personnel spécialement formé, qui y répond. Si nous faisons appel à des sous-traitants, vos données peuvent aussi leur être transmises, mais uniquement s'ils ont signé un contrat de traitement conforme au RGPD.",
        "The information you provide, including your personal data, will be further processed and answered exclusively by appropriately instructed staff. If we choose to employ subcontractors, your data may also be forwarded to them, but only if they have signed a GDPR compliant processing contract with us.",
      ],
      [
        "De persoonlijke informatie die u heeft verstrekt, wordt verwijderd zodra deze niet meer nodig is om uw verzoek te verwerken en er geen verdere wettelijke bewaarverplichtingen zijn.",
        "Les informations personnelles que vous avez fournies sont supprimées dès qu'elles ne sont plus nécessaires au traitement de votre demande et qu'il n'existe plus d'obligation légale de conservation.",
        "The personal information you have provided will be deleted when it is no longer required to process your request and there are no more legal retention requirements.",
      ],
      ["Alle andere verzamelde gegevens worden automatisch verwijderd.", "Toutes les autres données collectées sont supprimées automatiquement.", "All other collected data will be deleted automatically."],
    ],
  },
  { h: ["7. Uw rechten als gebruiker", "7. Vos droits en tant qu'utilisateur", "7. Your rights as a user"] },
  {
    h3: ["i. Annulering", "i. Retrait", "i. Cancellation"],
    p: [[
      "U heeft het recht om uw toestemming voor de opslag en verwerking van uw persoonlijke gegevens met onmiddellijke ingang in te trekken volgens artikel 7 van de AVG.",
      "Vous avez le droit de retirer, avec effet immédiat, votre consentement à la conservation et au traitement de vos données personnelles, conformément à l'article 7 du RGPD.",
      "You have the right pursuant to Art. 7 GDPR to revoke your consent to the storage and processing of your personal data with future effect.",
    ]],
  },
  {
    h3: ["ii. Informatie", "ii. Information", "ii. Information"],
    p: [[
      "Als gebruiker heeft u het recht om op verzoek gratis informatie te ontvangen over de persoonlijke gegevens die over u zijn opgeslagen volgens artikel 15 van de AVG.",
      "En tant qu'utilisateur, vous avez le droit de recevoir gratuitement, sur demande, des informations sur les données personnelles conservées à votre sujet, conformément à l'article 15 du RGPD.",
      "As a user, you have the right under Art. 15 GDPR to receive, upon request, free of charge information about personal data stored about you.",
    ]],
  },
  {
    h3: ["iii. Correctie", "iii. Rectification", "iii. Correction"],
    p: [[
      "Bovendien heeft u als gebruiker het recht om onjuiste gegevens die over u zijn opgeslagen, aan te vullen of te corrigeren volgens artikel 16 van de AVG.",
      "Vous avez en outre le droit de compléter ou de corriger les données inexactes conservées à votre sujet, conformément à l'article 16 du RGPD.",
      "Furthermore, as a user, you have the right under Art. 16 GDPR to complete or correct any incorrect data that has been stored about you.",
    ]],
  },
  {
    h3: ["iv. Verwijdering", "iv. Suppression", "iv. Deletion"],
    p: [[
      "Voor zover er geen wettelijke verplichting is om gegevens te bewaren, heeft u het recht om persoonlijke gegevens die over u zijn opgeslagen te laten verwijderen (“Recht om vergeten te worden”) volgens artikel 17 van de AVG.",
      "Dans la mesure où aucune obligation légale n'impose de conserver les données, vous avez le droit de faire supprimer les données personnelles conservées à votre sujet (« droit à l'oubli »), conformément à l'article 17 du RGPD.",
      "Insofar as there is no legal obligation to retain data, under Art. 17 GDPR you have the right to have personal data stored about you deleted (“Right to be forgotten”).",
    ]],
  },
  {
    h3: ["v. Blokkeren", "v. Limitation", "v. Blocking"],
    p: [[
      "Daarnaast heeft u volgens artikel 18 van de AVG het recht om de verwerking van persoonlijke gegevens die over u zijn opgeslagen te beperken.",
      "Conformément à l'article 18 du RGPD, vous avez aussi le droit de limiter le traitement des données personnelles conservées à votre sujet.",
      "Furthermore, you have the right according to Art. 18 GDPR to restrict the processing of personal data stored about you.",
    ]],
  },
  {
    h3: ["vi. Bezwaar", "vi. Opposition", "vi. Objection"],
    p: [[
      "Als gebruiker kunt u te allen tijde bezwaar maken tegen de toekomstige verwerking van uw gegevens volgens artikel 21 van de AVG.",
      "En tant qu'utilisateur, vous pouvez à tout moment vous opposer au traitement futur de vos données, conformément à l'article 21 du RGPD.",
      "As a user, you can object to the future processing of your data in accordance with Art. 21 GDPR at any time.",
    ]],
  },
  {
    h3: ["vii. Klachten", "vii. Réclamations", "vii. Complaints"],
    p: [[
      "Volgens artikel 77 van de AVG heeft u het recht om een klacht in te dienen bij een toezichthoudende autoriteit voor gegevensbescherming als uw persoonlijke informatie niet correct door ons is verwerkt.",
      "Conformément à l'article 77 du RGPD, vous avez le droit d'introduire une réclamation auprès d'une autorité de protection des données si nous n'avons pas traité correctement vos informations personnelles.",
      "According to Art.77 of the GDPR, you have the right to complain to a Data Protection Authority if your personal information has not been processed correctly by us.",
    ]],
  },
  {
    h3: ["viii. Contactpersoon", "viii. Personne de contact", "viii. Contact Person"],
    list: [["Jonathan Bossaer", "Jonathan Bossaer", "Jonathan Bossaer"], ...COMPANY, EMAIL, PHONE],
  },
];

// ---------------------------------------------------------------------------
// Terms and conditions (beam.be/algemene-voorwaarden, /en/terms-and-conditions)
// ---------------------------------------------------------------------------

const TERMS: Part[] = [
  {
    h: ["1. Definities", "1. Définitions", "1. Definitions"],
    p: [
      ["De volgende termen hebben de volgende betekenissen:", "Les termes suivants ont la signification suivante :", "The following terms shall have the following meanings:"],
      [
        "**BEAM Vitality Center**: de besloten vennootschap Vibrant Lifestyle Collective BV met BTW-nummer BE0805085449.",
        "**BEAM Vitality Center** : la société à responsabilité limitée Vibrant Lifestyle Collective BV, numéro de TVA BE0805085449.",
        "**BEAM Vitality Center**: the private company Vibrant Lifestyle Collective BV with VAT number BE0805085449.",
      ],
      [
        "**Klant**: elke natuurlijke persoon of rechtspersoon waarmee een overeenkomst is gesloten.",
        "**Client** : toute personne physique ou morale avec laquelle un contrat a été conclu.",
        "**Customer**: any natural person or legal entity with whom an agreement has been entered into.",
      ],
      [
        "**Producten/Diensten**: alle items die de Klant kan kopen bij BEAM Vitality Center, met name sessies in het Energy Enhancement System en producten ter plaatse of via de online shop.",
        "**Produits/Services** : tout ce que le Client peut acheter chez BEAM Vitality Center, notamment des séances dans l'Energy Enhancement System et des produits sur place ou dans la boutique en ligne.",
        "**Product/Service**: all items that the Customer can purchase from BEAM Vitality Center, especially sessions in the Energy Enhancement System and products on site or through the online shop.",
      ],
    ],
  },
  {
    h: ["2. Toepasselijkheid", "2. Champ d'application", "2. Applicability"],
    p: [
      [
        "Deze Algemene Voorwaarden zijn van toepassing op alle aanbiedingen, offertes, bestellingen en aankopen van Producten/Diensten tussen BEAM Vitality Center en de Klant.",
        "Les présentes Conditions générales s'appliquent à toutes les offres, devis, commandes et achats de Produits/Services entre BEAM Vitality Center et le Client.",
        "These General Conditions apply to all offers, quotations, orders, and purchases of Products/Services between BEAM Vitality Center and the Customer.",
      ],
      [
        "BEAM Vitality Center stelt deze Algemene Voorwaarden beschikbaar op haar website beam.be.",
        "BEAM Vitality Center met les présentes Conditions générales à disposition sur son site beam.be.",
        "BEAM Vitality Center makes these General Conditions available on its website beam.be.",
      ],
      ["De Klant erkent en aanvaardt deze Algemene Voorwaarden.", "Le Client reconnaît et accepte les présentes Conditions générales.", "The Customer acknowledges and accepts these General Conditions."],
      [
        "BEAM Vitality Center behoudt zich het recht voor om deze Algemene Voorwaarden op elk moment te wijzigen door een nieuwe versie te publiceren op de eerder genoemde website. Elke bestelling geplaatst door de Klant nadat BEAM Vitality Center deze nieuwe versie heeft gepubliceerd, impliceert de aanvaarding door de Klant van de laatst gepubliceerde versie.",
        "BEAM Vitality Center se réserve le droit de modifier à tout moment les présentes Conditions générales en publiant une nouvelle version sur le site précité. Toute commande passée par le Client après la publication de cette nouvelle version implique l'acceptation par le Client de la dernière version publiée.",
        "BEAM Vitality Center reserves the right to amend these General Conditions at any time by publishing a new version on the aforementioned website. Any order placed by the Customer after BEAM Vitality Center has published this new version implies the Customer’s acceptance of the latest published version.",
      ],
      [
        "Indien BEAM Vitality Center afwijkingen van deze Algemene Voorwaarden heeft toegestaan, hetzij expliciet, hetzij impliciet, voor een kortere of langere periode, heeft dit geen invloed op haar recht om te allen tijde strikte naleving van deze Algemene Voorwaarden te eisen.",
        "Si BEAM Vitality Center a autorisé, explicitement ou implicitement, des dérogations aux présentes Conditions générales pour une période plus ou moins longue, cela n'affecte pas son droit d'en exiger à tout moment le strict respect.",
        "If BEAM Vitality Center has allowed deviations from these General Conditions, whether explicitly or implicitly, for a short or longer period, this shall not affect its right to demand strict compliance with these General Conditions at any time.",
      ],
    ],
  },
  {
    h: ["3. Aanbiedingen en prijzen", "3. Offres et prix", "3. Offers and Prices"],
    p: [
      [
        "Indien een aanbieding of enig ander voorstel van BEAM Vitality Center een beperkte geldigheidsduur heeft of onderworpen is aan voorwaarden, zal dit expliciet worden vermeld.",
        "Si une offre ou toute autre proposition de BEAM Vitality Center a une durée de validité limitée ou est soumise à des conditions, cela est mentionné explicitement.",
        "If an offer or any other proposal from BEAM Vitality Center has a limited validity period or is subject to conditions, this will be explicitly mentioned.",
      ],
      [
        "Het aanbod of enig ander voorstel van BEAM Vitality Center bevat voldoende informatie om de Klant in staat te stellen de rechten en verplichtingen die ermee gepaard gaan, te begrijpen.",
        "L'offre ou toute autre proposition de BEAM Vitality Center contient suffisamment d'informations pour permettre au Client de comprendre les droits et obligations qui en découlent.",
        "The offer or any other proposal from BEAM Vitality Center contains sufficient information for the Customer to understand the rights and obligations associated with its acceptance.",
      ],
      [
        "Tenzij uitdrukkelijk anders vermeld, zijn de prijzen voor de Producten/Diensten die door BEAM Vitality Center worden gecommuniceerd en/of gepubliceerd altijd in euro (€) en inclusief btw. De reservering van een Dienst wordt gefactureerd tegen de prijzen en voorwaarden die van kracht zijn op het moment van de bestelling/reservering.",
        "Sauf mention contraire expresse, les prix des Produits/Services communiqués et/ou publiés par BEAM Vitality Center sont toujours en euros (€) et TVA comprise. La réservation d'un Service est facturée aux prix et conditions en vigueur au moment de la commande/réservation.",
        "Unless explicitly stated otherwise, the prices for the Products/Services communicated and/or published by BEAM Vitality Center are always in euros and inclusive of VAT. The reservation of a Service will be invoiced at the prices and conditions in force at the time of the order/reservation acceptance.",
      ],
      [
        "BEAM Vitality Center is niet gebonden aan prijsvermeldingen die overduidelijk onjuist zijn, zoals druk- of typefouten. De Klant kan geen rechten ontlenen aan onjuiste prijsinformatie.",
        "BEAM Vitality Center n'est pas lié par des indications de prix manifestement erronées, comme des fautes d'impression ou de frappe. Le Client ne peut tirer aucun droit d'informations de prix incorrectes.",
        "BEAM Vitality Center is not bound by price statements that are obviously incorrect, such as printing or typographical errors. The Customer cannot derive any rights from incorrect price information.",
      ],
      ["BEAM Vitality Center heeft het recht om de prijzen van de Producten/Diensten aan te passen.", "BEAM Vitality Center a le droit d'adapter les prix des Produits/Services.", "BEAM Vitality Center has the right to adjust the prices of the Products/Services."],
      ["De Klant kan geen speciale korting krijgen voor contante betaling.", "Le Client ne peut prétendre à une remise pour paiement en espèces.", "The Customer cannot claim a discount for cash payment."],
    ],
  },
  {
    h: ["4. Betaling", "4. Paiement", "4. Payment"],
    p: [
      [
        "De Klant is als enige verantwoordelijk voor de bestelling en betaling. Indien de bestelling door een derde partij wordt geplaatst, wordt deze geacht namens en voor rekening van de Klant te zijn gedaan.",
        "Le Client est seul responsable de la commande et du paiement. Si la commande est passée par un tiers, elle est réputée l'avoir été au nom et pour le compte du Client.",
        "The Customer is solely responsible for the order and payment. If the order is placed by a third party, it is deemed to have been done on behalf and for the account of the Customer.",
      ],
      [
        "De betaling door de Klant aan BEAM Vitality Center voor de aankoop van een of meer Producten/Diensten verloopt als volgt: bij online reservering kan de Klant ervoor kiezen om direct online te betalen of ter plaatse te betalen. Het totale bedrag dient door de Klant uiterlijk vlak voor aanvang van de afspraak te worden voldaan. Dit kan ter plaatse contant of vooraf online via verschillende elektronische betaalopties. Indien de Klant bij aankomst voor de sessie niet kan betalen, kan de toegang worden geweigerd.",
        "Le paiement par le Client à BEAM Vitality Center pour l'achat d'un ou de plusieurs Produits/Services se déroule comme suit : lors d'une réservation en ligne, le Client peut choisir de payer directement en ligne ou sur place. Le montant total est dû au plus tard juste avant le début du rendez-vous. Il peut être réglé sur place en espèces ou à l'avance en ligne par différents moyens de paiement électroniques. Si le Client ne peut pas payer à son arrivée pour la séance, l'accès peut lui être refusé.",
        "The payment by the Customer to BEAM Vitality Center for the purchase of one or more Products/Services is as follows: when making a reservation online, the Customer can choose to pay directly online or pay on-site. The total amount is due by the Customer no later than just before the start of the appointment. This can be paid on-site in cash or in advance online through multiple electronic payment options. If the Customer cannot pay upon arrival for the session, access may be denied.",
      ],
      [
        "Facturen kunnen op verzoek worden uitgegeven en zijn uiterlijk 14 kalenderdagen na de factuurdatum of op de dag van de activiteit (het vroegste van beide) betaalbaar. Enige vertraging in de betaling leidt automatisch en zonder kennisgeving tot een rente van 2% per maand voor de schuldenaar, verhoogd met een administratiekost van €20.",
        "Des factures peuvent être établies sur demande et sont payables au plus tard 14 jours calendrier après la date de facture ou le jour de l'activité (la première des deux échéances). Tout retard de paiement entraîne de plein droit et sans mise en demeure un intérêt de 2 % par mois à charge du débiteur, majoré de frais administratifs de 20 €.",
        "Invoices can be issued upon request and are payable no later than 14 calendar days after the invoice date or on the day of the activity (whichever is earlier). Any delay in payment will automatically and without notice entail an interest of 2% per month for the debtor, increased by an administrative cost of €20.",
      ],
    ],
  },
  {
    h: ["5. Annulering en wijziging van een reservering (annuleringsbeleid)", "5. Annulation et modification d'une réservation (politique d'annulation)", "5. Cancellation and modification of a reservation (cancellation policy)"],
    p: [
      [
        "Indien een annulering plaatsvindt (zowel door de Klant als door BEAM Vitality Center) eerder dan 1 dag (24 uur) voor aanvang van de sessie, zal een terugbetaling van 100% van het betaalde bedrag worden toegepast. De terugbetaling zal worden gedaan via dezelfde provider die voor de oorspronkelijke betaling is gebruikt, tenzij anders is overeengekomen met de Klant.",
        "En cas d'annulation (par le Client ou par BEAM Vitality Center) plus d'un jour (24 heures) avant le début de la séance, 100 % du montant payé est remboursé. Le remboursement est effectué par le même prestataire que celui du paiement initial, sauf accord contraire avec le Client.",
        "If a cancellation occurs (both by the Customer and BEAM Vitality Center) earlier than 1 day (24 hours) before the start of the session, a refund of 100% of the amount paid will be applied. The refund will be made via the same provider used for the original payment, unless otherwise agreed with the Customer.",
      ],
      [
        "Een annulering binnen 24 uur voor aanvang van de sessie resulteert in een terugbetaling van slechts 50% van het betaalde bedrag. De terugbetaling zal worden gedaan via dezelfde provider die voor de oorspronkelijke betaling is gebruikt, tenzij anders is overeengekomen met de Klant. Als het verschuldigde bedrag voor de reservering nog niet is betaald, zijn dezelfde regels van toepassing: het bedrag moet dienovereenkomstig worden betaald.",
        "Une annulation dans les 24 heures précédant le début de la séance ne donne lieu qu'à un remboursement de 50 % du montant payé. Le remboursement est effectué par le même prestataire que celui du paiement initial, sauf accord contraire avec le Client. Si le montant dû pour la réservation n'a pas encore été payé, les mêmes règles s'appliquent : le montant doit être payé en conséquence.",
        "A cancellation within 24 hours before the start of the session will result in a refund of only 50% of the amount paid. The refund will be made via the same provider used for the original payment, unless otherwise agreed with the Customer. If the amount due for the reservation has not yet been paid, the same rules apply: the amount must be paid accordingly.",
      ],
      [
        "Als BEAM Vitality Center om welke reden dan ook uw reservering annuleert, heeft u recht op een volledige terugbetaling van het reeds betaalde bedrag of kunt u kiezen voor een gratis herschikking. U kunt geen vergoeding eisen voor eventuele kosten die u maakt (bijvoorbeeld reiskosten) als gevolg van de annulering door BEAM Vitality Center.",
        "Si BEAM Vitality Center annule votre réservation pour quelque raison que ce soit, vous avez droit au remboursement intégral du montant déjà payé ou vous pouvez opter pour un report gratuit. Vous ne pouvez pas réclamer d'indemnité pour les frais que vous auriez engagés (par exemple des frais de déplacement) à la suite de l'annulation par BEAM Vitality Center.",
        "If BEAM Vitality Center cancels your booking for any reason, you are entitled to a full refund of the amount already paid or you may opt for a free rescheduling. You cannot claim compensation for any expenses you incur (e.g. travel expenses) as a result of BEAM Vitality Center’s cancellation.",
      ],
      [
        "Indien u uw reservering wilt wijzigen (tijd, datum, aantal personen), kunt u dit kosteloos doen tot 1 dag (24 uur) voor aanvang van de boeking. Eventuele wijzigingen zijn pas definitief nadat u schriftelijke bevestiging van ons heeft ontvangen. Wijzigingen zijn afhankelijk van beschikbaarheid en kunnen online worden aangebracht.",
        "Si vous souhaitez modifier votre réservation (heure, date, nombre de personnes), vous pouvez le faire gratuitement jusqu'à un jour (24 heures) avant le début de la réservation. Les modifications ne sont définitives qu'après réception de notre confirmation écrite. Elles dépendent des disponibilités et peuvent être effectuées en ligne.",
        "If you wish to change your booking (time, date, number of people), you can do so free of charge up to 1 day (24 hours) before the start of the booking. Any changes are only final after you have received written confirmation from us. Changes are subject to availability and can be made online.",
      ],
      [
        "Indien u uw reservering binnen 24 uur voor aanvang van uw reservering wilt wijzigen, dient u dit telefonisch te doen via het nummer vermeld op beam.be/contact. Er wordt een administratieve vergoeding van €20 in rekening gebracht. Wijzigingen zijn afhankelijk van beschikbaarheid.",
        "Si vous souhaitez modifier votre réservation dans les 24 heures précédant son début, vous devez le faire par téléphone, au numéro indiqué sur beam.be/fr/contact. Des frais administratifs de 20 € sont facturés. Les modifications dépendent des disponibilités.",
        "If you wish to change your booking within 24 hours before the start of your reservation, you must do so by telephone via the number listed on beam.be/en/contact. An administrative fee of €20 will be charged. Changes are subject to availability.",
      ],
    ],
  },
  {
    h: ["6. Geldigheid en gebruik van pakketten", "6. Validité et utilisation des forfaits", "6. Validity and use of packages"],
    p: [
      [
        "Aangekochte pakketten zijn geldig gedurende achttien (18) maanden vanaf de aankoopdatum en kunnen tijdens die periode door maximaal vijf (5) personen worden gebruikt. Eenmaal aangekocht is een pakket definitief en kan het niet worden terugbetaald.",
        "Les forfaits achetés sont valables dix-huit (18) mois à compter de la date d'achat et peuvent être utilisés par cinq (5) personnes au maximum pendant cette période. Une fois acheté, un forfait est définitif et non remboursable.",
        "Purchased packages are valid for eighteen (18) months from the date of purchase and may be used by up to five (5) people during that period. Once purchased, a package is final and non-refundable.",
      ],
      [
        "In uitzonderlijke omstandigheden, zoals het overlijden van de pakkethouder, voorziet BEAM in de volgende regeling. In eerste instantie wordt de mogelijkheid geboden om het resterende saldo van het pakket over te dragen aan familieleden of naasten, zodat zij het pakket kunnen opgebruiken binnen de oorspronkelijke geldigheidstermijn. Indien de familie of naasten hier geen gebruik van wensen te maken, kan een gedeeltelijke terugbetaling worden aangevraagd. In dat geval behoudt BEAM Vitality Center dertig procent (30%) van de resterende pakketwaarde ter dekking van administratieve en operationele kosten, en wordt zeventig procent (70%) van de resterende pakketwaarde terugbetaald aan de nalatenschap of de aangewezen persoon.",
        "Dans des circonstances exceptionnelles, comme le décès du titulaire du forfait, BEAM prévoit le règlement suivant. Dans un premier temps, le solde restant du forfait peut être transféré à des membres de la famille ou à des proches, afin qu'ils puissent l'utiliser pendant la durée de validité initiale. Si la famille ou les proches ne souhaitent pas en faire usage, un remboursement partiel peut être demandé. Dans ce cas, BEAM Vitality Center conserve trente pour cent (30 %) de la valeur restante du forfait pour couvrir les frais administratifs et opérationnels, et septante pour cent (70 %) de la valeur restante sont remboursés à la succession ou à la personne désignée.",
        "In exceptional circumstances, such as the death of the package holder, BEAM provides for the following arrangement. First, the option is offered to transfer the remaining balance of the package to family members or close relatives, so that they may use up the package within the original validity period. If the family or close relatives do not wish to make use of this option, a partial refund may be requested. In that case, BEAM Vitality Center will retain thirty percent (30%) of the remaining package value to cover administrative and operational costs, and seventy percent (70%) of the remaining package value will be refunded to the estate or the designated person.",
      ],
    ],
  },
  {
    h: ["7. Regelingen tijdens uw bezoek (huisregels)", "7. Dispositions pendant votre visite (règlement intérieur)", "7. Arrangements during your visit (house rules)"],
    p: [
      [
        "BEAM Vitality Center houdt zich aan een vast schema. Als u later aankomt dan de afgesproken tijd, kunt u nog steeds deelnemen aan de sessie, maar de sessie eindigt niet op een later tijdstip. De duur van uw verblijf wordt dienovereenkomstig verkort. In dit geval is er geen recht op (gedeeltelijke) restitutie, in welke vorm dan ook.",
        "BEAM Vitality Center respecte un horaire fixe. Si vous arrivez après l'heure convenue, vous pouvez toujours participer à la séance, mais celle-ci ne se terminera pas plus tard. La durée de votre séjour est réduite en conséquence. Dans ce cas, il n'y a aucun droit à un remboursement (partiel), sous quelque forme que ce soit.",
        "BEAM Vitality Center adheres to a fixed schedule. If you arrive later than the agreed time, you can still participate in the session, but the session will not end at a later time. The duration of your stay will be shortened accordingly. In this case, there is no right to (partial) refund, in any form.",
      ],
      [
        "Tijdens uw sessie dient u gebruik te maken van onze ligstoelen. Dekens en kussens worden in onze ruimte verstrekt.",
        "Pendant votre séance, vous utilisez nos fauteuils inclinables. Des couvertures et des coussins sont fournis dans notre espace.",
        "During your session, you should use our reclining chairs. Blankets and cushions are provided in our space.",
      ],
      [
        "Eten in de ruimte is niet toegestaan, maar u kunt een snack nuttigen in het daarvoor bestemde ontvangstgedeelte.",
        "Il n'est pas permis de manger dans l'espace, mais vous pouvez prendre un en-cas dans la zone d'accueil prévue à cet effet.",
        "Eating in the space is not allowed, but you can have a snack in the designated reception area.",
      ],
      ["Drinkwater is beschikbaar in de ruimte en het gebruik ervan is kosteloos.", "De l'eau potable est disponible gratuitement dans l'espace.", "Drinking water is available in the space, and its use is free of charge."],
      ["U mag de ruimte verlaten tijdens de sessie om naar het toilet te gaan.", "Vous pouvez quitter l'espace pendant la séance pour aller aux toilettes.", "You are allowed to leave the space during the session to use the restroom."],
      [
        "Het gebruik van mobiele telefoons of iPads is toegestaan, zolang ze geen geluid produceren. Wij raden aan uw telefoon buiten of in uw tas te laten. Als u het toch wilt meenemen, vragen wij u deze in de vliegtuigstand te zetten.",
        "L'utilisation de téléphones portables ou d'iPad est autorisée, tant qu'ils n'émettent aucun son. Nous vous conseillons de laisser votre téléphone à l'extérieur ou dans votre sac. Si vous souhaitez tout de même le prendre avec vous, nous vous demandons de le mettre en mode avion.",
        "The use of mobile phones or iPads is allowed, as long as they do not produce any sounds. We recommend leaving your phone outside or in your bag. If you still wish to take it with you, we will ask you to put it on airplane mode.",
      ],
      [
        "Wij verzoeken u om niet te praten of te fluisteren in de ruimte. Probeer te allen tijde zo stil mogelijk te zijn om anderen niet te storen en hen de kans te geven te ontspannen.",
        "Nous vous demandons de ne pas parler ni chuchoter dans l'espace. Soyez à tout moment aussi silencieux que possible afin de ne pas déranger les autres et de leur permettre de se détendre.",
        "We ask you not to talk or whisper in the space. Please try to be as quiet as possible at all times to avoid disturbing others and give them the chance to relax.",
      ],
      [
        "Het EE-systeem mag onder geen enkele omstandigheid worden aangeraakt. De installatie is zorgvuldig afgesteld om een optimale ervaring te bieden. Niet-naleving van deze regel kan resulteren in ontzegging van toegang tot de sessie.",
        "L'EESystem ne peut en aucun cas être touché. L'installation est soigneusement réglée pour offrir une expérience optimale. Le non-respect de cette règle peut entraîner le refus de l'accès à la séance.",
        "The EESystem must not be touched under any circumstances. The installation is carefully aligned to provide an optimal experience. Failure to comply with this rule may result in your access to the session being denied.",
      ],
      [
        "BEAM Vitality Center is toegankelijk voor standaard rolstoelen. Als u een sessie bij ons boekt en met een rolstoel arriveert, laat het ons dan vooraf weten via welcome@beam.be. We willen graag weten welke afmetingen en eventuele aanvullende hulp u nodig heeft om u zo goed mogelijk te helpen. U mag de sessie bijwonen in uw eigen rolstoel.",
        "BEAM Vitality Center est accessible aux fauteuils roulants standard. Si vous réservez une séance et venez en fauteuil roulant, prévenez-nous à l'avance à l'adresse welcome@beam.be. Indiquez-nous les dimensions et l'aide supplémentaire éventuelle dont vous avez besoin, afin que nous puissions vous aider au mieux. Vous pouvez suivre la séance dans votre propre fauteuil roulant.",
        "BEAM Vitality Center is accessible for standard wheelchairs. If you book a session with us and arrive with a wheelchair, please inform us in advance via welcome@beam.be. We would like to know any dimensions and additional assistance you may need to help you as best as possible. You are allowed to attend the session in your own wheelchair.",
      ],
      [
        "U kunt uw voertuig parkeren op de aangewezen parkeerplaats waarvoor u bij aankomst aanwijzingen zult ontvangen. Als alles vol is, kunt u langs de straat parkeren.",
        "Vous pouvez garer votre véhicule sur le parking prévu, qui vous sera indiqué à votre arrivée. Si tout est complet, vous pouvez vous garer dans la rue.",
        "You can park your vehicle in the designated parking area which you will receive due direction to on arrival. If everything is full, you can park along the street.",
      ],
    ],
  },
  {
    h: ["8. Aansprakelijkheid", "8. Responsabilité", "8. Liability"],
    p: [
      [
        "BEAM Vitality Center verstrekt geen medisch advies, stelt geen diagnoses en onze sessies mogen niet worden beschouwd als medische behandeling. Voor medisch advies dient u contact op te nemen met uw arts of een andere professionele zorgverlener. Klanten wordt geadviseerd om medische vragen, klachten of symptomen tijdig voor te leggen aan de behandelend arts of andere professionele zorgverlener om professioneel onderzoek, diagnose en mogelijk medische zorg te ontvangen.",
        "BEAM Vitality Center ne donne pas d'avis médical, ne pose pas de diagnostic et ses séances ne peuvent être considérées comme un traitement médical. Pour un avis médical, adressez-vous à votre médecin ou à un autre professionnel de la santé. Il est conseillé aux clients de soumettre à temps leurs questions, plaintes ou symptômes médicaux à leur médecin traitant ou à un autre professionnel de la santé, afin de bénéficier d'un examen professionnel, d'un diagnostic et éventuellement de soins médicaux.",
        "BEAM Vitality Center does not provide medical advice, make diagnoses, and our sessions may not be considered as medical treatment. For medical advice, contact your doctor or another professional healthcare provider. Customers are advised to timely present medical questions, complaints, or symptoms to the treating physician or other healthcare professional in order to receive professional examination, diagnosis, and possibly medical care.",
      ],
      [
        "Klanten wordt geadviseerd om professionele zorg nooit uit te stellen of medisch advies te negeren dat al is verkregen op basis van de informatie op onze website.",
        "Il est conseillé aux clients de ne jamais reporter des soins professionnels ni ignorer un avis médical déjà obtenu sur la base des informations de notre site.",
        "Customers are advised never to postpone seeking professional care or disregard medical advice already obtained based on the information on our website.",
      ],
      [
        "BEAM Vitality Center kan niet aansprakelijk worden gesteld voor schade aan personen, goederen (inclusief de Producten), dieren, diensten, enz., die direct of indirect het gevolg zijn van onze Producten/Diensten, behalve in gevallen van fraude of bedrog.",
        "BEAM Vitality Center ne peut être tenu responsable des dommages causés aux personnes, aux biens (y compris les Produits), aux animaux, aux services, etc. qui résulteraient directement ou indirectement de nos Produits/Services, sauf en cas de fraude ou de tromperie.",
        "BEAM Vitality Center cannot be held liable for damage to persons, goods (including the Products), animals, services, etc., that would directly or indirectly result from our Products/Services, except in cases of fraud or deception.",
      ],
    ],
  },
  {
    h: ["9. Privacy", "9. Vie privée", "9. Privacy"],
    p: [
      [
        "Persoonlijke gegevens die BEAM Vitality Center verzamelt, worden alleen gebruikt voor het doel dat duidelijk is beschreven in de software of om contact met u op te nemen om de best mogelijke service te bieden. Wij verstrekken of verkopen deze informatie niet aan derden. U heeft het recht om toegang te krijgen tot, wijzigen of verwijderen van deze gegevens.",
        "Les données personnelles collectées par BEAM Vitality Center ne sont utilisées que pour la finalité clairement décrite dans le logiciel ou pour vous contacter afin d'offrir le meilleur service possible. Nous ne communiquons ni ne vendons ces informations à des tiers. Vous avez le droit de consulter, de modifier ou de faire supprimer ces données.",
        "Personal data that BEAM Vitality Center collects will only be used for the purpose clearly described in the software or to contact you to provide the best possible service. We do not disclose or sell this information to third parties. You have the right to access, modify, or delete this data.",
      ],
      ["Uw gegevens worden alleen digitaal bewaard.", "Vos données sont conservées uniquement sous forme numérique.", "Your data will only be stored digitally."],
    ],
  },
  {
    h: ["10. Toepasselijk recht en jurisdictie", "10. Droit applicable et juridiction", "10. Applicable law and jurisdiction"],
    p: [[
      "De contractuele relatie tussen BEAM Vitality Center en de Klant wordt uitsluitend beheerst door het Belgische recht. Elk geschil valt onder de exclusieve bevoegdheid van de Nederlandstalige rechtbanken van het gerechtelijk arrondissement Gent.",
      "La relation contractuelle entre BEAM Vitality Center et le Client est régie exclusivement par le droit belge. Tout litige relève de la compétence exclusive des tribunaux néerlandophones de l'arrondissement judiciaire de Gand.",
      "The contractual relationship between BEAM Vitality Center and the Customer is exclusively governed by Belgian law. Any dispute falls under the exclusive jurisdiction of the Dutch-speaking Courts of the judicial district of Ghent.",
    ]],
  },
  {
    h: ["11. Gezondheidsverklaring", "11. Déclaration de santé", "11. Health self-declaration"],
    p: [[
      "Ik heb geen medische reden om niet aan een sessie deel te nemen of de faciliteiten niet te gebruiken, of ik heb het aan mijn arts gevraagd.",
      "Je n'ai aucune raison médicale de ne pas participer à une séance ou de ne pas utiliser les installations, ou j'ai consulté mon médecin.",
      "I have no medical reason not to take part in a session or use the facilities, or I asked my doctor.",
    ]],
  },
  {
    h: ["12. Geen herroepingsrecht voor boekingen op een datum", "12. Pas de droit de rétractation pour les réservations datées", "12. No right of withdrawal for date-specific bookings"],
    p: [[
      "Voor vrijetijdsdiensten op een vaste datum geldt geen herroepingsrecht (Wetboek van economisch recht, art. VI.53, 12°). Voor aankopen zonder datum geldt een herroepingstermijn van 14 dagen.",
      "Les services de loisirs à une date déterminée ne bénéficient pas du droit de rétractation (Code de droit économique, art. VI.53, 12°). Les achats sans date bénéficient d'un délai de rétractation de 14 jours.",
      "Leisure services on a fixed date have no right of withdrawal (Belgian Code of Economic Law, art. VI.53, 12°). Purchases without a date have a 14-day withdrawal period.",
    ]],
  },
  {
    h: ["13. Voorwaarden lidmaatschap", "13. Conditions d'abonnement", "13. Membership conditions"],
    p: [[
      "De membershipkaart is strikt persoonlijk en dient als sleutel voor alle voordelen voor members. De kaart is één jaar geldig vanaf de activatiedatum en kan verlengd worden indien u dit wenst. Voor uitzonderlijke events wordt de geldende korting altijd vooraf meegedeeld.",
      "La carte de membre est strictement personnelle et donne accès à tous les avantages réservés aux membres. Elle est valable un an à compter de la date d'activation et peut être prolongée si vous le souhaitez. Pour les événements exceptionnels, la remise applicable est toujours communiquée à l'avance.",
      "The membership card is strictly personal and gives access to all member benefits. The card is valid for one year from the activation date and can be renewed if you wish. For exceptional events, the applicable discount is always announced in advance.",
    ]],
  },
];

// ---------------------------------------------------------------------------
// Disclaimer (beam.be/disclaimer, /en/disclaimer)
// ---------------------------------------------------------------------------

const DISCLAIMER: Part[] = [{
  h: ["Belangrijke mededeling", "Avis important", "Important Notice"],
  p: [
    [
      "De informatie op deze website is uitsluitend bedoeld voor informatieve en educatieve doeleinden. Ze is niet bedoeld als medisch advies en mag niet worden opgevat als vervanging voor een consult bij gekwalificeerde zorgverleners.",
      "Les informations de ce site sont fournies uniquement à des fins informatives et éducatives. Elles ne constituent pas un avis médical et ne peuvent être considérées comme un substitut à une consultation auprès de professionnels de la santé qualifiés.",
      "The information provided on this website is for informational and educational purposes only. It is not intended as medical advice and should not be interpreted as a substitute for consultation with qualified healthcare professionals.",
    ],
    [
      "**BEAM Vitality Center** en het Energy Enhancement System™ stellen geen diagnoses, behandelen, genezen of voorkomen geen medische aandoeningen. Onze diensten zijn geen vervanging voor conventionele medische zorg of spoedeisende hulp.",
      "**BEAM Vitality Center** et l'Energy Enhancement System™ ne diagnostiquent, ne traitent, ne guérissent ni ne préviennent aucune affection médicale. Nos services ne remplacent pas les soins médicaux conventionnels ni l'aide d'urgence.",
      "**BEAM Vitality Center** and the Energy Enhancement System™ do not diagnose, treat, cure, or prevent any medical condition. Our services are not a replacement for conventional medical care or emergency intervention.",
    ],
    [
      "**BEAM Vitality Center** biedt uitsluitend omgevings- en ervaringsgerichte diensten aan.",
      "**BEAM Vitality Center** propose uniquement des services axés sur l'environnement et l'expérience.",
      "**BEAM Vitality Center** provides environmental and experiential services only.",
    ],
    [
      "Individuele ervaringen kunnen variëren. Wij garanderen geen specifieke resultaten. Het gebruik van het Energy Enhancement System™ en deelname aan sessies bij BEAM zijn vrijwillig en vinden plaats naar eigen inzicht.",
      "Les expériences individuelles peuvent varier. Nous ne garantissons aucun résultat spécifique. L'utilisation de l'Energy Enhancement System™ et la participation aux séances chez BEAM sont volontaires et relèvent de votre propre appréciation.",
      "Individual experiences may vary. We do not guarantee specific outcomes. The use of the Energy Enhancement System™ and participation in sessions at BEAM are voluntary and undertaken at your own discretion.",
    ],
    [
      "Als je een medische aandoening hebt, onder behandeling bent of gezondheidsproblemen hebt, word je geadviseerd om je arts of zorgverlener te raadplegen voordat je aan een sessie deelneemt.",
      "Si vous souffrez d'une affection médicale, suivez un traitement ou avez des problèmes de santé, il vous est conseillé de consulter votre médecin ou votre prestataire de soins avant de participer à une séance.",
      "If you have a medical condition, are undergoing treatment, or have health concerns, you are advised to consult with your physician or healthcare provider before participating in any session.",
    ],
    [
      "Door deze website te gebruiken en gebruik te maken van de diensten van **BEAM Vitality Center**, erken je dat je zelf verantwoordelijk bent voor jouw beslissingen met betrekking tot je gezondheid en ga je ermee akkoord dat **BEAM Vitality Center** geen aansprakelijkheid aanvaardt voor individuele resultaten.",
      "En utilisant ce site et les services de **BEAM Vitality Center**, vous reconnaissez être responsable de vos propres décisions concernant votre santé et vous acceptez que **BEAM Vitality Center** décline toute responsabilité quant aux résultats individuels.",
      "By using this website and engaging in services at **BEAM Vitality Center**, you acknowledge personal responsibility for your health decisions and agree that **BEAM Vitality Center** assumes no liability for individual outcomes.",
    ],
  ],
}];

export const PAGES: Record<string, PageModule> = {
  privacy: { build: (i, c) => [rt(i, c, "text", PRIVACY), legalMeta(c)] },
  terms: { build: (i, c) => [rt(i, c, "text", TERMS), legalMeta(c)] },
  disclaimer: {
    build: (i, c) => [rt(i, c, "text", DISCLAIMER)],
    meta: {
      slug: "disclaimer",
      // Not `legal`: that kind needs one of the fixed legal keys, and nobody has to accept this text.
      kind: "standard",
      title: ["Disclaimer", "Avertissement", "Disclaimer"],
      path: ["disclaimer", "avertissement", "disclaimer"],
      description: [
        "De informatie op de website van BEAM Vitality Center is geen medisch advies. Lees wat onze sessies en het Energy Enhancement System wel en niet zijn.",
        "Les informations du site de BEAM Vitality Center ne constituent pas un avis médical. Découvrez ce que sont, et ne sont pas, nos séances.",
        "The information on the BEAM Vitality Center website is not medical advice. Read what our sessions and the Energy Enhancement System are and are not.",
      ],
    },
  },
};
