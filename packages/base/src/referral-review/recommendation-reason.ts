import {
  formatPesos,
  RecommendDecision,
  REVIEW_REASON_TEXT,
  type ReviewReasonCode,
} from '@whitebank-lending-mvp/core';

/** What the history reason describes: the recommendation as stored, with the amount as a decimal string. */
export interface RecommendationSummary {
  readonly decision: RecommendDecision;
  readonly amount: string | null;
  readonly tenorMonths: number | null;
  readonly reasonCode: ReviewReasonCode | null;
  readonly note: string | null;
}

/**
 * The history entry's reason for REFERRED to RECOMMENDED, in staff words
 * (design D1), for example "Recommended a counter-offer of ₱120,000.00 over 36
 * months. Reason: Affordability (RVW_AFFORDABILITY). Note: ...".
 */
export function recommendationReason(recommendation: RecommendationSummary): string {
  const parts = [headline(recommendation)];
  if (recommendation.reasonCode !== null) {
    parts.push(`Reason: ${reviewReasonLabel(recommendation.reasonCode)} (${recommendation.reasonCode}).`);
  }
  if (recommendation.note !== null) {
    parts.push(`Note: ${recommendation.note}`);
  }
  return parts.join(' ');
}

function headline({ decision, amount, tenorMonths }: RecommendationSummary): string {
  if (decision === RecommendDecision.Decline || amount === null || tenorMonths === null) {
    return 'Recommended a decline.';
  }
  const terms = `${formatPesos(amount)} over ${tenorMonths} months`;
  return decision === RecommendDecision.CounterOffer
    ? `Recommended a counter-offer of ${terms}.`
    : `Recommended approval of ${terms}, as the automated decision recommends.`;
}

/** "Affordability" from "Affordability: a lower instalment fits the applicant's income." */
export function reviewReasonLabel(code: ReviewReasonCode): string {
  return REVIEW_REASON_TEXT[code].split(':')[0] ?? code;
}
