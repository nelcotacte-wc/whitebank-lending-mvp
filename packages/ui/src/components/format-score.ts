import { NOT_SCORED_LABEL } from '@whitebank-lending-mvp/core/api';

/** A score as the decision shows it: the number, or "Not scored" when the case has none. */
export function formatScore(score: number | null): string {
  return score === null ? NOT_SCORED_LABEL : String(score);
}
