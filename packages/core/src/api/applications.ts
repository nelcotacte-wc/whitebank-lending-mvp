import type { ApplicationStatus } from './application-status';
import { formatPercent, formatPesos } from './format';
import type { BookingView, DisbursementView, LoanAccountView, RecordsAgreeView } from './booking';
import type { CurrentDecisionView, DecisionRecordSummaryView } from './recheck';
import type {
  AcceptanceView,
  ApproverDecisionView,
  CaseActions,
  OfferView,
  RecommendationView,
  ViewerAuthorityView,
} from './review';

// Framework-free types and wording for applications, decisions and case
// history (design D7). The API and the staff console both import them, so the
// same problem reads the same way in both. Money and ratios are decimal
// strings (ADR-001 R3).

export { formatPercent, formatPesos };

// ---------------------------------------------------------------------------
// Consents
// ---------------------------------------------------------------------------

export const ConsentType = {
  CreditBureauCheck: 'credit_bureau_check',
  DataProcessing: 'data_processing',
  TermsAndConditions: 'terms_and_conditions',
} as const;
export type ConsentType = (typeof ConsentType)[keyof typeof ConsentType];

export const CONSENT_TYPES: readonly ConsentType[] = Object.values(ConsentType);

export const CONSENT_LABELS: Readonly<Record<ConsentType, string>> = {
  credit_bureau_check: 'Credit bureau check',
  data_processing: 'Data processing (Data Privacy Act)',
  terms_and_conditions: 'Terms and conditions',
};

/** The wording version each consent was given against, stored with the consent. */
export const CONSENT_TEXT_VERSIONS: Readonly<Record<ConsentType, string>> = {
  credit_bureau_check: 'v1',
  data_processing: 'v1',
  terms_and_conditions: 'v1',
};

/**
 * The wording shown with each consent, stored against {@link CONSENT_TEXT_VERSIONS}.
 * SAMPLE WORDING for this MVP: synthetic, plain-language text, not legal text.
 * Change a sentence only together with its version.
 */
export const CONSENT_TEXTS: Readonly<Record<ConsentType, string>> = {
  credit_bureau_check:
    'I agree that WhiteBank may request my credit report from the (simulated) credit bureau for this application.',
  data_processing:
    'I agree that WhiteBank may process my personal data for this application under the Data Privacy Act of 2012.',
  terms_and_conditions: 'I have read and accept the personal loan terms and conditions.',
};

/** How a consent was collected. Persisted as 'branch_assisted'. */
export const ConsentChannel = { BranchAssisted: 'branch_assisted' } as const;
export type ConsentChannel = (typeof ConsentChannel)[keyof typeof ConsentChannel];

export const CONSENT_CHANNEL_LABELS: Readonly<Record<ConsentChannel, string>> = {
  branch_assisted: 'branch-assisted',
};

// ---------------------------------------------------------------------------
// Reason codes and their staff wording
// ---------------------------------------------------------------------------

export const ReasonCode = {
  KoAge: 'KO_AGE',
  KoSanctions: 'KO_SANCTIONS',
  KoExistingDefault: 'KO_EXISTING_DEFAULT',
  DeclineScoreBand: 'DECLINE_SCORE_BAND',
  RefDti: 'REF_DTI',
  RefIncomeMismatch: 'REF_INCOME_MISMATCH',
  RefThinFile: 'REF_THIN_FILE',
  RefAboveAutoLimit: 'REF_ABOVE_AUTO_LIMIT',
  RefScoreBand: 'REF_SCORE_BAND',
  RefIdentityNotVerified: 'REF_IDENTITY_NOT_VERIFIED',
  RefBureauUnavailable: 'REF_BUREAU_UNAVAILABLE',
  RefKycAmlUnavailable: 'REF_KYC_AML_UNAVAILABLE',
} as const;
export type ReasonCode = (typeof ReasonCode)[keyof typeof ReasonCode];

export const REASON_CODES: readonly ReasonCode[] = Object.values(ReasonCode);

/** Why a simulated service gave no answer. */
export type ServiceUnavailableCause = 'outage' | 'timeout';

