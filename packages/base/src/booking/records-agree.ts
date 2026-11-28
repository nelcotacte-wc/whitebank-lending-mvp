import {
  ApproverDecisionKind,
  BookingAttemptKind,
  BookingAttemptOutcome,
  type LoanAccountView,
  type MismatchField,
  type RecordsAgreeView,
  type RecordsComparisonView,
  recordsComparisonText,
} from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import type { Offer } from '../offers/offer.entity';
import type { ApprovalDecision } from '../referral-review/approval-decision.entity';
import { recommendedTermsOf } from '../referral-review/approvability';
import type { BookingAttempt } from './booking-attempt.entity';
import { type ApprovedTerms, compareApprovedTerms, compareBookedAccount, comparePayoutRecord } from './booking-comparison';

// The "Records agree" view of a BOOKED or DISBURSED case (design D6, D9): the same comparison functions the
// booking check and the payout use, applied to the stored offer, the stored attempts and the account the
// page already read. Pure; nothing here calls the core.

function comparisonOf(differingFields: readonly MismatchField[]): RecordsComparisonView {
  return { agrees: differingFields.length === 0, differingFields, text: recordsComparisonText(differingFields) };
}

/**
 * The terms the offer was made from: the decision record's recommended terms for a `recommended_terms` offer,
 * or the amount and tenor of the approve row the offer names for an `approved_terms` one.
 *
 * @throws Error when the stored records do not hold those terms: a defect, as the offer is made from them.
 */
export function termsBehindOffer(
  offer: Pick<Offer, 'basis' | 'approvalDecisionId'>,
  decision: Pick<DecisionRecord, 'evaluation'>,
  approvals: readonly Pick<ApprovalDecision, 'id' | 'decision' | 'amount' | 'tenorMonths'>[],
): ApprovedTerms {
  if (offer.basis === 'recommended_terms') {
    const recommended = recommendedTermsOf(decision);
    if (recommended === null || recommended.amount === null) {
      throw new Error('The offer is made from recommended terms the decision record does not hold');
    }
    return { amount: recommended.amount, tenorMonths: recommended.tenorMonths };
  }
  const approval = approvals.find((decided) => decided.id === offer.approvalDecisionId && decided.decision === ApproverDecisionKind.Approve);
  if (!approval || approval.amount === null || approval.tenorMonths === null) {
    throw new Error('The offer is made from an approver decision that holds no terms');
  }
  return { amount: approval.amount, tenorMonths: approval.tenorMonths };
}

/** The payout the service made: the newest payout attempt that ended `succeeded` or `mismatch`; a refusal or an outage made none. */
function madePayout(attempts: readonly BookingAttempt[]): BookingAttempt | null {
  const made = attempts
    .filter((attempt) => attempt.kind === BookingAttemptKind.Disburse)
    .filter((attempt) => attempt.outcome === BookingAttemptOutcome.Succeeded || attempt.outcome === BookingAttemptOutcome.Mismatch)
    .sort((a, b) => b.sequence - a.sequence);
  return made[0] ?? null;
}

export interface RecordsAgreeInput {
  readonly offer: Offer;
  readonly terms: ApprovedTerms;
  readonly attempts: readonly BookingAttempt[];
  /** The account read for this page; null when none was read. Only an `available` read can be compared. */
  readonly loanAccount: LoanAccountView | null;
}

/**
 * The three comparisons. `offerAndLoanAccount` is null while the core can't be read, and `payoutAndLoanAccount`
 * until the payout service has made a payout. Dates are never compared.
 */
export function toRecordsAgreeView(input: RecordsAgreeInput): RecordsAgreeView {
  const account = input.loanAccount?.status === 'available' ? input.loanAccount.account : null;
  const payout = madePayout(input.attempts);
  return {
    decisionAndOffer: comparisonOf(compareApprovedTerms(input.terms, input.offer)),
    offerAndLoanAccount: account === null ? null : comparisonOf(compareBookedAccount(input.offer, account)),
    payoutAndLoanAccount: payout === null ? null : comparisonOf(comparePayoutRecord(payout, account)),
  };
}
