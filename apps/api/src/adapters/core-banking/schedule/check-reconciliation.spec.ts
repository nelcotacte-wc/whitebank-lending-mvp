import type { ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { calculateSchedule } from './calculate-schedule';
import {
  checkReconciliation,
  type ReconcilableSchedule,
  ScheduleNotReconciledError,
  UnreconciledPart,
} from './check-reconciliation';

/** A good 3-month schedule: principal 300.00, interest 30.00, total 330.00. */
function goodSchedule(): { -readonly [K in keyof ReconcilableSchedule]: ReconcilableSchedule[K] } {
  return {
    principal: '300.00',
    interest: '30.00',
    totalOfPayments: '330.00',
    lines: [
      { instalmentNumber: 1, dueDate: '2027-01-15', instalment: '110.00', principalPart: '100.00', interestPart: '10.00' },
      { instalmentNumber: 2, dueDate: '2027-02-15', instalment: '110.00', principalPart: '100.00', interestPart: '10.00' },
      { instalmentNumber: 3, dueDate: '2027-03-15', instalment: '110.00', principalPart: '100.00', interestPart: '10.00' },
    ],
  };
}

function withLine(lines: readonly ScheduleLine[], index: number, change: Partial<ScheduleLine>): ScheduleLine[] {
  return lines.map((line, position) => (position === index ? { ...line, ...change } : line));
}

function failureOf(schedule: ReconcilableSchedule): ScheduleNotReconciledError {
  try {
    checkReconciliation(schedule);
  } catch (error) {
    if (error instanceof ScheduleNotReconciledError) return error;
    throw error;
  }
  throw new Error('Expected the schedule to be refused');
}

describe('checkReconciliation', () => {
  it('accepts a schedule that reconciles', () => {
    expect(() => checkReconciliation(goodSchedule())).not.toThrow();
  });

  it('accepts a calculated schedule', () => {
    const schedule = calculateSchedule({
      principal: '120000.00',
      monthlyAddOnRatePercent: '1.6',
      processingFeeRatePercent: '2',
      tenorMonths: 36,
      valueDate: '2026-12-15',
    });
    expect(() => checkReconciliation({ principal: '120000.00', ...schedule })).not.toThrow();
  });

  it('refuses instalments one centavo short of the total, naming the instalment sum', () => {
    const schedule = goodSchedule();
    const short = { ...schedule, lines: withLine(schedule.lines, 2, { instalment: '109.99' }) };
    const error = failureOf(short);
    expect(error.part).toBe(UnreconciledPart.InstalmentSum);
    expect(error.message).toContain('instalment_sum');
  });

  it('refuses instalments one centavo over the total', () => {
    const schedule = goodSchedule();
    const over = { ...schedule, lines: withLine(schedule.lines, 0, { instalment: '110.01' }) };
    expect(failureOf(over).part).toBe(UnreconciledPart.InstalmentSum);
  });

  it('refuses principal parts that do not sum to the principal', () => {
    const schedule = goodSchedule();
    const off = { ...schedule, lines: withLine(schedule.lines, 2, { principalPart: '99.99', interestPart: '10.01' }) };
    expect(failureOf(off).part).toBe(UnreconciledPart.PrincipalSum);
  });

  it('refuses interest parts that do not sum to the interest', () => {
    const schedule = goodSchedule();
    const off = { ...schedule, interest: '30.01' };
    expect(failureOf(off).part).toBe(UnreconciledPart.InterestSum);
  });

  it('refuses a negative interest part, naming it and its instalment', () => {
    const schedule = goodSchedule();
    const negative = {
      ...schedule,
      lines: withLine(withLine(schedule.lines, 1, { interestPart: '-0.01', principalPart: '110.01' }), 2, {
        interestPart: '10.01',
        principalPart: '99.99',
      }),
    };
    const error = failureOf(negative);
    expect(error.part).toBe(UnreconciledPart.NegativeInterestPart);
    expect(error.instalmentNumber).toBe(2);
  });

  it('refuses a negative principal part, naming it and its instalment', () => {
    const schedule = goodSchedule();
    const negative = {
      ...schedule,
      lines: withLine(withLine(schedule.lines, 2, { principalPart: '-0.01', interestPart: '110.01' }), 0, {
        principalPart: '100.01',
        interestPart: '9.99',
      }),
    };
    const error = failureOf(negative);
    expect(error.part).toBe(UnreconciledPart.NegativePrincipalPart);
    expect(error.instalmentNumber).toBe(3);
  });

  it('refuses a schedule with no lines', () => {
    expect(failureOf({ ...goodSchedule(), lines: [] }).part).toBe(UnreconciledPart.InstalmentSum);
  });

  it('is its own error type and carries no amounts', () => {
    const schedule = goodSchedule();
    const error = failureOf({ ...schedule, lines: withLine(schedule.lines, 2, { instalment: '109.99' }) });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ScheduleNotReconciledError');
    expect(error.message).not.toMatch(/\d+\.\d{2}/);
  });
});
