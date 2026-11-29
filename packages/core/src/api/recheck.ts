import type {
  DecisionGrade,
  DecisionOutcome,
  DecisionReasonView,
  DecisionView,
  ServiceResultView,
  ServiceUnavailableCause,
  SimulatedServiceKey,
} from './applications';
import type { ReviewActorView } from './review';

// Framework-free types and wording for re-checking a case that was referred
// because a simulated service was unavailable (AIM-27; design D7). The API and
// the staff console both import them, so the same refusal reads the same way
// in both. Nothing here does arithmetic.

/** The services a loan officer can re-check, in the order the case page lists them. */
export const RECHECK_SERVICES: readonly SimulatedServiceKey[] = ['credit_bureau', 'kyc_aml'];

/** How staff name each service in re-check wording and on the action buttons. */
export const RECHECK_SERVICE_LABELS: Readonly<Record<SimulatedServiceKey, string>> = {
  credit_bureau: 'Credit bureau',
  kyc_aml: 'KYC/AML',
};

/**
 * POST /api/v1/applications/:id/recheck. `service` is the one simulated service to call again.
 * `version` is the case version the page was rendered from. The Idempotency-Key travels in its header.
 */
export interface RecheckRequest {
  readonly service: SimulatedServiceKey;
  readonly version: number;
}

/** Wording for the input problems and the refusal of the re-check step, defined once. */
export const RECHECK_MESSAGES = {
  // 422 field errors
  serviceRequired: 'Choose the service to re-check.',
  serviceInvalid: 'Choose the credit bureau or KYC/AML.',
  versionRequired: 'Send the version of the case you are looking at.',
  versionInvalid: 'The version must be a whole number.',
  // The detail of 409 RECHECK_NOT_AVAILABLE
  notAvailable:
    'A re-check is only for a referred case whose decision recorded this simulated service as unavailable.',
} as const;

/**
 * How a re-check's outcome reads on the case page. The reasons, if any, follow the line. None of the
 * lines reads as a status: the case stays "Referred for review".
 */
export const RECHECK_RESULT_TEXT: Readonly<Record<DecisionOutcome, (serviceLabel: string) => string>> = {
  AUTO_APPROVED: (serviceLabel) => `${serviceLabel} re-checked: no referral reasons remain`,
  REFERRED: (serviceLabel) => `${serviceLabel} re-checked: still referred`,
  AUTO_DECLINED: (serviceLabel) => `${serviceLabel} re-checked: found a reason to decline`,
};

/**
 * The detail of the 503 when the re-checked service is still down (decision-recheck: "Bureau still in outage").
 * @param serviceLabel One of {@link RECHECK_SERVICE_LABELS}.
 */
export function recheckUnavailableText(serviceLabel: string, cause: ServiceUnavailableCause): string {
  return `${serviceLabel} (simulated) is still unavailable (${cause}). Nothing was changed. Try again when it is back.`;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** How a decision record came about: the automated decision at submit, or a re-check of one service. */
export const DecisionRecordKind = {
  Automated: 'automated',
  Recheck: 'recheck',
} as const;
export type DecisionRecordKind = (typeof DecisionRecordKind)[keyof typeof DecisionRecordKind];

/** What distinguishes one decision record from another. Records form one line per case, ordered by `sequence`. */
export interface DecisionRecordMetaView {
  readonly id: string;
  readonly kind: DecisionRecordKind;
  /** 1 for the automated decision, 2 for the first re-check, and so on. */
  readonly sequence: number;
  /** The id of the record this one re-checks; null for the automated decision. */
  readonly supersedesId: string | null;
  /** The service this record re-checked; null for the automated decision. */
  readonly recheckedService: SimulatedServiceKey | null;
  /** The loan officer who asked for the re-check, with their role; null for the automated decision. */
  readonly requestedBy: ReviewActorView | null;
}

/** The case's newest decision record, in full: `ApplicationDetail.currentDecision`. */
export interface CurrentDecisionView extends DecisionView, DecisionRecordMetaView {}

/** One decision record in the newest-first list `ApplicationDetail.decisionRecords`. */
export interface DecisionRecordSummaryView extends DecisionRecordMetaView {
  readonly outcome: DecisionOutcome;
  /** Null when not scored. */
  readonly score: number | null;
  readonly grade: DecisionGrade | null;
  readonly reasons: readonly DecisionReasonView[];
  /** Every result carries `simulated: true` and its service's name. */
  readonly services: readonly ServiceResultView[];
  /** ISO 8601 instant. */
  readonly recordedAt: string;
}