/**
 * The values each reason is worded from, stored with the decision. Ratios and
 * amounts are decimal strings ("0.43" is 43%).
 */
export interface ReasonParameters {
  readonly KO_AGE: { readonly ageYears: number; readonly minAge: number; readonly maxAge: number };
  readonly KO_SANCTIONS: Record<never, never>;
  readonly KO_EXISTING_DEFAULT: Record<never, never>;
  readonly DECLINE_SCORE_BAND: { readonly score: number; readonly referMinScore: number };
  readonly REF_DTI: { readonly dti: string; readonly maxRatio: string };
  readonly REF_INCOME_MISMATCH: {
    readonly declaredMonthlyIncome: string;
    readonly verifiedMonthlyIncome: string;
    readonly variance: string;
    readonly maxVariance: string;
  };
  readonly REF_THIN_FILE: { readonly tradeLines: number };
  readonly REF_ABOVE_AUTO_LIMIT: { readonly amount: string; readonly limit: string };
  readonly REF_SCORE_BAND: {
    readonly score: number;
    readonly referMinScore: number;
    readonly approveMinScore: number;
  };
  readonly REF_IDENTITY_NOT_VERIFIED: Record<never, never>;
  readonly REF_BUREAU_UNAVAILABLE: { readonly cause: ServiceUnavailableCause };
  readonly REF_KYC_AML_UNAVAILABLE: { readonly cause: ServiceUnavailableCause };
}

/** One reason with the values it was worded from. */
export type ReasonInstance = {
  [Code in ReasonCode]: { readonly code: Code; readonly params: ReasonParameters[Code] };
}[ReasonCode];

/** Staff wording for each reason code, with the values that triggered it. */
export const REASON_TEXT: { readonly [Code in ReasonCode]: (params: ReasonParameters[Code]) => string } = {
  KO_AGE: ({ ageYears, minAge, maxAge }) => `Age ${ageYears} is outside the allowed range of ${minAge} to ${maxAge}.`,
  KO_SANCTIONS: () => 'Possible match on the simulated sanctions list.',
  KO_EXISTING_DEFAULT: () => 'Existing default on the simulated credit bureau report.',
  DECLINE_SCORE_BAND: ({ score, referMinScore }) => `Score ${score} is below the minimum of ${referMinScore}.`,
  REF_DTI: ({ dti, maxRatio }) => `Debt-to-income ${formatPercent(dti)} is above ${formatPercent(maxRatio)}.`,
  REF_INCOME_MISMATCH: ({ declaredMonthlyIncome, verifiedMonthlyIncome, variance, maxVariance }) =>
    `Declared income ${formatPesos(declaredMonthlyIncome)} differs from verified income ${formatPesos(verifiedMonthlyIncome)} by ${formatPercent(variance)}, above ${formatPercent(maxVariance)}.`,
  REF_THIN_FILE: ({ tradeLines }) =>
    `Thin credit bureau file: ${tradeLines} trade ${tradeLines === 1 ? 'line' : 'lines'}.`,
  REF_ABOVE_AUTO_LIMIT: ({ amount, limit }) =>
    `Amount ${formatPesos(amount)} is above the auto-approval limit of ${formatPesos(limit)}.`,
  REF_SCORE_BAND: ({ score, referMinScore, approveMinScore }) =>
    `Score ${score} is in the referral band (${referMinScore}–${approveMinScore - 1}).`,
  REF_IDENTITY_NOT_VERIFIED: () => 'Identity not verified by the simulated KYC/AML screening.',
  REF_BUREAU_UNAVAILABLE: ({ cause }) =>
    `Credit bureau unavailable (simulated ${cause}): routed to manual review.`,
  REF_KYC_AML_UNAVAILABLE: ({ cause }) =>
    `KYC/AML screening unavailable (simulated ${cause}): routed to manual review.`,
};

/** Staff wording for one stored reason. */
export function renderReason(reason: ReasonInstance): string {
  const template = REASON_TEXT[reason.code] as (params: ReasonInstance['params']) => string;
  return template(reason.params);
}

