import type { Disbursement, LoanAccount, ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { type MismatchField, type MismatchLinePart, type MoneyDecimal, scheduleMismatchField, toDecimal } from '@whitebank-lending-mvp/core';
import type { Offer } from '../offers/offer.entity';
import { netProceedsOfFigures } from './net-proceeds';

// Pure comparisons between records (design D6, ADR-003 R7). Amounts and rates are compared by value
// through the money helper, because the simulated services normalise their decimal strings ("43200.0"
// is "43200.00"). Value, maturity and due dates are never compared.

const LINE_PARTS: readonly MismatchLinePart[] = ['instalment', 'principalPart', 'interestPart'];

/**
 * The part of a loan account the comparison reads: the figures and every line's money parts. The core's
 * `LoanAccount` and the case page's `LoanAccountDetailView` both fit, so the page compares the account it
 * already read instead of asking the core again.
 */
export type ComparableAccount = Pick<
  LoanAccount,
  'principal' | 'tenorMonths' | 'monthlyAddOnRatePercent' | 'processingFeeRatePercent' | 'interest' | 'totalOfPayments' | 'processingFee'
> & { readonly schedule: readonly Pick<ScheduleLine, 'instalment' | 'principalPart' | 'interestPart'>[] };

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
export function compareBookedAccount(offer: Offer, account: ComparableAccount): MismatchField[] {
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

/** The amount and tenor the offer had to carry: the decision's recommended terms, or the approver's approved terms. */
export interface ApprovedTerms {
  readonly amount: MoneyDecimal | string;
  readonly tenorMonths: number;
}

/**
 * The fields where the offer differs from the terms it was made from, in this order: `amount`, `tenorMonths`.
 * The database already refuses an offer with other terms, so this reads as a check of the stored records.
 */
export function compareApprovedTerms(terms: ApprovedTerms, offer: Pick<Offer, 'amount' | 'tenorMonths'>): MismatchField[] {
  const differing: MismatchField[] = [];
  if (!sameNumber(offer.amount, typeof terms.amount === 'string' ? terms.amount : terms.amount.toFixed(2))) differing.push('amount');
  if (offer.tenorMonths !== terms.tenorMonths) differing.push('tenorMonths');
  return differing;
}

/** What a payout attempt stored: the fields its own comparison found different, and the amount the service paid. */
export interface PayoutRecord {
  readonly mismatchFields: readonly string[] | null;
  readonly disbursedAmount: MoneyDecimal | null;
}

const PAYOUT_FIELDS: readonly MismatchField[] = ['amount', 'accountNumber', 'destination'];

/**
 * The fields where a payout the service made differs from the booked account, in this order: `amount`,
 * `accountNumber`, `destination`. A payout attempt keeps the fields its own comparison found different (the
 * payout service's answer is not stored whole), so those are carried forward; the amount is also checked
 * again against the account read now (principal minus fee) when the account could be read.
 */
export function comparePayoutRecord(payout: PayoutRecord, account: Pick<ComparableAccount, 'principal' | 'processingFee'> | null): MismatchField[] {
  const stored = new Set(payout.mismatchFields ?? []);
  const differing = new Set<MismatchField>(PAYOUT_FIELDS.filter((field) => stored.has(field)));
  if (account !== null && payout.disbursedAmount !== null) {
    const { netAmount } = netProceedsOfFigures(account);
    if (!payout.disbursedAmount.equals(toDecimal(netAmount))) differing.add('amount');
  }
  return PAYOUT_FIELDS.filter((field) => differing.has(field));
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
