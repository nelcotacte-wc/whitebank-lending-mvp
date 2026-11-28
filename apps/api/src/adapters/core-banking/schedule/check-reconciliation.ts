import { MoneyDecimal, toDecimal } from '@whitebank-lending-mvp/core';
import type { ScheduleLine } from '@whitebank-lending-mvp/contracts';

/** The fields a schedule is checked against (ADR-001 R6). Amounts are decimal strings. */
export interface ReconcilableSchedule {
  readonly principal: string;
  readonly interest: string;
  readonly totalOfPayments: string;
  readonly lines: readonly ScheduleLine[];
}

export const UnreconciledPart = {
  InstalmentSum: 'instalment_sum',
  PrincipalSum: 'principal_sum',
  InterestSum: 'interest_sum',
  NegativePrincipalPart: 'negative_principal_part',
  NegativeInterestPart: 'negative_interest_part',
} as const;
export type UnreconciledPart = (typeof UnreconciledPart)[keyof typeof UnreconciledPart];

/**
 * A schedule failed ADR-001 R6. Usually that is a defect in the calculation. It is also reachable
 * from terms too small to split (for example a principal of 1.00 over 36 months leaves a
 * negative part), and then the terms are the cause (design D4): the adapter reports that case as
 * INVALID_REQUEST naming `schedule`. It is deliberately not a ServiceRejectedError itself. The
 * message names the part only; it carries no amounts.
 */
export class ScheduleNotReconciledError extends Error {
  constructor(
    readonly part: UnreconciledPart,
    /** Set for the negative-part failures: the numbered line that has the negative part. */
    readonly instalmentNumber?: number,
  ) {
    super(
      instalmentNumber === undefined
        ? `Schedule does not reconcile: ${part}`
        : `Schedule does not reconcile: ${part} on instalment ${instalmentNumber}`,
    );
    this.name = 'ScheduleNotReconciledError';
  }
}

function sumOf(amounts: readonly string[]): MoneyDecimal {
  return amounts.reduce((sum, amount) => sum.plus(toDecimal(amount)), new MoneyDecimal(0));
}

function checkNoNegativePart(lines: readonly ScheduleLine[]): void {
  for (const line of lines) {
    if (toDecimal(line.principalPart).isNegative()) {
      throw new ScheduleNotReconciledError(UnreconciledPart.NegativePrincipalPart, line.instalmentNumber);
    }
    if (toDecimal(line.interestPart).isNegative()) {
      throw new ScheduleNotReconciledError(UnreconciledPart.NegativeInterestPart, line.instalmentNumber);
    }
  }
}

/**
 * Throws ScheduleNotReconciledError unless, to the centavo, the instalments sum to the total of
 * payments, the principal parts to the principal and the interest parts to the interest, and no
 * part is negative. A negative part is reported first, because it names a line, not just a sum.
 */
export function checkReconciliation(schedule: ReconcilableSchedule): void {
  checkNoNegativePart(schedule.lines);
  if (!sumOf(schedule.lines.map((line) => line.instalment)).equals(toDecimal(schedule.totalOfPayments))) {
    throw new ScheduleNotReconciledError(UnreconciledPart.InstalmentSum);
  }
  if (!sumOf(schedule.lines.map((line) => line.principalPart)).equals(toDecimal(schedule.principal))) {
    throw new ScheduleNotReconciledError(UnreconciledPart.PrincipalSum);
  }
  if (!sumOf(schedule.lines.map((line) => line.interestPart)).equals(toDecimal(schedule.interest))) {
    throw new ScheduleNotReconciledError(UnreconciledPart.InterestSum);
  }
}