/** Shown when a decision has no score (a knockout failed, or the bureau was unavailable). */
export const NOT_SCORED_LABEL = 'Not scored';

/** Shown when verified income supports less than the product minimum. */
export const NO_RECOMMENDED_AMOUNT_NOTE = 'Verified income supports less than the product minimum.';

// ---------------------------------------------------------------------------
// Form options and the submit request
// ---------------------------------------------------------------------------

/** One seeded applicant offered by the application form. */
export interface ApplicantOption {
  readonly id: string;
  readonly displayName: string;
  /** Synthetic reference, always starts with "SYN-". */
  readonly customerReference: string;
}

/** The product version a submission is made against, with the limits the form enforces. */
export interface ProductLimits {
  readonly code: string;
  readonly name: string;
  readonly version: number;
  /** For example "Personal loan v1". */
  readonly label: string;
  readonly minAmount: string;
  readonly maxAmount: string;
  readonly minTenorMonths: number;
  readonly maxTenorMonths: number;
}

/** GET /api/v1/applications/form-options response body. */
export interface ApplicationFormOptions {
  readonly applicants: readonly ApplicantOption[];
  readonly product: ProductLimits;
}

/**
 * POST /api/v1/applications request body. The Idempotency-Key travels in its
 * header. `consents` lists the consents given; all three are required.
 */
export interface SubmitApplicationRequest {
  readonly applicantId: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declaredMonthlyIncome: string;
  readonly verifiedMonthlyIncome: string;
  readonly consents: readonly ConsentType[];
}

// ---------------------------------------------------------------------------
// Decision record views
// ---------------------------------------------------------------------------

export const DecisionOutcome = {
  AutoApproved: 'AUTO_APPROVED',
  Referred: 'REFERRED',
  AutoDeclined: 'AUTO_DECLINED',
} as const;
export type DecisionOutcome = (typeof DecisionOutcome)[keyof typeof DecisionOutcome];

/** Risk grades as persisted. */
export type DecisionGrade = 'A' | 'B' | 'C' | 'D' | 'E';

export interface DecisionReasonView {
  readonly code: ReasonCode;
  /** Staff wording rendered from the stored parameters. */
  readonly text: string;
}

/** Null on a declined decision. `amount` is null when income supports less than the product minimum. */
export interface RecommendedTermsView {
  readonly amount: string | null;
  readonly tenorMonths: number;
  /** For example NO_RECOMMENDED_AMOUNT_NOTE. */
  readonly note: string | null;
}

export interface DecisionInputsView {
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declaredMonthlyIncome: string;
  readonly verifiedMonthlyIncome: string;
  readonly employmentType: 'employed' | 'self_employed';
  readonly ageYears: number;
  /** ISO date, YYYY-MM-DD, the calendar date in Asia/Manila. */
  readonly decisionDate: string;
}

export type SimulatedServiceKey = 'credit_bureau' | 'kyc_aml';

/** What a simulated service answered, or how it failed. Always labelled simulated. */
export interface ServiceResultView {
  readonly service: SimulatedServiceKey;
  /** For example "Credit bureau". */
  readonly serviceName: string;
  readonly simulated: true;
  readonly provider: string;
  readonly availability: 'available' | 'unavailable';
  /** Set when the service was unavailable. */
  readonly cause: ServiceUnavailableCause | null;
  readonly reference: string | null;
  /** Result fields to show, for example { fileDepth: 'thin', tradeLines: 1 }. */
  readonly details: Readonly<Record<string, string | number | boolean | null>>;
  /** ISO 8601 instant. */
  readonly at: string;
}

export interface DerivedValuesView {
  /** Null when the bureau was unavailable. */
  readonly debtToIncome: string | null;
  readonly incomeVariance: string;
}

/**
 * Every rule id the decision engine records. A closed set, so the staff console
 * has a label for each and a new rule fails typecheck until it has one.
 */
