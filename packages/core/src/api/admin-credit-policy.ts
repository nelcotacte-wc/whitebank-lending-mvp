// Framework-free response types for the admin console's read-only Credit policy page (AIM-35, design D3).
// Money and rates are exact decimal strings (ADR-001); rates and the processing fee are percents. The rule set
// and the scorecard are typed projections of the stored definitions, not the stored JSON, so a key added to a
// definition later does not reach the page unless a projection names it.

/** One monthly add-on rate. */
export interface CreditPolicyGradeRateView {
  readonly grade: string;
  /** Percent per month as a decimal string, for example "1.2000". */
  readonly monthlyRate: string;
}

export interface CreditPolicyProductView {
  readonly code: string;
  /** For example "Personal loan v1". */
  readonly name: string;
  readonly version: number;
  readonly minAmount: string;
  readonly maxAmount: string;
  readonly autoApprovalLimit: string;
  readonly minTenorMonths: number;
  readonly maxTenorMonths: number;
  /** Percent of principal as a decimal string, for example "2.0000". */
  readonly processingFeeRate: string;
  readonly gradeRates: readonly CreditPolicyGradeRateView[];
}

/** A rule that stops an application. `description` is fixed text built in code. */
export interface CreditPolicyKnockoutView {
  readonly description: string;
}

/** A condition that sends an application to a person. `threshold` is a decimal-string ratio, or null when there is none. */
export interface CreditPolicyReferralTriggerView {
  readonly description: string;
  readonly threshold: string | null;
}

export interface CreditPolicyGradeMinimumView {
  readonly grade: string;
  readonly minScore: number;
}

export interface CreditPolicyRuleSetView {
  /** For example "Rule set v1". */
  readonly name: string;
  /** For example "v1". */
  readonly version: string;
  readonly knockouts: readonly CreditPolicyKnockoutView[];
  readonly referralTriggers: readonly CreditPolicyReferralTriggerView[];
  readonly bands: {
    /** Scores at or above this approve. */
    readonly approveFromScore: number;
    /** Scores at or above this and below the approve score are referred. */
    readonly referFromScore: number;
  };
  /** The lowest score for each grade. */
  readonly gradeMinimumScores: readonly CreditPolicyGradeMinimumView[];
}

/**
 * The ratio bound of a scorecard line: "below" means the ratio is under `value`, "from" means the ratio is `value`
 * or higher. `value` is the decimal string exactly as stored, for example "0.25".
 */
export interface CreditPolicyScorecardBoundView {
  readonly kind: 'below' | 'from';
  readonly value: string;
}

/**
 * One line of a scorecard factor: a condition and its points (an integer, negative when it takes points away).
 * `label` is the plain-text description and the fallback; `bound` is the structure for a ratio line, null for
 * a line with no ratio bound.
 */
export interface CreditPolicyScorecardPointsView {
  readonly label: string;
  readonly bound: CreditPolicyScorecardBoundView | null;
  readonly points: number;
}

export interface CreditPolicyScorecardFactorView {
  readonly label: string;
  readonly points: readonly CreditPolicyScorecardPointsView[];
}

export interface CreditPolicyScorecardView {
  /** For example "Scorecard v1". */
  readonly name: string;
  readonly version: string;
  readonly basePoints: number;
  readonly factors: readonly CreditPolicyScorecardFactorView[];
  /** How the recommended amount is worked out: a multiple of income, rounded down. Decimal strings. */
  readonly recommendedAmount: {
    readonly incomeMultiple: string;
    readonly roundDownTo: string;
  };
}

/** GET /api/v1/admin/credit-policy response body: what a new decision would use (the newest versions). */
export interface AdminCreditPolicyView {
  readonly product: CreditPolicyProductView;
  readonly ruleSet: CreditPolicyRuleSetView;
  readonly scorecard: CreditPolicyScorecardView;
}
