import { FILL_REASONS } from "../dashboard/fill-session";
import type { FillSessionLabels } from "./FillSessionButton";

const K = "ops.dashboard.daily";

/** The texts of `FillSessionButton`; `errors` are the per-code messages of `platform.errors.*`. */
export function fillSessionLabels(tr: (key: string, params?: Record<string, string | number>) => string, errors: Record<string, string>): FillSessionLabels {
  return {
    mail: tr(`${K}.fill_mail`),
    counting: tr(`${K}.fill_counting`),
    total: tr(`${K}.fill_total`),
    reasons: Object.fromEntries(FILL_REASONS.map((r) => [r, tr(`${K}.fill_reason_${r}`)])) as FillSessionLabels["reasons"],
    consentNote: tr(`${K}.fill_consent_note`),
    none: tr(`${K}.fill_none`),
    create: tr(`${K}.fill_create`),
    cancel: tr(`${K}.fill_cancel`),
    error: tr("platform.errors.internal", { requestId: "-" }),
    errors: { ...errors, validation: tr(`${K}.fill_not_possible`) },
  };
}