export const RuleId = {
  Age: 'age',
  Sanctions: 'sanctions',
  ExistingDefault: 'existing_default',
  Dti: 'dti',
  IncomeMismatch: 'income_mismatch',
  ThinFile: 'thin_file',
  AboveAutoLimit: 'above_auto_limit',
  ReferBand: 'refer_band',
  DeclineBand: 'decline_band',
  IdentityVerified: 'identity_verified',
  BureauUnavailable: 'bureau_unavailable',
  KycAmlUnavailable: 'kyc_aml_unavailable',
} as const;
export type RuleId = (typeof RuleId)[keyof typeof RuleId];

export const RULE_IDS: readonly RuleId[] = Object.values(RuleId);

/** A knockout declines, a trigger refers, a band is decided by the score alone (the decline band declines). */
export type RuleKind = 'knockout' | 'trigger' | 'band';
export type RuleResult = 'pass' | 'fail' | 'warn' | 'not_evaluated';

export interface RuleResultView {
  readonly id: RuleId;
  readonly kind: RuleKind;
  readonly result: RuleResult;
  readonly value: string | null;
  readonly threshold: string | null;
}

export interface ScoreLineView {
  readonly key: string;
  /** For example "Credit history". */
  readonly label: string;
  /** What the points were awarded for, for example "7 years". */
  readonly detail: string | null;
  readonly points: number;
}

export interface ScoreBreakdownView {
  readonly lines: readonly ScoreLineView[];
  readonly total: number;
}

export interface VersionsView {
  /** For example "Personal loan v1". */
  readonly product: string;
  readonly ruleSet: string;
  readonly scorecard: string;
  readonly engine: string;
}

/** The decision record as the case page shows it. */
export interface DecisionView {
  readonly outcome: DecisionOutcome;
  /** Null when not scored. */
  readonly score: number | null;
  readonly grade: DecisionGrade | null;
  readonly reasons: readonly DecisionReasonView[];
  readonly recommendedTerms: RecommendedTermsView | null;
  readonly inputs: DecisionInputsView;
  readonly services: readonly ServiceResultView[];
  readonly derived: DerivedValuesView;
  readonly rules: readonly RuleResultView[];
  /** Null when not scored. */
  readonly scoreBreakdown: ScoreBreakdownView | null;
  readonly versions: VersionsView;
  /** ISO 8601 instant. */
  readonly recordedAt: string;
}

/** The fields a replay compares. */
export interface ReplaySnapshot {
  readonly outcome: DecisionOutcome;
  readonly score: number | null;
  readonly grade: DecisionGrade | null;
  readonly reasonCodes: readonly ReasonCode[];
  readonly recommendedAmount: string | null;
  readonly recommendedTenorMonths: number | null;
}

export interface ReplayDifference {
  readonly field: keyof ReplaySnapshot;
  readonly stored: string;
  readonly replayed: string;
}

/** GET /api/v1/applications/:id/decision-record/replay response body. */
export interface ReplayResult {
  readonly matches: boolean;
  readonly engineVersion: string;
  readonly versions: VersionsView;
  readonly stored: ReplaySnapshot;
  /** Null when the stored engine version is not one this build can replay. */
  readonly replayed: ReplaySnapshot | null;
  /** Set only when `replayed` is null; never reported as a match. */
  readonly cannotReplayReason: string | null;
  readonly differences: readonly ReplayDifference[];
}

// ---------------------------------------------------------------------------
// Case history, summaries and the case page
// ---------------------------------------------------------------------------

export interface CaseEventActorView {
  readonly kind: 'staff' | 'system';
  /** A staff user's name, or "System (automated decision)". */
  readonly displayName: string;
  /** A staff user's role label, or "System". */
  readonly roleLabel: string;
}

/** The values a move changed, keyed by field. */
export interface CaseEventChangesView {
  readonly before: Readonly<Record<string, string | number | null>>;
  readonly after: Readonly<Record<string, string | number | null>>;
}

