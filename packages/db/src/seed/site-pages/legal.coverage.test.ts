/**
 * The legal pages, the partners page and the EEQube page keep every line of their beam.be pages
 * (docs/research/beam-be/). The differences listed here are deliberate. A failure names the
 * missing lines.
 */
import { describe, expect, it } from "vitest";
import { missingLines, sourceLines, type CoverageOptions } from "../site-coverage";

/** Address blocks: the old pages broke one address over several lines, the page shows one line. */
const address = (country: string): [RegExp, string][] => [[/Xavier de Cocklaan, 70, bus 7 9831/g, "Xavier de Cocklaan, 70, bus 7, 9831"], [new RegExp(`^Sint-Martens-Latem, ${country}`, "gm"), `Sint-Martens-Latem, ${country}`]];

const CASES: [file: string, slug: string, i: 0 | 2, opts: CoverageOptions][] = [
  ["partners.md", "partners", 0, { corrected: [[/bevelen wij dit uitzonderlijke/, "bevelen wij deze uitzonderlijke"]] }],
  ["en-partners.md", "partners", 2, {}],
  ["disclaimer.md", "disclaimer", 0, { skip: ["Disclaimer"] }],
  ["en-disclaimer.md", "disclaimer", 2, { skip: ["Disclaimer"] }],
  ["privacybeleid.md", "privacy", 0, {
    skip: ["Privacybeleid", "Laatst bijgewerkt op 20 december 2024"],
    corrected: [
      ...address("België"),
      [/kan uw gegevens ook aan hen/, "kunnen uw gegevens ook aan hen"],
      // The new site runs in Frankfurt.
      [/worden alleen opgeslagen en verwerkt binnen de EU/, "worden opgeslagen binnen de EU"],
      [/De server van deze website bevindt zich voornamelijk in Denemarken.*/, "De server en de databank van deze website bevinden zich in Frankfurt, Duitsland."],
    ],
  }],
  ["en-privacy-policy.md", "privacy", 2, {
    skip: ["Privacy policy", "Updated 20 December 2024"],
    corrected: [
      ...address("Belgium"),
      [/website providet/, "website provider"],
      [/deleted if when/, "deleted when"],
      [/will only be stored and processed within the EU/, "will be stored within the EU"],
      [/This website’s server is located primarily in Denmark.*/, "This website’s server and database are located in Frankfurt, Germany."],
    ],
  }],
  ["algemene-voorwaarden.md", "terms", 0, {
    skip: ["Algemene Voorwaarden", "Laatst bijgewerkt op 20 mei 2024"],
    corrected: [[/BEAM Health Vitality/, "BEAM Vitality Center"], [/nadat BEAM Vitality deze/, "nadat BEAM Vitality Center deze"], [/www\.beam\.be/g, "beam.be"]],
  }],
  ["en-terms-and-conditions.md", "terms", 2, {
    skip: ["Terms and conditions", "Updated 20th May 2024"],
    corrected: [
      [/www\.beam\.be/g, "beam.be"],
      // The Dutch text says 14 days and names the shop.
      [/21 calendar days/, "14 calendar days"],
      [/Vitality Centre\)/, "Vitality Center)"],
      [/unlawful price information/, "incorrect price information"],
      [/Drink water/, "Drinking water"],
      [/Center s accessible/, "Center is accessible"],
      [/Center annot/, "Center cannot"],
    ],
  }],
  ["eeqube.md", "eeqube", 0, {
    // The buttons: the page has its own.
    skip: ["Ontdek de huurmogelijkheden", "Praktische informatie", "Ontdek de huurformules", "Vraag een zakelijk voorstel aan", "Your energy. Your life."],
  }],
];

describe("legal, partners and EEQube pages keep the text of beam.be", () => {
  it.each(CASES)("%s: no line is missing", (file, slug, i, opts) => {
    expect(sourceLines(file, opts).length).toBeGreaterThan(3);
    expect(missingLines(file, [slug], i, opts)).toEqual([]);
  });
});
