import {
  type ApplicationDetail,
  ApplicationStatus,
  formatPesos,
  REVIEW_REASON_TEXT,
  type ApproverDecisionView,
  type RecommendationView,
} from '@whitebank-lending-mvp/core/api';
import type { RecheckNoticeSource } from './recheck-notice-source';
import { recheckNoticeText } from './recheck-text';
import type { CaseActionKind } from './review-state';

// The sentences of the status notices and of the case header's "Decision by a person" line (design D6, D8).
// Both are pure: they read the refreshed case and never work out a rule. A notice is worded from the case's
// resulting state, so it is null when the case is not in the state the action leads to (a stale detail, or an
// action that was refused). Amounts are decimal strings shown through formatPesos, never as numbers.

export type NoticeCase = Pick<ApplicationDetail, 'status' | 'offer' | 'approverDecisions' | 'loanAccount'>;

/** The loan account number the case is booked as, whether or not the core could be read for the account. */
export function accountNumberOf(detail: Pick<ApplicationDetail, 'loanAccount'>): string | null {
  const { loanAccount } = detail;
  if (loanAccount === null) {
    return null;
  }
  return loanAccount.status === 'available' ? loanAccount.account.accountNumber : loanAccount.accountNumber;
}

function approvedNotice(detail: NoticeCase): string | null {
  const approval = detail.approverDecisions.find(({ decision }) => decision === 'approve');
  if (detail.status !== ApplicationStatus.Approved || approval === undefined || approval.amount === null || approval.tenorMonths === null) {
    return null;
  }
  return `Approved ${formatPesos(approval.amount)} over ${approval.tenorMonths} months. The loan officer prepares the offer next.`;
}

const BOOKING_FAILED_NOTICE = 'The booking did not go through. See Booking failed.';

/** What a check or a booking retry led to: paid out, booked with a payout that failed, or no booking. */
function bookingResultNotice(detail: NoticeCase): string | null {
  const account = accountNumberOf(detail);
  if (account === null) {
    return detail.status === ApplicationStatus.BookingFailed ? BOOKING_FAILED_NOTICE : null;
  }
  if (detail.status === ApplicationStatus.Disbursed) {
    return `Booked as ${account} and paid out.`;
  }
  if (detail.status === ApplicationStatus.Booked) {
    return `Booked as ${account}. The payout did not go through. See Disbursement.`;
  }
  return detail.status === ApplicationStatus.BookingFailed ? BOOKING_FAILED_NOTICE : null;
}

/**
 * The status notice for an action that succeeded, from the case as it is now. Null when no sentence applies:
 * the case is not in the state the action leads to. A payout retry that leaves the case BOOKED is a refusal
 * in the console, so it has no notice.
 */
export function noticeFor(kind: CaseActionKind, detail: NoticeCase, current: RecheckNoticeSource | null = null): string | null {
  switch (kind) {
    case 'recommend':
      return detail.status === ApplicationStatus.Recommended ? 'Recommendation sent. An approver decides next.' : null;
    case 'recheck':
      // A re-check moves no status, so its sentence reads the current decision, which `current` carries.
      return current === null ? null : recheckNoticeText(current);
    case 'approve':
      return approvedNotice(detail);
    case 'decline':
      return detail.status === ApplicationStatus.Declined ? 'Case declined. No further action is needed.' : null;
    case 'prepare-offer':
      return detail.offer === null ? null : "Offer prepared. Record the borrower's acceptance next.";
    case 'accept-offer':
      return detail.status === ApplicationStatus.OfferAccepted ? 'Acceptance recorded. Loan operations books the loan next.' : null;
    case 'submit-booking':
      return detail.status === ApplicationStatus.BookingPendingCheck
        ? 'Booking submitted. A loan operations supervisor checks it next.'
        : null;
    case 'check-booking':
    case 'retry-booking':
      return bookingResultNotice(detail);
    case 'retry-disbursement':
      return detail.status === ApplicationStatus.Disbursed ? 'Payout sent. The case is disbursed.' : null;
  }
}

export type NoticeTone = 'success' | 'warning' | 'destructive';

/**
 * How a notice reads: a booking that did not go through is destructive, a booking whose payout did not go through
 * is a warning, and everything else is the success it reports. Read from the same state noticeFor words it from.
 */
export function noticeToneFor(kind: CaseActionKind, detail: Pick<NoticeCase, 'status'>): NoticeTone {
  if (kind !== 'check-booking' && kind !== 'retry-booking') {
    return 'success';
  }
  if (detail.status === ApplicationStatus.BookingFailed) {
    return 'destructive';
  }
  return detail.status === ApplicationStatus.Booked ? 'warning' : 'success';
}

/** "Affordability" from "Affordability: a lower instalment fits the applicant's income." */
function reasonLabel(code: NonNullable<ApproverDecisionView['reasonCode']>): string {
  return REVIEW_REASON_TEXT[code].split(':')[0] ?? REVIEW_REASON_TEXT[code];
}

function termsLine(amount: string | null, tenorMonths: number | null): string | null {
  return amount === null || tenorMonths === null ? null : `${formatPesos(amount)} over ${tenorMonths} months`;
}

function approvedLine(decision: ApproverDecisionView, recommendation: RecommendationView | undefined): string {
  const terms = termsLine(decision.amount, decision.tenorMonths);
  const by = `Approved by ${decision.approver.displayName}`;
  if (terms === null) {
    return `${by}.`;
  }
  return recommendation?.decision === 'counter_offer' ? `${by}: ${terms}, a counter-offer.` : `${by}: ${terms}.`;
}

function declinedLine(decision: ApproverDecisionView): string {
  const by = `Declined by ${decision.approver.displayName}`;
  return decision.reasonCode === null ? `${by}.` : `${by}: ${reasonLabel(decision.reasonCode)}.`;
}

function recommendedLine(recommendation: RecommendationView): string {
  const by = `Recommended by ${recommendation.recommender.displayName}`;
  const terms = termsLine(recommendation.amount, recommendation.tenorMonths);
  const what = terms === null ? 'a decline' : recommendation.decision === 'counter_offer' ? `${terms}, a counter-offer` : terms;
  return `${by}: ${what}. An approver decides next.`;
}

/**
 * The decision a person made, for the case header: the approver's approval or decline (kept through every later
 * status), or the current recommendation while the case is RECOMMENDED. Null for a case no person has decided,
 * and for a returned case, which waits for a new recommendation.
 */
export function personDecisionLine(
  detail: Pick<ApplicationDetail, 'status' | 'recommendations' | 'approverDecisions'>,
): string | null {
  // Newest first. A return sends the case back for a new recommendation, so it is not the final decision.
  const decided = detail.approverDecisions.find(({ decision }) => decision !== 'return');
  if (decided !== undefined) {
    if (decided.decision === 'decline') {
      return declinedLine(decided);
    }
    return approvedLine(
      decided,
      detail.recommendations.find(({ id }) => id === decided.recommendationId),
    );
  }
  const current = detail.recommendations[0];
  return detail.status === ApplicationStatus.Recommended && current !== undefined ? recommendedLine(current) : null;
}
