import { MoneyDecimal, toDecimal } from '@whitebank-lending-mvp/core';
import { calculateSchedule } from './calculate-schedule';

/** Every personal loan v1 grade rate, percent per month. */
const V1_RATES = ['1.2', '1.4', '1.6', '1.8', '2.0'] as const;
const TENORS = Array.from({ length: 31 }, (_, index) => index + 6); // 6 to 36
const PRINCIPALS = ['20000.00', '20000.03', '20001.25', '120001.00', '500000.00'] as const;
const VALUE_DATE = '2026-12-31';

function sum(amounts: readonly string[]): MoneyDecimal {
  return amounts.reduce((total, amount) => total.plus(toDecimal(amount)), new MoneyDecimal(0));
}

describe('schedule reconciliation over every v1 rate, tenor and principal', () => {
  it.each(V1_RATES)('reconciles with no negative part at %s% a month', (rate) => {
    let checked = 0;
    for (const principal of PRINCIPALS) {
      for (const tenorMonths of TENORS) {
        const schedule = calculateSchedule({
          principal,
          monthlyAddOnRatePercent: rate,
          processingFeeRatePercent: '2.0',
          tenorMonths,
          valueDate: VALUE_DATE,
        });
        const context = `${principal} @ ${rate}% x ${tenorMonths}`;

        // Recomputed here with plain sums, independent of checkReconciliation.
        expect({ context, value: sum(schedule.lines.map((line) => line.instalment)).toFixed(2) }).toEqual({
          context,
          value: schedule.totalOfPayments,
        });
        expect({ context, value: sum(schedule.lines.map((line) => line.principalPart)).toFixed(2) }).toEqual({
          context,
          value: toDecimal(principal).toFixed(2),
        });
        expect({ context, value: sum(schedule.lines.map((line) => line.interestPart)).toFixed(2) }).toEqual({
          context,
          value: schedule.interest,
        });
        expect({
          context,
          total: toDecimal(principal).plus(toDecimal(schedule.interest)).toFixed(2),
        }).toEqual({ context, total: schedule.totalOfPayments });

        const negativeParts = schedule.lines.filter(
          (line) => toDecimal(line.principalPart).isNegative() || toDecimal(line.interestPart).isNegative(),
        );
        expect({ context, negativeParts }).toEqual({ context, negativeParts: [] });
        expect(schedule.lines).toHaveLength(tenorMonths);
        expect(schedule.maturityDate).toBe(schedule.lines[tenorMonths - 1]?.dueDate);
        checked += 1;
      }
    }
    expect(checked).toBe(PRINCIPALS.length * TENORS.length);
  });

  it('keeps the last instalment within a few centavos of the others', () => {
    for (const principal of PRINCIPALS) {
      for (const tenorMonths of TENORS) {
        const { lines } = calculateSchedule({
          principal,
          monthlyAddOnRatePercent: '1.6',
          processingFeeRatePercent: '2.0',
          tenorMonths,
          valueDate: VALUE_DATE,
        });
        const gap = toDecimal(lines[tenorMonths - 1]?.instalment ?? 'missing').minus(toDecimal(lines[0]?.instalment ?? 'missing')).abs();
        expect(gap.lessThanOrEqualTo('0.50')).toBe(true);
      }
    }
  });
});