/** One append-only history entry. */
export interface CaseEventView {
  readonly sequence: number;
  /** ISO 8601 instant. */
  readonly occurredAt: string;
  readonly actor: CaseEventActorView;
  /** Null for the creation entry. */
  readonly fromStatus: ApplicationStatus | null;
  readonly toStatus: ApplicationStatus;
  readonly reason: string;
  readonly changes: CaseEventChangesView;
}

/** One row of GET /api/v1/applications. */
export interface ApplicationSummary {
  readonly id: string;
  readonly reference: string;
  readonly applicantName: string;
  readonly customerReference: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly status: ApplicationStatus;
  readonly grade: DecisionGrade | null;
  /** Staff text of the first reason, if any. */
  readonly firstReason: string | null;
  /** ISO 8601 instant. */
  readonly createdAt: string;
}

export interface ConsentView {
  readonly type: ConsentType;
  readonly textVersion: string;
  readonly channel: ConsentChannel;
  /** ISO 8601 instant. */
  readonly givenAt: string;
  /** Display name of the loan officer who recorded it. */
  readonly recordedBy: string;
}

export interface ApplicationApplicantView {
  readonly id: string;
  readonly displayName: string;
  readonly customerReference: string;
  readonly ageYears: number;
}

/**
 * The rates the case's pinned product version holds for its decided grade, as stored
 * (decimal strings, percent). Read, never computed (ADR-001 R7): the approval
 * confirmation shows the monthly rate before an offer exists.
 */
export interface CasePricingView {
  /** Percent per month, for example "1.6000". */
  readonly monthlyAddOnRatePercent: string;
  /** Percent of the amount, for example "2.0000". */
  readonly processingFeeRatePercent: string;
}

/** GET /api/v1/applications/:id response body, and the body of POST /api/v1/applications. */
export interface ApplicationDetail {
  readonly id: string;
  readonly reference: string;
  readonly status: ApplicationStatus;
  /** Sent back by the console on later moves, so a stale page gets CONCURRENT_UPDATE. */
  readonly version: number;
  readonly applicant: ApplicationApplicantView;
  /** The product version the case was decided with, for example "Personal loan v1". */
  readonly productLabel: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declaredMonthlyIncome: string;
  readonly verifiedMonthlyIncome: string;
  readonly consents: readonly ConsentView[];
  /**
   * The automated decision, taken when the case was submitted. It never changes meaning: the outcome
   * banner, the "Outcome" fact and the booking checklist's "Auto-approved" or "Approved" label read it.
   */
  readonly decision: DecisionView;
  /**
   * The case's newest decision record: the same record as `decision` until a re-check (AIM-27), then
   * the latest re-check. Score, grade, reasons, recommended terms and approvability come from it.
   */
  readonly currentDecision: CurrentDecisionView;
  /** Every decision record, newest first. */
  readonly decisionRecords: readonly DecisionRecordSummaryView[];
  /** Newest first. */
  readonly history: readonly CaseEventView[];
  /** ISO 8601 instant. */
  readonly createdAt: string;
  /** Newest first. */
  readonly recommendations: readonly RecommendationView[];
  /** Newest first. */
  readonly approverDecisions: readonly ApproverDecisionView[];
  /** Null until the loan officer prepares it. */
  readonly offer: OfferView | null;
  /** Null until the borrower's acceptance is recorded. */
  readonly acceptance: AcceptanceView | null;
  /** Present for an approver only; null for every other role. */
  readonly viewerAuthority: ViewerAuthorityView | null;
  /** What this viewer may do to the case now. */
  readonly actions: CaseActions;
  /** The pinned product version's rates for the decided grade. Null when the decision has no grade. */
  readonly pricing: CasePricingView | null;
  /** Null until loan operations submits the booking. */
  readonly booking: BookingView | null;
  /**
   * Read from the simulated core with a deadline, for a case with a stored account number; null
   * otherwise. `unavailable` names the cause and the booked account number; the case is returned either way.
   */
  readonly loanAccount: LoanAccountView | null;
  /** Null until the payout is made. */
  readonly disbursement: DisbursementView | null;
  /** Null unless the case is BOOKED or DISBURSED. */
  readonly recordsAgree: RecordsAgreeView | null;
}
