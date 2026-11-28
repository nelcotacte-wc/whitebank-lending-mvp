import type { Disbursement, LoanAccount } from '@whitebank-lending-mvp/contracts';
import { type MismatchField, type MismatchLinePart, type MoneyDecimal, scheduleMismatchField, toDecimal } from '@whitebank-lending-mvp/core';
import type { Offer } from '../offers/offer.entity';

// Pure comparisons between records (design D6, ADR-003 R7). Amounts and rates are compared by value
// through the money helper, because the simulated services normalise their decimal strings ("43200.0"
// is "43200.00"). Value, maturity and due dates are never compared.

const LINE_PARTS: readonly MismatchLinePart[] = ['instalment', 'principalPart', 'interestPart'];

/** True when the stored figure and the returned decimal string are the same number. */
function sameNumber(stored: MoneyDecimal | string, returned: string): boolean {
  const left = typeof stored === 'string' ? toDecimal(stored) : stored;
  return left.equals(toDecimal(returned));
}

/**
 * The fields where the booked loan account differs from the offer it was booked from, in a stable order:
 * principal, tenor, both rates, interest, total of payments, processing fee, the line count, then for
 * each line (numbered from 1, over the lines both have) its instalment, principal part and interest part.
 * An empty list means they agree.
 */
export function compareBookedAccount(offer: Offer, account: LoanAccount): MismatchField[] {
  const differing: MismatchField[] = [];
  const figures: readonly (readonly [MismatchField, boolean])[] = [
    ['principal', sameNumber(offer.amount, account.principal)],
    ['tenorMonths', offer.tenorMonths === account.tenorMonths],
    ['monthlyAddOnRatePercent', sameNumber(offer.monthlyAddOnRate, account.monthlyAddOnRatePercent)],
    ['processingFeeRatePercent', sameNumber(offer.processingFeeRate, account.processingFeeRatePercent)],
    ['interest', sameNumber(offer.interest, account.interest)],
    ['totalOfPayments', sameNumber(offer.totalOfPayments, account.totalOfPayments)],
    ['processingFee', sameNumber(offer.processingFee, account.processingFee)],
    ['instalmentCount', offer.schedule.length === account.schedule.length],
  ];
  for (const [field, agrees] of figures) {
    if (!agrees) differing.push(field);
  }

  const sharedLines = Math.min(offer.schedule.length, account.schedule.length);
  for (let index = 0; index < sharedLines; index += 1) {
    const quoted = offer.schedule[index];
    const booked = account.schedule[index];
    if (quoted === undefined || booked === undefined) continue;
    for (const part of LINE_PARTS) {
      if (!sameNumber(quoted[part], booked[part])) {
        differing.push(scheduleMismatchField(index + 1, part));
      }
    }
  }
  return differing;
}

/** What the payout must have paid: the stored net amount, the booked account and the booking's destination. */
export interface ExpectedPayout {
  readonly netAmount: string;
  readonly accountNumber: string;
  readonly destinationAccount: string;
}

/**
 * The fields where the payout service's answer differs from what was asked: `amount` (by value, against
 * the stored net amount), `accountNumber` and `destination` (exact text: an account number is not a number).
 */
export function comparePayout(expected: ExpectedPayout, disbursement: Disbursement): MismatchField[] {
  const differing: MismatchField[] = [];
  if (!sameNumber(expected.netAmount, disbursement.amount)) differing.push('amount');
  if (expected.accountNumber !== disbursement.accountNumber) differing.push('accountNumber');
  if (expected.destinationAccount !== disbursement.destinationAccount) differing.push('destination');
  return differing;
}
