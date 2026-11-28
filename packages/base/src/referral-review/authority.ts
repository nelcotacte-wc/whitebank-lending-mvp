import { formatAmount, type MoneyDecimal, REVIEW_MESSAGES } from '@whitebank-lending-mvp/core';
import type { RiskGrade } from '../products/risk-grade';

// Pure authority rule for AIM-5 (design D3). No I/O: the caller reads the
// approver's authority and passes it in. The amount comparison goes through the
// money helper, never through JavaScript numbers.

/** An approver's limit and grades, as stored in `approval_authorities`. */
export interface AuthorityLimits {
  readonly maxAmount: MoneyDecimal;
  readonly grades: readonly RiskGrade[];
}

export const AuthorityShortfall = {
  /** The approver has no authority row. */
  NoAuthority: 'no_authority',
  AmountAboveLimit: 'amount_above_limit',
  GradeOutside: 'grade_outside',
} as const;
export type AuthorityShortfall = (typeof AuthorityShortfall)[keyof typeof AuthorityShortfall];

/** The answer of `authorityCovers`: covers, or why not, in one line for the page and in full for the 403's detail. */
export type AuthorityVerdict =
  | { readonly covers: true }
  | {
      readonly covers: false;
      readonly shortfall: AuthorityShortfall;
      /** One line for the case page, for example "₱480,000.00 is above your approval authority of ₱250,000.00." */
      readonly message: string;
      /** The `detail` of 403 AUTHORITY_EXCEEDED: the message plus who can decide the case. */
      readonly detail: string;
    };

/**
 * Whether the authority covers the amount being approved and the case's grade
 * (design D3, G-13): `amount <= maxAmount` and `grade` is one of the
 * authority's grades. With no authority it never covers. When both fail, the
 * amount is named first.
 */
export function authorityCovers(
  authority: AuthorityLimits | null,
  amount: MoneyDecimal,
  grade: RiskGrade,
): AuthorityVerdict {
  if (authority === null) {
    return {
      covers: false,
      shortfall: AuthorityShortfall.NoAuthority,
      message: REVIEW_MESSAGES.noAuthority,
      detail: REVIEW_MESSAGES.noAuthority,
    };
  }
  if (amount.greaterThan(authority.maxAmount)) {
    const shown = formatAmount(amount);
    const limit = formatAmount(authority.maxAmount);
    return {
      covers: false,
      shortfall: AuthorityShortfall.AmountAboveLimit,
      message: REVIEW_MESSAGES.amountAboveAuthority(shown, limit),
      detail: REVIEW_MESSAGES.amountAboveAuthorityDetail(shown, limit),
    };
  }
  if (!authority.grades.includes(grade)) {
    const grades = sortedGrades(authority.grades);
    return {
      covers: false,
      shortfall: AuthorityShortfall.GradeOutside,
      message: REVIEW_MESSAGES.gradeOutsideAuthority(grade, grades),
      detail: REVIEW_MESSAGES.gradeOutsideAuthorityDetail(grade, grades),
    };
  }
  return { covers: true };
}

/** Grades in letter order, so "A, B, C" reads the same whatever order they were stored in. */
export function sortedGrades(grades: readonly RiskGrade[]): RiskGrade[] {
  return [...grades].sort();
}
