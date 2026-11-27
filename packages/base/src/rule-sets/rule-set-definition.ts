import type { RiskGrade } from '../products/risk-grade';

/**
 * Content of a rule set version (design D7). Ratios are decimal strings in
 * fields named for their unit (maxRatio, maxVariance): "0.40" means 40%.
 * v1 is final; a different shape means a new version.
 */
export interface RuleSetDefinition {
  readonly knockouts: readonly KnockoutRule[];
  readonly referralTriggers: readonly ReferralTrigger[];
  readonly bands: { readonly approveMinScore: number; readonly referMinScore: number };
  readonly grades: readonly { readonly grade: RiskGrade; readonly minScore: number }[];
}

export type KnockoutRule =
  | { readonly id: 'age'; readonly minAge: number; readonly maxAge: number }
  | { readonly id: 'sanctions' }
  | { readonly id: 'existing_default' };

export type ReferralTrigger =
  | { readonly id: 'dti'; readonly maxRatio: string }
  | { readonly id: 'income_mismatch'; readonly maxVariance: string }
  | { readonly id: 'thin_file' }
  | { readonly id: 'above_auto_limit' }
  | { readonly id: 'refer_band' };
