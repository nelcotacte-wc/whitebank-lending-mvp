import { formatAmount, roundToCentavo, toDecimal, type MoneyDecimal } from '@whitebank-lending-mvp/core';
import type { ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { checkReconciliation } from './check-reconciliation';
import { dueDatesFor, maturityDateFor } from './due-dates';
import { type ScheduleInput, validateScheduleInput } from './schedule-input';

export interface RepaymentSchedule {
  readonly interest: string;
  readonly totalOfPayments: string;
  readonly processingFee: string;
  readonly maturityDate: string;
  readonly lines: readonly ScheduleLine[];
}

const PERCENT = 100;

interface Shares {
  /** Each of the first count-1 shares: amount ÷ count, half-up to the centavo (ADR-001 R5). */
  readonly regular: MoneyDecimal;
  /** The last share: whatever is left of the amount. */
  readonly last: MoneyDecimal;
}

function splitWithRemainderLast(amount: MoneyDecimal, count: number): Shares {
  const regular = roundToCentavo(amount.dividedBy(count));
  return { regular, last: amount.minus(regular.times(count - 1)) };
}

/**
 * Add-on schedule for one loan (ADR-001 R4 to R8, and R4's rounding as set by the 2026-11-28
 * amendment: interest is rounded half-up to the centavo before the total is formed). Pure: the same
 * input always gives the same schedule. Throws ScheduleInputError for bad input and
 * ScheduleNotReconciledError if the result would not reconcile (R6), so a refused schedule is
 * never returned.
 */
export function calculateSchedule(input: ScheduleInput): RepaymentSchedule {
  validateScheduleInput(input);

  const principal = toDecimal(input.principal);
  const monthlyRate = toDecimal(input.monthlyAddOnRatePercent);
  const feeRate = toDecimal(input.processingFeeRatePercent);
  const { tenorMonths, valueDate } = input;

  // Rounded half-up to the centavo before the total is formed (ADR-001, 2026-11-28 amendment to R4).
  const interest = roundToCentavo(principal.times(monthlyRate).times(tenorMonths).dividedBy(PERCENT));
  const totalOfPayments = principal.plus(interest);
  const processingFee = roundToCentavo(principal.times(feeRate).dividedBy(PERCENT));

  const instalments = splitWithRemainderLast(totalOfPayments, tenorMonths);
  const principalParts = splitWithRemainderLast(principal, tenorMonths);

  const lines = dueDatesFor(valueDate, tenorMonths).map((dueDate, index): ScheduleLine => {
    const isLast = index === tenorMonths - 1;
    const instalment = isLast ? instalments.last : instalments.regular;
    const principalPart = isLast ? principalParts.last : principalParts.regular;
    return {
      instalmentNumber: index + 1,
      dueDate,
      instalment: formatAmount(instalment),
      principalPart: formatAmount(principalPart),
      interestPart: formatAmount(instalment.minus(principalPart)),
    };
  });

  const schedule: RepaymentSchedule = {
    interest: formatAmount(interest),
    totalOfPayments: formatAmount(totalOfPayments),
    processingFee: formatAmount(processingFee),
    maturityDate: maturityDateFor(valueDate, tenorMonths),
    lines,
  };
  checkReconciliation({ principal: formatAmount(principal), ...schedule });
  return schedule;
}
