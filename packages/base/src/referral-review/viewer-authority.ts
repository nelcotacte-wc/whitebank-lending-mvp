import {
  formatAmountOrNull,
  NOT_APPROVABLE_TEXT,
  NotApprovableReason,
  RecommendDecision,
  type ViewerAuthorityView,
} from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import { approvabilityOf } from './approvability';
import { type AuthorityLimits, authorityCovers, sortedGrades } from './authority';
import type { DecisionBasis } from './approver-decision-rules';

/**
 * The viewing approver's authority and whether it covers the case's current
 * recommendation (design D3, "For the UI"), by the same function the API uses
 * on POST. `reason` says why Approve is unavailable, in the order the service
 * checks: a recommendation to decline, a case that is no longer approvable,
 * then the authority itself. With no recommendation to check, it covers
 * nothing and gives no reason. The page reflects this; the API still decides.
 */
export function toViewerAuthority(
  authority: AuthorityLimits | null,
  recommendation: DecisionBasis['recommendation'] | null,
  record: Pick<DecisionRecord, 'grade' | 'serviceResults'>,
): ViewerAuthorityView {
  const shown = {
    maxAmount: formatAmountOrNull(authority?.maxAmount ?? null),
    grades: authority === null ? [] : sortedGrades(authority.grades),
  };
  if (recommendation === null) {
    return { ...shown, covers: false, reason: null };
  }
  if (recommendation.decision === RecommendDecision.Decline) {
    return { ...shown, covers: false, reason: NOT_APPROVABLE_TEXT[NotApprovableReason.RecommendedDecline] };
  }
  const verdict = approvabilityOf(record);
  if (!verdict.approvable) {
    return { ...shown, covers: false, reason: verdict.detail };
  }
  if (recommendation.amount === null || record.grade === null) {
    return { ...shown, covers: false, reason: null };
  }
  const covers = authorityCovers(authority, recommendation.amount, record.grade);
  return covers.covers ? { ...shown, covers: true, reason: null } : { ...shown, covers: false, reason: covers.message };
}
