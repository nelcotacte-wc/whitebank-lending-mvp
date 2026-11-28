import type { LoanAccount } from '@whitebank-lending-mvp/contracts';
import { formatAmount, toDecimal } from '@whitebank-lending-mvp/core';

/** What the payout is made of: the money the borrower receives, and the fee kept out of it. */
export interface NetProceeds {
  /** Account principal minus the processing fee, as a 2-decimal string. */
  readonly netAmount: string;
  /** The account's processing fee, as a 2-decimal string. */
  readonly processingFee: string;
}

/**
 * The net proceeds of a booked account (design D5, ADR-003 R1): principal minus the processing fee,
 * exact, from the account the core returned. Pure; the caller stores the result on the book attempt.
 */
export function netProceeds(account: LoanAccount): NetProceeds {
  const principal = toDecimal(account.principal);
  const processingFee = toDecimal(account.processingFee);
  return { netAmount: formatAmount(principal.minus(processingFee)), processingFee: formatAmount(processingFee) };
}
