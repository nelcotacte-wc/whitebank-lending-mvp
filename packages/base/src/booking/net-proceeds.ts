import type { LoanAccount } from '@whitebank-lending-mvp/contracts';
import { formatAmount, type MoneyDecimal, toDecimal } from '@whitebank-lending-mvp/core';

/** What the payout is made of: the money the borrower receives, and the fee kept out of it. */
export interface NetProceeds {
  /** Account principal minus the processing fee, as a 2-decimal string. */
  readonly netAmount: string;
  /** The account's processing fee, as a 2-decimal string. */
  readonly processingFee: string;
}

/** A principal and the processing fee kept out of it: an account's, or an accepted offer's (the core's quote). */
export interface PayoutFigures {
  readonly principal: string | MoneyDecimal;
  readonly processingFee: string | MoneyDecimal;
}

/** A decimal string is parsed (anything else is refused); a stored decimal is used as it is. */
function decimalOf(value: string | MoneyDecimal): MoneyDecimal {
  return typeof value === 'string' ? toDecimal(value) : value;
}

/**
 * Principal minus the processing fee, exact, through the money helper (design D5, ADR-003 R1). The one piece
 * of arithmetic behind the payout and the net proceeds shown before booking, so the two can never differ.
 */
export function netProceedsOfFigures(figures: PayoutFigures): NetProceeds {
  const principal = decimalOf(figures.principal);
  const processingFee = decimalOf(figures.processingFee);
  return { netAmount: formatAmount(principal.minus(processingFee)), processingFee: formatAmount(processingFee) };
}

/**
 * The net proceeds of a booked account (design D5, ADR-003 R1): principal minus the processing fee,
 * exact, from the account the core returned. Pure; the caller stores the result on the book attempt.
 */
export function netProceeds(account: LoanAccount): NetProceeds {
  return netProceedsOfFigures({ principal: account.principal, processingFee: account.processingFee });
}

/**
 * The net proceeds expected from an offer, before any account exists: the offer's amount (the principal the
 * core will book, as the accepted offer fixes it) minus the processing fee of the core's quote.
 */
export function offerNetProceeds(offer: { readonly amount: string | MoneyDecimal; readonly processingFee: string | MoneyDecimal }): NetProceeds {
  return netProceedsOfFigures({ principal: offer.amount, processingFee: offer.processingFee });
}
