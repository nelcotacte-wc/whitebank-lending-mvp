import type { CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import type {
  DecisionGrade,
  DecisionInputsView,
  DecisionOutcome,
  DerivedValuesView,
  MoneyDecimal,
  ReasonCode,
  ReasonInstance,
  RecommendedTermsView,
  RuleResultView,
  ScoreBreakdownView,
  ServiceUnavailableCause,
  VersionsView,
} from '@whitebank-lending-mvp/core';

// Types of the pure decision engine (design D5). Everything here is JSON-safe:
// amounts and ratios are decimal strings, there are no Date or Decimal values,
// so a result can be stored in jsonb and read back unchanged.

/** A service answered. */
export interface Available<T> {
  readonly status: 'available';
  readonly result: T;
}

/**
 * A service gave no answer (simulated outage or timeout). The stored record
 * labels it like an answer: simulated, its provider and the time of the failure.
 */
export interface Unavailable {
  readonly status: 'unavailable';
  readonly cause: ServiceUnavailableCause;
  readonly simulated: true;
  /** Name of the simulated provider, as its adapter reports it. */
  readonly provider: string;
  /** ISO 8601 instant the call failed. */
  readonly at: string;
}

export type ServiceOutcome<T> = Available<T> | Unavailable;

export type BureauOutcome = ServiceOutcome<CreditBureauReport>;
export type KycAmlOutcome = ServiceOutcome<KycAmlResult>;

/**
 * What the engine decides on. `application` is the stored `inputs` block;
 * `services` is the stored `service_results`. `ageYears` and `decisionDate` are
 * computed by the caller, so a replay never depends on today's date.
 */
export interface DecisionInput {
  readonly application: DecisionInputsView;
  readonly services: {
    readonly creditBureau: BureauOutcome;
    readonly kycAml: KycAmlOutcome;
  };
}

/** The product limits the engine reads: decimal strings or MoneyDecimal values, never a JS number (ADR-001 R2). */
export interface DecisionProduct {
  readonly minAmount: string | MoneyDecimal;
  readonly autoApprovalLimit: string | MoneyDecimal;
}

/** Derived values, rule results, score breakdown, reasons and recommended terms (the record's `evaluation`). */
export interface DecisionEvaluation {
  readonly derived: DerivedValuesView;
  readonly rules: readonly RuleResultView[];
  readonly scoreBreakdown: ScoreBreakdownView | null;
  readonly reasons: readonly ReasonInstance[];
  /** Null when the decision is a decline. */
  readonly recommendedTerms: RecommendedTermsView | null;
}

export interface DecisionResult extends DecisionEvaluation {
  readonly engineVersion: string;
  readonly outcome: DecisionOutcome;
  /** Null when not scored (a knockout failed, or the bureau was unavailable). */
  readonly score: number | null;
  readonly grade: DecisionGrade | null;
  /** The codes of `reasons`, in the same order. Empty only for AUTO_APPROVED. */
  readonly reasonCodes: readonly ReasonCode[];
}

/** A decision record as replay reads it: the stored columns, decoded. */
export interface StoredDecision {
  readonly engineVersion: string;
  readonly outcome: DecisionOutcome;
  readonly score: number | null;
  readonly grade: DecisionGrade | null;
  readonly reasonCodes: readonly ReasonCode[];
  readonly inputs: DecisionInputsView;
  readonly serviceResults: DecisionInput['services'];
  /** Only `recommendedTerms` is compared; the rest is what the case page shows. */
  readonly evaluation: Pick<DecisionEvaluation, 'recommendedTerms'>;
  /** Labels of the versions the decision used, echoed in the replay result. */
  readonly versions: VersionsView;
}
