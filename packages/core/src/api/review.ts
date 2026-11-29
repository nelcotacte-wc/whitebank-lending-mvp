import type { ApplicationDetail, DecisionGrade, SimulatedServiceKey } from './applications';
import { formatPesos } from './format';

// Framework-free types and wording for the recommendation, the approver's
// decision, the offer and its acceptance (AIM-4, AIM-5, AIM-6; design D2, D3,
// D7). The API and the staff console both import them, so the same problem
// reads the same way in both. Money is a decimal string and rates are decimal
// strings in percent a month (ADR-001 R3); nothing here does arithmetic.

// ---------------------------------------------------------------------------
// Review reason codes (S3-7: five fixed codes, shared by recommendations and approver declines)
// ---------------------------------------------------------------------------

export const ReviewReasonCode = {
  Affordability: 'RVW_AFFORDABILITY',
  CreditHistory: 'RVW_CREDIT_HISTORY',
  IncomeEvidence: 'RVW_INCOME_EVIDENCE',
  Policy: 'RVW_POLICY',
  Other: 'RVW_OTHER',
} as const;
export type ReviewReasonCode = (typeof ReviewReasonCode)[keyof typeof ReviewReasonCode];

export const REVIEW_REASON_CODES: readonly ReviewReasonCode[] = Object.values(ReviewReasonCode);

/** Staff wording for each review reason code (referral-recommendation: "Reason codes read plainly"). */
export const REVIEW_REASON_TEXT: Readonly<Record<ReviewReasonCode, string>> = {
  RVW_AFFORDABILITY: "Affordability: a lower instalment fits the applicant's income.",
  RVW_CREDIT_HISTORY: 'Credit history: the bureau file calls for a more cautious amount.',
  RVW_INCOME_EVIDENCE: 'Income evidence: the verified income does not support the terms.',
  RVW_POLICY: "Lending policy: the case is outside the bank's policy.",
  RVW_OTHER: 'Other: see the note.',
};

export function isReviewReasonCode(value: unknown): value is ReviewReasonCode {
  return typeof value === 'string' && (REVIEW_REASON_CODES as readonly string[]).includes(value);
}

/** The longest a recommendation or decision note may be (the note is also at least 1 character after trimming). */
export const MAX_REVIEW_NOTE_LENGTH = 1000;

// ---------------------------------------------------------------------------
// Why a case can't be approved (S3-1) and the wording for each refusal
// ---------------------------------------------------------------------------

export const NotApprovableReason = {
  /** No grade, because the bureau was unavailable: nothing to price with. */
  NoGrade: 'no_grade',
  /** The sanctions screening did not run. */
  ScreeningNotRun: 'screening_not_run',
  IdentityNotVerified: 'identity_not_verified',
  /** The current recommendation is a decline, so it can't be approved. */
  RecommendedDecline: 'recommended_decline',
  /** The current decision is a re-check that found a reason to decline (decision-recheck; design D8). */
  RecheckDeclined: 'recheck_declined',
} as const;
export type NotApprovableReason = (typeof NotApprovableReason)[keyof typeof NotApprovableReason];

/** The `detail` of a 409 NOT_APPROVABLE, by reason. */
export const NOT_APPROVABLE_TEXT: Readonly<Record<NotApprovableReason, string>> = {
  no_grade:
    "This case has no risk grade because the credit bureau was unavailable, so it can't be priced or approved yet. Re-check the credit bureau once it is back, or recommend a decline.",
  screening_not_run:
    "The sanctions screening did not run because the KYC/AML service was unavailable, so this case can't be approved yet. Re-check KYC/AML once it is back, or recommend a decline.",
  identity_not_verified:
    "The applicant's identity was not verified, so this case can't be approved. Recommend a decline.",
  recommended_decline:
    'The loan officer recommended a decline. Return the case to change the recommendation, or decline it.',
  recheck_declined:
    "The re-check found a reason to decline this case, so it can't be approved. Recommend a decline.",
};

