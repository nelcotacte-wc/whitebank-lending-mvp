import { ApplicationStatus, ApproverDecisionKind, OfferNotAvailableError, REVIEW_MESSAGES, toDecimal, type MoneyDecimal, type OfferBasis } from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import type { RiskGrade } from '../products/risk-grade';
import type { ApprovalDecision } from '../referral-review/approval-decision.entity';
import { recommendedTermsOf } from '../referral-review/approvability';

/** What the offer is made from, before the product's rates are added. */
export interface OfferBasisTerms {
  readonly basis: OfferBasis;
  readonly approvalDecisionId: string | null;
  readonly amount: MoneyDecimal;
  readonly tenorMonths: number;
  readonly grade: RiskGrade;
}

/**
 * Whether the decided case has terms to offer, the one answer `offerBasisOf` and the case view's
 * `prepareOffer` action both use: the decision record has a grade, and an AUTO_APPROVED case also has
 * a recommended amount. For any other status the terms come from the approver's row (or the status is
 * not offerable at all, which `offerBasisOf` reports separately).
 */
export function hasTermsToOffer(status: ApplicationStatus, record: Pick<DecisionRecord, 'grade' | 'evaluation'>): boolean {
  if (record.grade === null) {
    return false;
  }
  return status !== ApplicationStatus.AutoApproved || (recommendedTermsOf(record)?.amount ?? null) !== null;
}

/**
 * Which terms an offer carries (design D4, ADR-004 R4, G-12). An AUTO_APPROVED case offers the
 * decision record's recommended terms; an APPROVED case offers the approve row's amount and tenor.
 * The grade is the decision record's in both.
 *
 * @throws OfferNotAvailableError (409) when the case is in neither status, or an auto-approved decision
 *   recommended no amount.
 * @throws Error when an APPROVED case has no approve row with terms: a defect, since the approver's move
 *   stores one in the same transaction.
 */
export function offerBasisOf(
  status: ApplicationStatus,
  record: Pick<DecisionRecord, 'grade' | 'evaluation'>,
  approvals: readonly Pick<ApprovalDecision, 'id' | 'decision' | 'amount' | 'tenorMonths'>[],
): OfferBasisTerms {
  if (status !== ApplicationStatus.AutoApproved && status !== ApplicationStatus.Approved) {
    throw new OfferNotAvailableError(REVIEW_MESSAGES.offerNotAvailableForStatus);
  }
  const recommended = recommendedTermsOf(record);
  if (!hasTermsToOffer(status, record) || record.grade === null) {
    throw new OfferNotAvailableError(REVIEW_MESSAGES.offerHasNoTerms);
  }

  if (status === ApplicationStatus.AutoApproved) {
    if (recommended === null || recommended.amount === null) {
      throw new OfferNotAvailableError(REVIEW_MESSAGES.offerHasNoTerms);
    }
    return {
      basis: 'recommended_terms',
      approvalDecisionId: null,
      amount: toDecimal(recommended.amount),
      tenorMonths: recommended.tenorMonths,
      grade: record.grade,
    };
  }

  const approval = [...approvals].reverse().find((decision) => decision.decision === ApproverDecisionKind.Approve);
  if (!approval || approval.amount === null || approval.tenorMonths === null) {
    throw new Error('An approved case has no approver decision with terms');
  }
  return {
    basis: 'approved_terms',
    approvalDecisionId: approval.id,
    amount: approval.amount,
    tenorMonths: approval.tenorMonths,
    grade: record.grade,
  };
}
