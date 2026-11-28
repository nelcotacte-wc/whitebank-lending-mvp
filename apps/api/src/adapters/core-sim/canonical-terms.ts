import type { LoanQuoteRequest } from '@whitebank-lending-mvp/contracts';
import { formatAmount, toDecimal } from '@whitebank-lending-mvp/core';
import { formatRate } from './decimal-format';

/** Loan terms in their one canonical text form: amounts to two places, rates to four. */
export interface CanonicalTerms {
  readonly principal: string;
  readonly tenorMonths: number;
  readonly monthlyAddOnRatePercent: string;
  readonly processingFeeRatePercent: string;
}

/**
 * The terms as the fingerprints and the quote result both show them, so "120000" and "120000.00"
 * are the same terms. Call it only on validated terms.
 */
export function canonicalTerms(terms: LoanQuoteRequest): CanonicalTerms {
  return {
    principal: formatAmount(toDecimal(terms.principal)),
    tenorMonths: terms.tenorMonths,
    monthlyAddOnRatePercent: formatRate(toDecimal(terms.monthlyAddOnRatePercent)),
    processingFeeRatePercent: formatRate(toDecimal(terms.processingFeeRatePercent)),
  };
}