/** Wording for the other refusals and input problems of the review and offer steps, defined once. */
export const REVIEW_MESSAGES = {
  // Recommendation and decision input (422 field errors)
  versionRequired: 'Send the version of the case you are looking at.',
  versionInvalid: 'The version must be a whole number.',
  decisionRequired: 'Choose a decision.',
  decisionInvalid: 'Choose one of the listed decisions.',
  reasonCodeUnknown: 'Choose one of the listed reasons.',
  noteTooLong: `Use at most ${MAX_REVIEW_NOTE_LENGTH} characters.`,
  /** For a counter-offer or a decline recommendation, on both the reason code and the note. */
  overrideReasonRequired:
    'Give a reason and a note when the recommendation differs from the automated recommendation.',
  /** For an approver's decline (reason code and note) and return (note). */
  noteRequired: `Enter a note of 1 to ${MAX_REVIEW_NOTE_LENGTH} characters.`,
  reasonCodeRequired: 'Choose a reason.',
  /** An approver's approve or return carries no reason code; only a decline does. */
  reasonCodeOnlyForDecline: 'Send a reason code only with a decline.',
  termsOnlyForCounterOffer: 'Send an amount and a tenor only with a counter-offer.',
  counterOfferAmountRequired: 'Enter the counter-offer amount.',
  counterOfferTenorRequired: 'Enter the counter-offer tenor in months.',
  counterOfferAboveRequest: (requestedAmount: string): string =>
    `A counter-offer can't be more than the amount requested (${formatPesos(requestedAmount)}).`,
  counterOfferEqualsRecommended: 'These are the recommended terms. Choose Approve instead.',
  noRecommendedTerms:
    'There are no recommended terms to approve. Make a counter-offer or recommend a decline.',
  borrowerAcceptedRequired: 'Confirm that the borrower accepted the offer.',

  // Self-approval and authority (403)
  selfApproval: 'You made this recommendation, so another approver must decide it.',
  noAuthority: 'You have no approval authority recorded.',
  amountAboveAuthority: (amount: string, maxAmount: string): string =>
    `${formatPesos(amount)} is above your approval authority of ${formatPesos(maxAmount)}.`,
  /** The detail of AUTHORITY_EXCEEDED for an amount: the line above plus who can decide. */
  amountAboveAuthorityDetail: (amount: string, maxAmount: string): string =>
    `${formatPesos(amount)} is above your approval authority of ${formatPesos(maxAmount)}. An approver with a higher authority must decide this case.`,
  gradeOutsideAuthority: (grade: DecisionGrade, grades: readonly DecisionGrade[]): string =>
    `Grade ${grade} is outside your approval grades (${grades.join(', ')}).`,
  gradeOutsideAuthorityDetail: (grade: DecisionGrade, grades: readonly DecisionGrade[]): string =>
    `Grade ${grade} is outside your approval grades (${grades.join(', ')}). An approver with authority for this grade must decide this case.`,

  // Offer (409 OFFER_NOT_AVAILABLE)
  offerNotAvailableForStatus: 'An offer can be prepared only for an approved or auto-approved case.',
  offerHasNoTerms: 'This case has no amount to offer. Nothing was prepared.',
  prepareOfferFirst: "Prepare the offer before recording the borrower's acceptance.",
  /** What a core banking outage leaves undone, for the 503 detail (loan-offer: "A core banking outage prepares no offer"). */
  noOfferPrepared: 'No offer was prepared.',
  /** What an e-signature outage leaves undone, for the 503 detail. */
  nothingRecorded: 'Nothing was recorded.',
  /** The offer's amount is below the amount requested and is the automated decision's recommended amount. */
  offerLowerThanRequested: (offerAmount: string, requestedAmount: string): string =>
    `Offer ${formatPesos(offerAmount)} is lower than the ${formatPesos(requestedAmount)} requested: the recommended amount supported by verified income.`,
  /** The offer differs from the request because an approver approved a counter-offer. */
  offerIsCounterOffer: (requestedAmount: string, requestedTenorMonths: number): string =>
    `Offer differs from the request (${formatPesos(requestedAmount)} over ${requestedTenorMonths} months): approved as a counter-offer.`,
  /** The offer is the automated decision's recommended terms and differs from the request in a way other than a lower amount. */
  offerIsRecommendedTerms: (requestedAmount: string, requestedTenorMonths: number): string =>
    `Offer differs from the request (${formatPesos(requestedAmount)} over ${requestedTenorMonths} months): the recommended terms of the automated decision.`,

  // The console's page message for a lost race (design D9)
  caseChanged: 'This case was changed by someone else. Reload the case to see its current state.',
} as const;

// ---------------------------------------------------------------------------
// Requests (the Idempotency-Key travels in its header)
// ---------------------------------------------------------------------------

