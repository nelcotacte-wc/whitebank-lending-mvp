import type { LoanQuote, LoanQuoteRequest, ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { formatAmount, type MoneyDecimal, type OfferScheduleLineView, toDecimal } from '@whitebank-lending-mvp/core';
import type { OfferBasisTerms } from './offer-basis';
import type { NewOffer } from './offers.repository';

// Pure steps of preparing an offer (design D4, ADR-004 R1). Lending sends terms to the
// simulated core and stores what it returns; it computes no figure. The only arithmetic
// here is comparing the quote's echo of the terms with what was sent, by value.

/** The terms an offer is made on: where they came from, and the rates the pinned product holds for the grade. */
export interface OfferTerms extends OfferBasisTerms {
  /** Percent a month, from `loan_product_grade_rates`. */
  readonly monthlyAddOnRate: MoneyDecimal;
  /** Percent of the amount, from the product. */
  readonly processingFeeRate: MoneyDecimal;
}

/** The quote request for the terms: decimal strings with the core's scales (amounts 2, rates 4). */
export function quoteRequestFor(terms: OfferTerms): LoanQuoteRequest {
  return {
    principal: formatAmount(terms.amount),
    tenorMonths: terms.tenorMonths,
    monthlyAddOnRatePercent: terms.monthlyAddOnRate.toFixed(4),
    processingFeeRatePercent: terms.processingFeeRate.toFixed(4),
  };
}

/**
 * The quote did not describe the terms that were sent: a defect in the core, not something the user
 * can fix, so it is a plain Error (500) and nothing is stored. The message names the fields, never the values.
 */
export class QuoteMismatchError extends Error {
  constructor(readonly fields: readonly string[]) {
    super(`The simulated core's quote does not match the terms sent (${fields.join(', ')})`);
    this.name = 'QuoteMismatchError';
  }
}

/**
 * A sanity check, not a computation: the quote must echo the principal, tenor and rates it was asked
 * for, carry one schedule line per month, make every instalment before the last equal to the first
 * (`regularInstalments`; the offer stores line 1 as the regular instalment), and have its instalments
 * add up to its total of payments (`totalOfPayments`). Amounts and rates are compared by value ("1.6"
 * equals "1.6000"), because the core normalises them. Nothing compared here is stored from the sum.
 *
 * @throws QuoteMismatchError when any of them differs.
 */
export function checkQuoteEcho(request: LoanQuoteRequest, quote: LoanQuote): void {
  const mismatched: string[] = [];
  if (!sameDecimal(request.principal, quote.principal)) mismatched.push('principal');
  if (request.tenorMonths !== quote.tenorMonths) mismatched.push('tenorMonths');
  if (!sameDecimal(request.monthlyAddOnRatePercent, quote.monthlyAddOnRatePercent)) mismatched.push('monthlyAddOnRatePercent');
  if (!sameDecimal(request.processingFeeRatePercent, quote.processingFeeRatePercent)) mismatched.push('processingFeeRatePercent');
  const [first] = quote.schedule;
  if (quote.schedule.length !== request.tenorMonths) {
    mismatched.push('schedule');
  } else if (first !== undefined) {
    if (quote.schedule.slice(0, -1).some((line) => !sameDecimal(line.instalment, first.instalment))) mismatched.push('regularInstalments');
    const sum = quote.schedule.reduce((total, line) => total.plus(toDecimal(line.instalment)), toDecimal('0'));
    if (!sum.equals(toDecimal(quote.totalOfPayments))) mismatched.push('totalOfPayments');
  }
  if (mismatched.length > 0) {
    throw new QuoteMismatchError(mismatched);
  }
}

function sameDecimal(left: string, right: string): boolean {
  return toDecimal(left).equals(toDecimal(right));
}

/** The regular instalment (line 1; the core makes lines 1 to n-1 equal), the final one (line n) and the count (ADR-004 R1). */
export function readInstalments(schedule: readonly ScheduleLine[]): {
  readonly regularInstalment: MoneyDecimal;
  readonly finalInstalment: MoneyDecimal;
  readonly instalmentCount: number;
} {
  const first = schedule[0];
  const last = schedule[schedule.length - 1];
  if (first === undefined || last === undefined) {
    throw new QuoteMismatchError(['schedule']);
  }
  return { regularInstalment: toDecimal(first.instalment), finalInstalment: toDecimal(last.instalment), instalmentCount: schedule.length };
}

/** The whole schedule as the core returned it, line by line. */
function scheduleAsReturned(schedule: readonly ScheduleLine[]): OfferScheduleLineView[] {
  return schedule.map((line) => ({
    instalmentNumber: line.instalmentNumber,
    dueDate: line.dueDate,
    instalment: line.instalment,
    principalPart: line.principalPart,
    interestPart: line.interestPart,
  }));
}

/**
 * The offer row to store: the terms, and every figure, date and the schedule exactly as the quote
 * returned them. The quote's rates are not used; the terms' own are (the database checks them against
 * the pinned product).
 */
export function offerFromQuote(
  terms: OfferTerms,
  quote: LoanQuote,
  context: { readonly tenantId: string; readonly applicationId: string; readonly preparedBy: string },
): NewOffer {
  return {
    ...context,
    basis: terms.basis,
    approvalDecisionId: terms.approvalDecisionId,
    amount: terms.amount,
    tenorMonths: terms.tenorMonths,
    grade: terms.grade,
    monthlyAddOnRate: terms.monthlyAddOnRate,
    processingFeeRate: terms.processingFeeRate,
    interest: toDecimal(quote.interest),
    totalOfPayments: toDecimal(quote.totalOfPayments),
    processingFee: toDecimal(quote.processingFee),
    ...readInstalments(quote.schedule),
    valueDate: quote.valueDate,
    maturityDate: quote.maturityDate,
    schedule: scheduleAsReturned(quote.schedule),
    quoteProvider: quote.provider,
    quoteReference: quote.reference,
  };
}
