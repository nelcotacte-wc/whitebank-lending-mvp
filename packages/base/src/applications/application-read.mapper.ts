import type { CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import {
  type AcceptanceView,
  type ApplicationApplicantView,
  type ApplicationDetail,
  type ApplicationSummary,
  ApplicationStatus,
  type ApproverDecisionView,
  type BookingExceptionRow,
  type BookingExceptionView,
  type BookingView,
  type CaseEventActorView,
  type CaseEventChangesView,
  type CaseActions,
  type CaseEventView,
  type CasePricingView,
  type ConsentView,
  type CurrentDecisionView,
  type DecisionRecordMetaView,
  type DecisionRecordSummaryView,
  type DecisionView,
  type DisbursementView,
  formatAmount,
  formatAmountOrNull,
  type LoanAccountView,
  type OfferDifferenceView,
  type OfferView,
  type ReasonInstance,
  type RecordsAgreeView,
  type RecommendationView,
  renderReason,
  REVIEW_MESSAGES,
  REVIEW_REASON_TEXT,
  Role,
  ROLE_LABELS,
  type ServiceResultView,
  toDecimal,
  type VersionsView,
  type ViewerAuthorityView,
} from '@whitebank-lending-mvp/core';
import type { Applicant } from '../applicants/applicant.entity';
import type { CaseEvent } from '../application-lifecycle/case-event.entity';
import { type AttemptSummary, canRetryBooking, canRetryDisbursement } from '../booking/booking-read-rules';
import { offerNetProceeds } from '../booking/net-proceeds';
import { type RecheckableRecord, recheckableServices } from '../decision-recheck/recheck-rules';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import type { DecisionEvaluation, DecisionInput, StoredDecision, Unavailable } from '../decisioning/engine/types';
import { storedParts } from '../decisioning/stored-parts';
import type { OfferAcceptance } from '../offers/offer-acceptance.entity';
import type { Offer } from '../offers/offer.entity';
import type { ApprovalDecision } from '../referral-review/approval-decision.entity';
import { sortedGrades } from '../referral-review/authority';
import type { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import type { LoanProduct } from '../products/loan-product.entity';
import type { Recommendation } from '../referral-review/recommendation.entity';
import type { RuleSet } from '../rule-sets/rule-set.entity';
import type { Scorecard } from '../scorecards/scorecard.entity';
import type { ApplicationConsent } from './application-consent.entity';
import type { Application } from './application.entity';

// Pure mapping from stored rows to the API views of packages/core (design D7).
// No I/O, so the wording and the actor rule are unit-tested without a database.

/** Shown for history entries the system made (the automated decision). */
export const SYSTEM_ACTOR: CaseEventActorView = {
  kind: 'system',
  displayName: 'System (automated decision)',
  roleLabel: 'System',
};

/** Shown when a staff user's name cannot be found. Staff users are never deleted, so this is a safeguard. */
export const UNKNOWN_STAFF_NAME = 'Unknown staff user';

const BUREAU_SERVICE_NAME = 'Credit bureau';
const KYC_AML_SERVICE_NAME = 'KYC/AML screening';

export function productLabel(product: Pick<LoanProduct, 'name' | 'version'>): string {
  return `${product.name} v${product.version}`;
}

export function versionsOf(
  product: Pick<LoanProduct, 'name' | 'version'>,
  ruleSet: Pick<RuleSet, 'version'>,
  scorecard: Pick<Scorecard, 'version'>,
  engineVersion: string,
): VersionsView {
  return { product: productLabel(product), ruleSet: ruleSet.version, scorecard: scorecard.version, engine: engineVersion };
}

function bureauView(outcome: DecisionInput['services']['creditBureau']): ServiceResultView {
  if (outcome.status === 'unavailable') {
    return unavailableView('credit_bureau', BUREAU_SERVICE_NAME, outcome);
  }
  const report: CreditBureauReport = outcome.result;
  return {
    service: 'credit_bureau',
    serviceName: BUREAU_SERVICE_NAME,
    simulated: true,
    provider: report.provider,
    availability: 'available',
    cause: null,
    reference: report.reference,
    details: {
      fileDepth: report.fileDepth,
      tradeLines: report.tradeLines,
      creditHistoryYears: report.creditHistoryYears,
      existingDefault: report.existingDefault,
      recentMissedPayment: report.recentMissedPayment,
      monthlyObligations: report.monthlyObligations,
    },
    at: report.producedAt,
  };
}

function kycAmlView(outcome: DecisionInput['services']['kycAml']): ServiceResultView {
  if (outcome.status === 'unavailable') {
    return unavailableView('kyc_aml', KYC_AML_SERVICE_NAME, outcome);
  }
  const result: KycAmlResult = outcome.result;
  return {
    service: 'kyc_aml',
    serviceName: KYC_AML_SERVICE_NAME,
    simulated: true,
    provider: result.provider,
    availability: 'available',
    cause: null,
    reference: result.reference,
    details: {
      identityVerified: result.identityVerified,
      sanctionsMatch: result.sanctionsMatch !== null,
      sanctionsList: result.sanctionsMatch?.list ?? null,
      sanctionsEntry: result.sanctionsMatch?.entryName ?? null,
    },
    at: result.producedAt,
  };
}

/** A failed call is stored with its cause, its simulated provider and the time it failed (design D5). */
function unavailableView(service: ServiceResultView['service'], serviceName: string, outcome: Unavailable): ServiceResultView {
  return {
    service,
    serviceName,
    simulated: true,
    provider: outcome.provider,
    availability: 'unavailable',
    cause: outcome.cause,
    reference: null,
    details: {},
    at: outcome.at,
  };
}

function reasonViews(evaluation: DecisionEvaluation): DecisionView['reasons'] {
  return evaluation.reasons.map((reason: ReasonInstance) => ({ code: reason.code, text: renderReason(reason) }));
}

/** The label of a stored role. A role this build does not know is shown as stored, never invented. */
function storedRoleLabel(role: string): string {
  return Object.hasOwn(ROLE_LABELS, role) ? ROLE_LABELS[role as Role] : role;
}

/** What tells one record of a case's line from another: its kind, place in the line, and for a re-check, who asked. */
function toRecordMeta(record: DecisionRecord, staffNames: ReadonlyMap<string, string>): DecisionRecordMetaView {
  return {
    id: record.id,
    kind: record.kind,
    sequence: record.sequence,
    supersedesId: record.supersedesId,
    recheckedService: record.recheckedService,
    requestedBy:
      record.requestedByUserId === null
        ? null
        : {
            displayName: staffNames.get(record.requestedByUserId) ?? UNKNOWN_STAFF_NAME,
            roleLabel: storedRoleLabel(record.requestedByRole ?? ''),
          },
  };
}

export function toDecisionView(
  record: DecisionRecord,
  product: Pick<LoanProduct, 'name' | 'version'>,
  ruleSet: Pick<RuleSet, 'version'>,
  scorecard: Pick<Scorecard, 'version'>,
): DecisionView {
  const { inputs, services, evaluation } = storedParts(record);
  const recordedAt = record.recordedAt.toISOString();
  return {
    outcome: record.outcome,
    score: record.score,
    grade: record.grade,
    reasons: reasonViews(evaluation),
    recommendedTerms: evaluation.recommendedTerms,
    inputs,
    services: [bureauView(services.creditBureau), kycAmlView(services.kycAml)],
    derived: evaluation.derived,
    rules: evaluation.rules,
    scoreBreakdown: evaluation.scoreBreakdown,
    versions: versionsOf(product, ruleSet, scorecard, record.engineVersion),
    recordedAt,
  };
}

/** The case's newest record in full: the automated view plus what marks the record (AIM-27, design D7). */
export function toCurrentDecisionView(
  record: DecisionRecord,
  product: Pick<LoanProduct, 'name' | 'version'>,
  ruleSet: Pick<RuleSet, 'version'>,
  scorecard: Pick<Scorecard, 'version'>,
  staffNames: ReadonlyMap<string, string>,
): CurrentDecisionView {
  return { ...toDecisionView(record, product, ruleSet, scorecard), ...toRecordMeta(record, staffNames) };
}

/** One record of the case's newest-first list. Every service result is labelled simulated with its service's name. */
export function toDecisionRecordSummaryView(
  record: DecisionRecord,
  staffNames: ReadonlyMap<string, string>,
): DecisionRecordSummaryView {
  const { services, evaluation } = storedParts(record);
  return {
    ...toRecordMeta(record, staffNames),
    outcome: record.outcome,
    score: record.score,
    grade: record.grade,
    reasons: reasonViews(evaluation),
    services: [bureauView(services.creditBureau), kycAmlView(services.kycAml)],
    recordedAt: record.recordedAt.toISOString(),
  };
}

/** The stored decision as replay reads it. */
export function toStoredDecision(record: DecisionRecord, versions: VersionsView): StoredDecision {
  const { inputs, services, evaluation } = storedParts(record);
  return {
    engineVersion: record.engineVersion,
    outcome: record.outcome,
    score: record.score,
    grade: record.grade,
    reasonCodes: record.reasonCodes,
    inputs,
    serviceResults: services,
    evaluation: { recommendedTerms: evaluation.recommendedTerms },
    versions,
  };
}

/** Text of the first reason, or null for a decision with none. */
export function firstReasonText(record: Pick<DecisionRecord, 'evaluation'>): string | null {
  const reasons = (record.evaluation as unknown as Partial<DecisionEvaluation>).reasons ?? [];
  const [first] = reasons;
  return first ? renderReason(first) : null;
}

type ChangeValue = string | number | null;

function changeValue(value: unknown): ChangeValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    return value;
  }
  return typeof value === 'boolean' ? String(value) : JSON.stringify(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function valuesOf(source: unknown): Record<string, ChangeValue> {
  return isRecord(source) ? Object.fromEntries(Object.entries(source).map(([key, value]) => [key, changeValue(value)])) : {};
}

/** History entries store what a move changed as `{ before: {...}, after: {...} }`; anything else reads as no changes. */
export function toChangesView(changes: unknown): CaseEventChangesView {
  if (!isRecord(changes)) {
    return { before: {}, after: {} };
  }
  return { before: valuesOf(changes.before), after: valuesOf(changes.after) };
}

/** System rows have no user and no role; staff rows read the user's name and role label (design D7). */
export function toCaseEventView(event: CaseEvent, staffNames: ReadonlyMap<string, string>): CaseEventView {
  const actor: CaseEventActorView =
    event.actorType === 'system' || event.actorRole === null
      ? SYSTEM_ACTOR
      : {
          kind: 'staff',
          displayName: (event.actorUserId ? staffNames.get(event.actorUserId) : undefined) ?? UNKNOWN_STAFF_NAME,
          roleLabel: ROLE_LABELS[event.actorRole],
        };
  return {
    sequence: event.sequence,
    occurredAt: event.occurredAt.toISOString(),
    actor,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    reason: event.reason,
    changes: toChangesView(event.changes),
  };
}

export function toConsentView(consent: ApplicationConsent, staffNames: ReadonlyMap<string, string>): ConsentView {
  return {
    type: consent.consentType,
    textVersion: consent.textVersion,
    channel: consent.channel,
    givenAt: consent.givenAt.toISOString(),
    recordedBy: staffNames.get(consent.recordedBy) ?? UNKNOWN_STAFF_NAME,
  };
}

/**
 * One recommendation as the case page shows it. Only a loan officer can make
 * one (the REFERRED to RECOMMENDED row names that role alone), so the role
 * label is the loan officer's.
 */
export function toRecommendationView(
  recommendation: Recommendation,
  staffNames: ReadonlyMap<string, string>,
): RecommendationView {
  return {
    id: recommendation.id,
    sequence: recommendation.sequence,
    decision: recommendation.decision,
    amount: formatAmountOrNull(recommendation.amount),
    tenorMonths: recommendation.tenorMonths,
    matchesAutomated: recommendation.matchesAutomated,
    reasonCode: recommendation.reasonCode,
    reasonText: recommendation.reasonCode === null ? null : REVIEW_REASON_TEXT[recommendation.reasonCode],
    note: recommendation.note,
    recommender: {
      displayName: staffNames.get(recommendation.recommenderId) ?? UNKNOWN_STAFF_NAME,
      roleLabel: ROLE_LABELS[Role.LoanOfficer],
    },
    createdAt: recommendation.createdAt.toISOString(),
  };
}

/**
 * One approver decision as the case page shows it. Only an approver can make
 * one (the moves out of RECOMMENDED name that role alone), so the role label is
 * the approver's. An approval shows the authority it was checked against, as
 * stored with it, not the approver's current authority (G-23).
 */
export function toApproverDecisionView(
  decision: ApprovalDecision,
  staffNames: ReadonlyMap<string, string>,
): ApproverDecisionView {
  const { authorityMaxAmount, authorityGrades } = decision;
  return {
    id: decision.id,
    recommendationId: decision.recommendationId,
    decision: decision.decision,
    amount: formatAmountOrNull(decision.amount),
    tenorMonths: decision.tenorMonths,
    grade: decision.grade,
    authority:
      authorityMaxAmount !== null && authorityGrades !== null
        ? { maxAmount: formatAmount(authorityMaxAmount), grades: sortedGrades(authorityGrades) }
        : null,
    reasonCode: decision.reasonCode,
    reasonText: decision.reasonCode === null ? null : REVIEW_REASON_TEXT[decision.reasonCode],
    note: decision.note,
    approver: {
      displayName: staffNames.get(decision.approverId) ?? UNKNOWN_STAFF_NAME,
      roleLabel: ROLE_LABELS[Role.Approver],
    },
    createdAt: decision.createdAt.toISOString(),
  };
}

/** What the case's offer looks like to the actions: whether one was prepared, and whether the case has terms to offer. */
export interface OfferActionState {
  readonly offerPrepared: boolean;
  /** False for an auto-approved case whose decision recommended no amount; true otherwise. */
  readonly hasTermsToOffer: boolean;
}

/** The booking and the viewer, for the actions that depend on who made the booking: maker is not checker. */
export interface BookingActionState {
  readonly makerId: string;
  readonly viewerId: string;
}

/** What `toCaseActions` reads: the viewer's role, the case's status, its offer, and its booking and attempts when it has them. */
export interface CaseActionsInput {
  readonly role: Role;
  readonly status: ApplicationStatus;
  readonly offer: OfferActionState;
  /** The case's booking with the viewer; null (or absent) when no booking has been submitted. */
  readonly booking?: BookingActionState | null;
  readonly attempts?: readonly AttemptSummary[];
  /** The case's current decision (its newest record); absent means no re-check is offered. */
  readonly current?: RecheckableRecord | null;
}

/**
 * What the API would accept now from this viewer, by role and status: the loan
 * officer's `recommend` on a REFERRED case, the approver's `decide` on a
 * RECOMMENDED one, and the loan officer's `prepareOffer` (an AUTO_APPROVED or
 * APPROVED case with terms and no offer) and `acceptOffer` (the same statuses,
 * with an offer), and loan operations' `submitBooking` (an OFFER_ACCEPTED case with no booking
 * yet), the supervisor's `checkBooking` (a BOOKING_PENDING_CHECK case whose maker is someone else), and loan operations'
 * `retryBooking` and `retryDisbursement` (a latest attempt that got no answer), and the loan officer's `recheck`
 * (the services a REFERRED case's current decision recorded as unavailable). The record-level refusals (the recommender deciding, an
 * authority that does not cover the case) stay with the API and the viewer's
 * authority.
 */
export function toCaseActions({ role, status, offer, booking = null, attempts = [], current = null }: CaseActionsInput): CaseActions {
  const offerable =
    role === Role.LoanOfficer && (status === ApplicationStatus.AutoApproved || status === ApplicationStatus.Approved);
  return {
    recommend: role === Role.LoanOfficer && status === ApplicationStatus.Referred,
    decide: role === Role.Approver && status === ApplicationStatus.Recommended,
    prepareOffer: offerable && !offer.offerPrepared && offer.hasTermsToOffer,
    acceptOffer: offerable && offer.offerPrepared,
    submitBooking: role === Role.LoanOperations && status === ApplicationStatus.OfferAccepted && booking === null,
    // A supervisor other than the maker can check a booking that is waiting for it. Without the booking, the maker is unknown, so no.
    checkBooking:
      role === Role.LoanOperationsSupervisor &&
      status === ApplicationStatus.BookingPendingCheck &&
      booking !== null &&
      booking.makerId !== booking.viewerId,
    // Only loan operations retries, and only an attempt that got no answer (`unavailable`); the retry endpoints decide the same.
    retryBooking: canRetryBooking(role, status, attempts),
    retryDisbursement: canRetryDisbursement(role, status, attempts),
    // The services the re-check endpoint would accept from this viewer now: the one rule, in recheck-rules.
    recheck: current === null ? [] : recheckableServices({ role, status, current }),
  };
}

/**
 * How the offer differs from the request, in staff words, or null when it is what was asked for. An
 * offer that carries the automated decision's recommended terms says so (a lower amount is "supported
 * by verified income"); any other offer is an approver's counter-offer.
 */
export function offerDifference(
  offer: Pick<Offer, 'amount' | 'tenorMonths'>,
  request: Pick<Application, 'amount' | 'tenorMonths'>,
  recommended: { readonly amount: string | null; readonly tenorMonths: number } | null,
): OfferDifferenceView | null {
  const amountDiffers = !offer.amount.equals(request.amount);
  const tenorDiffers = offer.tenorMonths !== request.tenorMonths;
  if (!amountDiffers && !tenorDiffers) {
    return null;
  }
  const requestedAmount = formatAmount(request.amount);
  const isRecommendedTerms =
    recommended !== null &&
    recommended.amount !== null &&
    toDecimal(recommended.amount).equals(offer.amount) &&
    recommended.tenorMonths === offer.tenorMonths;
  let text: string;
  if (!isRecommendedTerms) {
    text = REVIEW_MESSAGES.offerIsCounterOffer(requestedAmount, request.tenorMonths);
  } else if (amountDiffers && !tenorDiffers && offer.amount.lessThan(request.amount)) {
    text = REVIEW_MESSAGES.offerLowerThanRequested(formatAmount(offer.amount), requestedAmount);
  } else {
    text = REVIEW_MESSAGES.offerIsRecommendedTerms(requestedAmount, request.tenorMonths);
  }
  return { requestedAmount, requestedTenorMonths: request.tenorMonths, amountDiffers, tenorDiffers, text };
}

/** The offer as the API returns it: every figure as the core quoted it, labelled simulated (ADR-004 R1, R2). */
export function toOfferView(
  offer: Offer,
  difference: OfferDifferenceView | null,
  staffNames: ReadonlyMap<string, string>,
): OfferView {
  return {
    id: offer.id,
    basis: offer.basis,
    amount: formatAmount(offer.amount),
    tenorMonths: offer.tenorMonths,
    grade: offer.grade,
    monthlyAddOnRatePercent: offer.monthlyAddOnRate.toFixed(4),
    processingFeeRatePercent: offer.processingFeeRate.toFixed(4),
    interest: formatAmount(offer.interest),
    totalOfPayments: formatAmount(offer.totalOfPayments),
    processingFee: formatAmount(offer.processingFee),
    // Principal less fee, by the function the payout uses (ADR-003 R1), so the figure shown before booking is the one paid.
    netProceeds: offerNetProceeds(offer).netAmount,
    regularInstalment: formatAmount(offer.regularInstalment),
    finalInstalment: formatAmount(offer.finalInstalment),
    instalmentCount: offer.instalmentCount,
    valueDate: offer.valueDate,
    maturityDate: offer.maturityDate,
    schedule: offer.schedule,
    quoteProvider: offer.quoteProvider,
    quoteReference: offer.quoteReference,
    simulated: true,
    preparedBy: {
      displayName: staffNames.get(offer.preparedBy) ?? UNKNOWN_STAFF_NAME,
      roleLabel: ROLE_LABELS[Role.LoanOfficer],
    },
    preparedAt: offer.createdAt.toISOString(),
    differenceFromRequest: difference,
  };
}

/** The borrower's acceptance, with the simulated e-signature that recorded it. Only a loan officer records one. */
export function toAcceptanceView(
  acceptance: OfferAcceptance,
  applicantName: string,
  staffNames: ReadonlyMap<string, string>,
): AcceptanceView {
  return {
    id: acceptance.id,
    offerId: acceptance.offerId,
    acceptedByName: applicantName,
    recordedBy: {
      displayName: staffNames.get(acceptance.recordedBy) ?? UNKNOWN_STAFF_NAME,
      roleLabel: ROLE_LABELS[Role.LoanOfficer],
    },
    signatureReference: acceptance.signatureReference,
    signatureProvider: acceptance.signatureProvider,
    simulated: true,
    signedAt: acceptance.signedAt.toISOString(),
  };
}

/**
 * The pinned product version's stored rates for the decided grade, as the
 * strings the columns hold (scale 4). Null when the decision has no grade.
 * Nothing is computed here (ADR-001 R7).
 */
export function toPricingView(
  product: Pick<LoanProduct, 'processingFeeRate'>,
  gradeRate: Pick<LoanProductGradeRate, 'monthlyAddOnRate'> | null,
): CasePricingView | null {
  if (gradeRate === null) {
    return null;
  }
  return {
    monthlyAddOnRatePercent: gradeRate.monthlyAddOnRate.toFixed(4),
    processingFeeRatePercent: product.processingFeeRate.toFixed(4),
  };
}

export function toSummary(
  application: Application,
  applicant: Pick<Applicant, 'fullName' | 'customerRef'>,
  decision: Pick<DecisionRecord, 'grade' | 'evaluation'> | undefined,
): ApplicationSummary {
  return {
    id: application.id,
    reference: application.reference,
    applicantName: applicant.fullName,
    customerReference: applicant.customerRef,
    amount: formatAmount(application.amount),
    tenorMonths: application.tenorMonths,
    status: application.status,
    grade: decision?.grade ?? null,
    firstReason: decision ? firstReasonText(decision) : null,
    createdAt: application.createdAt.toISOString(),
  };
}

/** A summary row of the booking exceptions list: the case summary and why it is listed. */
export function toBookingExceptionRow(
  application: Application,
  applicant: Pick<Applicant, 'fullName' | 'customerRef'>,
  decision: Pick<DecisionRecord, 'grade' | 'evaluation'> | undefined,
  bookingException: BookingExceptionView,
): BookingExceptionRow {
  return { ...toSummary(application, applicant, decision), bookingException };
}

export function toDetail(parts: {
  readonly application: Application;
  readonly applicant: Pick<Applicant, 'id' | 'fullName' | 'customerRef'>;
  /** The automated decision: it never changes meaning, the banner and the booking checklist read it. */
  readonly decision: DecisionView;
  /** The case's newest decision record; the same record as `decision` until a re-check. */
  readonly currentDecision: CurrentDecisionView;
  /** Every decision record, newest first. */
  readonly decisionRecords: readonly DecisionRecordSummaryView[];
  readonly consents: readonly ConsentView[];
  /** Oldest first, as the repository returns them; the detail lists them newest first. */
  readonly events: readonly CaseEventView[];
  readonly productLabel: string;
  /** Newest first, as the repository returns them. */
  readonly recommendations: readonly RecommendationView[];
  /** Newest first. */
  readonly approverDecisions: readonly ApproverDecisionView[];
  /** Present for an approver only. */
  readonly viewerAuthority: ViewerAuthorityView | null;
  readonly actions: CaseActions;
  /** Null when the decision has no grade. */
  readonly pricing: CasePricingView | null;
  /** Null until the loan officer prepares it. */
  readonly offer: OfferView | null;
  /** Null until the borrower's acceptance is recorded. */
  readonly acceptance: AcceptanceView | null;
  /** Null until loan operations submits the booking. */
  readonly booking: BookingView | null;
  /** Null unless an account number is stored for the case (design D9). */
  readonly loanAccount: LoanAccountView | null;
  /** Null until a payout succeeded. */
  readonly disbursement: DisbursementView | null;
  /** Null unless the case is BOOKED or DISBURSED. */
  readonly recordsAgree: RecordsAgreeView | null;
}): ApplicationDetail {
  const { application, applicant } = parts;
  const applicantView: ApplicationApplicantView = {
    id: applicant.id,
    displayName: applicant.fullName,
    customerReference: applicant.customerRef,
    ageYears: parts.decision.inputs.ageYears,
  };
  return {
    id: application.id,
    reference: application.reference,
    status: application.status,
    version: application.version,
    applicant: applicantView,
    productLabel: parts.productLabel,
    amount: formatAmount(application.amount),
    tenorMonths: application.tenorMonths,
    declaredMonthlyIncome: formatAmount(application.declaredMonthlyIncome),
    verifiedMonthlyIncome: formatAmount(application.verifiedMonthlyIncome),
    consents: parts.consents,
    decision: parts.decision,
    currentDecision: parts.currentDecision,
    decisionRecords: parts.decisionRecords,
    history: [...parts.events].sort((a, b) => b.sequence - a.sequence),
    createdAt: application.createdAt.toISOString(),
    recommendations: parts.recommendations,
    approverDecisions: parts.approverDecisions,
    viewerAuthority: parts.viewerAuthority,
    actions: parts.actions,
    pricing: parts.pricing,
    offer: parts.offer,
    acceptance: parts.acceptance,
    booking: parts.booking,
    loanAccount: parts.loanAccount,
    disbursement: parts.disbursement,
    recordsAgree: parts.recordsAgree,
  };
}