export const RecommendDecision = {
  Approve: 'approve',
  CounterOffer: 'counter_offer',
  Decline: 'decline',
} as const;
export type RecommendDecision = (typeof RecommendDecision)[keyof typeof RecommendDecision];

export const RECOMMEND_DECISIONS: readonly RecommendDecision[] = Object.values(RecommendDecision);

export const ApproverDecisionKind = {
  Approve: 'approve',
  Decline: 'decline',
  Return: 'return',
} as const;
export type ApproverDecisionKind = (typeof ApproverDecisionKind)[keyof typeof ApproverDecisionKind];

export const APPROVER_DECISION_KINDS: readonly ApproverDecisionKind[] = Object.values(ApproverDecisionKind);

/**
 * POST /api/v1/applications/:id/recommendation. `version` is the case version the page was rendered from.
 * `approve` carries no amount or tenor (the service copies the recommended terms); `counter_offer` carries both.
 */
export interface RecommendRequest {
  readonly version: number;
  readonly decision: RecommendDecision;
  /** Counter-offer only: a decimal string with at most two decimal places. */
  readonly amount?: string;
  readonly tenorMonths?: number;
  /** Required with a counter-offer or a decline. */
  readonly reasonCode?: ReviewReasonCode;
  /** Required with a counter-offer or a decline, 1 to 1000 characters after trimming. */
  readonly note?: string;
}

/** POST /api/v1/applications/:id/approval-decision. The approver never sends terms (S3-3). */
export interface ApproverDecisionRequest {
  readonly version: number;
  readonly decision: ApproverDecisionKind;
  /** Required with a decline. */
  readonly reasonCode?: ReviewReasonCode;
  /** Required with a decline or a return. */
  readonly note?: string;
}

/** POST /api/v1/applications/:id/offer-acceptance. `borrowerAccepted` must be true. */
export interface AcceptOfferRequest {
  readonly version: number;
  readonly borrowerAccepted: true;
}

