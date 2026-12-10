/**
 * Questions an event asks once per ticket at registration (docs/plan/07-events-webinars.md 4.2).
 * Staff write at most six; the answers sit on the booking by question key. Questions are for
 * practical things (company, what you hope to learn): health questions belong in a form.
 */
import { z } from "zod";

export const MAX_REGISTRATION_QUESTIONS = 6;

const text = (max: number) => z.string().trim().max(max);
const LocalizedQuestion = z.object({ "nl-BE": text(200).min(1), "fr-BE": text(200).optional(), en: text(200).optional() });

export const RegistrationQuestionSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9_]{1,40}$/),
    label: LocalizedQuestion,
    kind: z.enum(["text", "choice"]),
    /** `choice` only: what the guest picks from, the same words in every language. */
    options: z.array(text(80).min(1)).max(12).default([]),
    required: z.boolean().default(false),
  })
  .refine((q) => q.kind === "text" || q.options.length >= 2, { message: "options_required", path: ["options"] });
export type RegistrationQuestion = z.output<typeof RegistrationQuestionSchema>;

export const RegistrationQuestionsSchema = z
  .array(RegistrationQuestionSchema)
  .max(MAX_REGISTRATION_QUESTIONS)
  .refine((qs) => new Set(qs.map((q) => q.key)).size === qs.length, { message: "duplicate_key" });

/** What a guest sends back: question key to answer. */
export const RegistrationAnswersSchema = z.record(z.string().regex(/^[a-z0-9_]{1,40}$/), text(500));
export type RegistrationAnswers = z.output<typeof RegistrationAnswersSchema>;

/**
 * Keeps only answers to questions the event asks (a choice must be one of its options) and names
 * the required questions left open.
 */
export function checkRegistrationAnswers(questions: readonly RegistrationQuestion[], given: RegistrationAnswers): { answers: RegistrationAnswers; missing: string[] } {
  const answers: RegistrationAnswers = {};
  const missing: string[] = [];
  for (const q of questions) {
    const value = given[q.key]?.trim() ?? "";
    if (value && (q.kind === "text" || q.options.includes(value))) answers[q.key] = value;
    else if (q.required) missing.push(q.key);
  }
  return { answers, missing };
}
