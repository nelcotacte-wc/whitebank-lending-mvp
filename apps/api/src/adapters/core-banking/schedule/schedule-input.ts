import { toDecimal } from '@whitebank-lending-mvp/core';
import { AMOUNT_FORMAT, RATE_FORMAT } from '../../core-sim/decimal-format';
import { isValidIsoDate } from './due-dates';

export interface ScheduleInput {
  /** Decimal string, greater than zero, at most two decimal places, e.g. "120000.00". */
  readonly principal: string;
  /** Percent per month as a decimal string, 0 to 100, at most four decimal places, e.g. "1.6". */
  readonly monthlyAddOnRatePercent: string;
  /** Percent of principal as a decimal string, 0 to 100, at most four decimal places. */
  readonly processingFeeRatePercent: string;
  /** Whole months, 1 to 360. */
  readonly tenorMonths: number;
  /** YYYY-MM-DD, the date the loan is booked. */
  readonly valueDate: string;
}

export const ScheduleInputName = {
  Principal: 'principal',
  MonthlyAddOnRatePercent: 'monthlyAddOnRatePercent',
  ProcessingFeeRatePercent: 'processingFeeRatePercent',
  TenorMonths: 'tenorMonths',
  ValueDate: 'valueDate',
} as const;
export type ScheduleInputName = (typeof ScheduleInputName)[keyof typeof ScheduleInputName];

export const MAX_PRINCIPAL = '1000000000.00';
export const MAX_TENOR_MONTHS = 360;
const MAX_RATE_PERCENT = '100';

/** Names every input that is invalid, so the adapter can report INVALID_REQUEST for them. */
export class ScheduleInputError extends Error {
  constructor(readonly invalidInputs: readonly ScheduleInputName[]) {
    super(`Invalid schedule input: ${invalidInputs.join(', ')}`);
    this.name = 'ScheduleInputError';
  }
}

function isValidPrincipal(value: unknown): boolean {
  if (typeof value !== 'string' || !AMOUNT_FORMAT.test(value)) return false;
  const principal = toDecimal(value);
  return principal.greaterThan(0) && principal.lessThanOrEqualTo(MAX_PRINCIPAL);
}

function isValidRate(value: unknown): boolean {
  if (typeof value !== 'string' || !RATE_FORMAT.test(value)) return false;
  return toDecimal(value).lessThanOrEqualTo(MAX_RATE_PERCENT);
}

function isValidTenor(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_TENOR_MONTHS;
}

/** Names every invalid input, never the values. Empty when all are valid. Does not throw. */
export function invalidScheduleInputs(input: ScheduleInput): ScheduleInputName[] {
  const checks: ReadonlyArray<readonly [ScheduleInputName, boolean]> = [
    [ScheduleInputName.Principal, isValidPrincipal(input.principal)],
    [ScheduleInputName.MonthlyAddOnRatePercent, isValidRate(input.monthlyAddOnRatePercent)],
    [ScheduleInputName.ProcessingFeeRatePercent, isValidRate(input.processingFeeRatePercent)],
    [ScheduleInputName.TenorMonths, isValidTenor(input.tenorMonths)],
    [ScheduleInputName.ValueDate, isValidIsoDate(input.valueDate)],
  ];
  return checks.filter(([, isValid]) => !isValid).map(([name]) => name);
}

/** Throws ScheduleInputError listing every invalid input; returns nothing when all are valid. */
export function validateScheduleInput(input: ScheduleInput): void {
  const invalid = invalidScheduleInputs(input);
  if (invalid.length > 0) throw new ScheduleInputError(invalid);
}
