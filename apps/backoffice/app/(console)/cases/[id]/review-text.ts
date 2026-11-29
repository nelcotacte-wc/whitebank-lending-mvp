import {
  type DecisionGrade,
  type RecommendDecision,
  type RecommendedTermsView,
  type RecommendationView,
} from '@whitebank-lending-mvp/core/api';
import { pesos } from '@whitebank-lending-mvp/ui';

// The sentences of the review panels, built from decimal strings with the shared pesos (never a
// number), so the same terms read the same way on the page and in a confirmation.

export const RECOMMEND_DECISION_LABELS: Readonly<Record<RecommendDecision, string>> = {
  approve: 'Approve',
  counter_offer: 'Counter-offer',
  decline: 'Decline',
};

/**
 * What the recommendation form says on a field that is missing, in this console's words. The API's own refusal
 * keeps REVIEW_MESSAGES.overrideReasonRequired; the form explains that once, above the fields.
 */
export const OVERRIDE_FIELD_MESSAGES = {
  reasonCode: 'Choose a reason.',
  note: 'Enter a note.',
} as const;

/** "₱120,000.00 over 36 months". */
export function termsText(amount: string, tenorMonths: number): string {
  return `${pesos(amount)} over ${tenorMonths} months`;
}

/** The automated recommendation's terms, or why there are none. */
export function automatedTermsText(terms: RecommendedTermsView | null): string {
  return terms !== null && terms.amount !== null ? termsText(terms.amount, terms.tenorMonths) : 'no recommended terms';
}

/** "Counter-offer ₱120,000.00 over 36 months", "Approve ₱480,000.00 over 36 months" or "Decline". */
export function recommendationText(recommendation: Pick<RecommendationView, 'decision' | 'amount' | 'tenorMonths'>): string {
  const label = RECOMMEND_DECISION_LABELS[recommendation.decision];
  return recommendation.amount !== null && recommendation.tenorMonths !== null
    ? `${label} ${termsText(recommendation.amount, recommendation.tenorMonths)}`
    : label;
}

/** "Differs from the automated recommendation (₱160,000.00 over 24 months)". */
export function differsText(automated: RecommendedTermsView | null): string {
  return `Differs from the automated recommendation (${automatedTermsText(automated)})`;
}

/** "up to ₱250,000.00 for grades A, B, C": an approver's authority. */
export function authorityText(maxAmount: string, grades: readonly string[]): string {
  return `up to ${pesos(maxAmount)} for grades ${grades.join(', ')}`;
}

/** A rate in percent a month as it is read aloud: "1.6000" is "1.6%". Text only, so no digit is rounded. */
export function rateText(percentPerMonth: string): string {
  const trimmed = percentPerMonth.includes('.') ? percentPerMonth.replace(/0+$/, '').replace(/\.$/, '') : percentPerMonth;
  return `${trimmed}%`;
}

/** "₱120,000.00 over 36 months, grade C, 1.6% a month": the terms an approver is deciding on. */
export function decidedTermsText(args: {
  readonly amount: string;
  readonly tenorMonths: number;
  readonly grade: DecisionGrade | null;
  /** Percent a month, when the case carries it. */
  readonly monthlyRatePercent?: string | null | undefined;
}): string {
  const parts = [termsText(args.amount, args.tenorMonths)];
  if (args.grade !== null) {
    parts.push(`grade ${args.grade}`);
  }
  if (args.monthlyRatePercent) {
    parts.push(`${rateText(args.monthlyRatePercent)} a month`);
  }
  return parts.join(', ');
}