/** The body of a 200 from the recommendation, approver decision and acceptance endpoints: the case as it is now. */
export interface CaseResponse {
  readonly case: ApplicationDetail;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** The staff member who made a recommendation, decision or acceptance. */
export interface ReviewActorView {
  readonly displayName: string;
  /** For example "Loan officer". */
  readonly roleLabel: string;
}

/** One recommendation, as the case page shows it. Newest first in `ApplicationDetail.recommendations`. */
export interface RecommendationView {
  readonly id: string;
  /** 1, 2, 3 ... per application; the highest is the current one. */
  readonly sequence: number;
  readonly decision: RecommendDecision;
  /** Null for a decline. */
  readonly amount: string | null;
  readonly tenorMonths: number | null;
  /** True only for an approval of the recommended terms. */
  readonly matchesAutomated: boolean;
  readonly reasonCode: ReviewReasonCode | null;
  /** REVIEW_REASON_TEXT of the code. */
  readonly reasonText: string | null;
  readonly note: string | null;
  readonly recommender: ReviewActorView;
  /** ISO 8601 instant. */
  readonly createdAt: string;
}

/** The approver's authority as it was when a decision was checked, kept with the decision (G-23). */
export interface AuthorityAppliedView {
  readonly maxAmount: string;
  readonly grades: readonly DecisionGrade[];
}

export interface ApproverDecisionView {
  readonly id: string;
  readonly recommendationId: string;
  readonly decision: ApproverDecisionKind;
  /** The terms approved; null for a decline or a return. */
  readonly amount: string | null;
  readonly tenorMonths: number | null;
  readonly grade: DecisionGrade | null;
  /** Set on an approval only. */
  readonly authority: AuthorityAppliedView | null;
  readonly reasonCode: ReviewReasonCode | null;
  readonly reasonText: string | null;
  readonly note: string | null;
  readonly approver: ReviewActorView;
  /** ISO 8601 instant. */
  readonly createdAt: string;
}

/** What the offer was made from: the automated terms of an auto-approved case, or the terms an approver approved. */
export type OfferBasis = 'recommended_terms' | 'approved_terms';

export const OFFER_BASIS_LABELS: Readonly<Record<OfferBasis, string>> = {
  recommended_terms: 'Recommended terms of the automated decision',
  approved_terms: 'Terms approved by an approver',
};

/** One instalment as the core returned it. */
export interface OfferScheduleLineView {
  readonly instalmentNumber: number;
  /** YYYY-MM-DD, valued at the quote's value date; fixed again at booking. */
  readonly dueDate: string;
  readonly instalment: string;
  readonly principalPart: string;
  readonly interestPart: string;
}

/** How the offer differs from what the applicant asked for (null when it does not). */
export interface OfferDifferenceView {
  readonly requestedAmount: string;
  readonly requestedTenorMonths: number;
  /** True when the amount differs. */
  readonly amountDiffers: boolean;
  readonly tenorDiffers: boolean;
  /** The staff wording, for example "Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer." */
  readonly text: string;
}

/** The offer, with every figure as the simulated core banking service quoted it (ADR-004 R1). */
export interface OfferView {
  readonly id: string;
  readonly basis: OfferBasis;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly grade: DecisionGrade;
  /** Percent a month, for example "1.6000". */
  readonly monthlyAddOnRatePercent: string;
  /** Percent of the amount, for example "2.0000". */
  readonly processingFeeRatePercent: string;
  readonly interest: string;
  readonly totalOfPayments: string;
  readonly processingFee: string;
  /**
   * What the borrower will receive: the amount less the processing fee, e.g. "147000.00". The figure
   * the booking's submit panel shows before a booking exists; the payout is made from the same arithmetic.
   */
  readonly netProceeds: string;
  /** Instalments 1 to n-1, read from the schedule. */
  readonly regularInstalment: string;
  /** Instalment n, read from the schedule. */
  readonly finalInstalment: string;
  readonly instalmentCount: number;
  /** YYYY-MM-DD, the date the quote was valued at (today in Asia/Manila when quoted). */
  readonly valueDate: string;
  readonly maturityDate: string;
  readonly schedule: readonly OfferScheduleLineView[];
  /** For example "Simulated core banking". */
  readonly quoteProvider: string;
  /** For example "SIM-QT-" followed by 16 hex characters. */
  readonly quoteReference: string;
  readonly simulated: true;
  readonly preparedBy: ReviewActorView;
  /** ISO 8601 instant. */
  readonly preparedAt: string;
  /** Null when the offer is exactly what was requested. */
  readonly differenceFromRequest: OfferDifferenceView | null;
}

/** The borrower's acceptance of the offer with its simulated e-signature. */
export interface AcceptanceView {
  readonly id: string;
  readonly offerId: string;
  /** The applicant's name, as in "Accepted by Maria Santos, recorded by Paolo Tan". */
  readonly acceptedByName: string;
  readonly recordedBy: ReviewActorView;
  /** For example "SIM-ES-" followed by 12 upper-case hex characters. */
  readonly signatureReference: string;
  /** For example "Simulated e-signature". */
  readonly signatureProvider: string;
  readonly simulated: true;
  /** ISO 8601 instant. */
  readonly signedAt: string;
}

/**
 * The viewing approver's authority and whether it covers this case. Present for an approver only.
 * With no authority recorded, `maxAmount` is null, `grades` is empty and `reason` says so.
 */
export interface ViewerAuthorityView {
  readonly maxAmount: string | null;
  readonly grades: readonly DecisionGrade[];
  readonly covers: boolean;
  /** Why it does not cover the case; null when it does. */
  readonly reason: string | null;
}

/** The actions the API would accept now for this viewer, so the console shows only what is allowed. */
export interface CaseActions {
  readonly recommend: boolean;
  readonly decide: boolean;
  readonly prepareOffer: boolean;
  readonly acceptOffer: boolean;
  /** Loan operations on an OFFER_ACCEPTED case with no booking (AIM-7). */
  readonly submitBooking: boolean;
  /** A loan operations supervisor other than the maker, on a BOOKING_PENDING_CHECK case. False for the maker. */
  readonly checkBooking: boolean;
  /** Loan operations on a BOOKING_FAILED case whose latest cause is `unavailable`. */
  readonly retryBooking: boolean;
  /** Loan operations on a BOOKED case whose latest payout attempt failed as `unavailable` or that has none. */
  readonly retryDisbursement: boolean;
  /**
   * The simulated services a loan officer may re-check now (AIM-27): on a REFERRED case whose current
   * decision recorded the service as unavailable. Empty for every other role and case.
   */
  readonly recheck: readonly SimulatedServiceKey[];
}
