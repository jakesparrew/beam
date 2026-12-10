import { describe, expect, it } from "vitest";
import { RegistrationQuestionsSchema, checkRegistrationAnswers } from "./event-registration";

const questions = RegistrationQuestionsSchema.parse([
  { key: "company", label: { "nl-BE": "Bedrijf" }, kind: "text" },
  { key: "lunch", label: { "nl-BE": "Lunch?" }, kind: "choice", options: ["Ja", "Nee"], required: true },
]);

describe("registration questions", () => {
  it("keeps answers to asked questions only and names what is missing", () => {
    expect(checkRegistrationAnswers(questions, { company: " BEAM ", lunch: "Misschien", other: "x" })).toEqual({ answers: { company: "BEAM" }, missing: ["lunch"] });
    expect(checkRegistrationAnswers(questions, { lunch: "Ja" })).toEqual({ answers: { lunch: "Ja" }, missing: [] });
  });

  it("refuses a choice without options and two questions with one key", () => {
    const q = { key: "a", label: { "nl-BE": "A" } };
    expect(RegistrationQuestionsSchema.safeParse([{ ...q, kind: "choice", options: ["x"] }]).success).toBe(false);
    expect(RegistrationQuestionsSchema.safeParse([{ ...q, kind: "text" }, { ...q, kind: "text" }]).success).toBe(false);
  });
});
