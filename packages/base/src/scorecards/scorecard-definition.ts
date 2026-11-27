/**
 * Content of a scorecard version (design D4). Ratios and the multiple are
 * decimal strings (ADR-001 R3): "0.25" means 25%. Points are integers.
 * v1 is final; a different shape or points means a new version.
 */
export interface ScorecardDefinition {
  readonly basePoints: number;
  /** Points per full year of credit history, up to maxYears. */
  readonly creditHistory: { readonly pointsPerYear: number; readonly maxYears: number };
  readonly fileDepth: { readonly full: number; readonly thin: number; readonly none: number };
  /** Ordered ascending. The first band whose `below` exceeds the ratio applies; `below: null` is the open top band. */
  readonly debtToIncome: readonly DebtToIncomeBand[];
  readonly employment: { readonly employed: number; readonly self_employed: number };
  readonly recentMissedPayment: { readonly yes: number; readonly no: number };
  readonly recommendedAmount: {
    /** Multiple of verified monthly income, as a decimal string. */
    readonly incomeMultiple: string;
    /** Recommended amounts round down to a multiple of this, a decimal string with two places. */
    readonly roundDownTo: string;
  };
}

export interface DebtToIncomeBand {
  readonly below: string | null;
  readonly points: number;
}
