import { calculateSchedule } from './calculate-schedule';
import { ScheduleNotReconciledError } from './check-reconciliation';
import { ScheduleInputError, ScheduleInputName, type ScheduleInput } from './schedule-input';

const BASE_INPUT: ScheduleInput = {
  principal: '120000.00',
  monthlyAddOnRatePercent: '1.6000',
  processingFeeRatePercent: '2.0000',
  tenorMonths: 36,
  valueDate: '2026-12-15',
};

function invalidInputsOf(input: ScheduleInput): readonly string[] {
  try {
    calculateSchedule(input);
  } catch (error) {
    if (error instanceof ScheduleInputError) return error.invalidInputs;
    throw error;
  }
  throw new Error('Expected the input to be refused');
}

describe('calculateSchedule', () => {
  describe('ADR-001 worked example (120000.00, 1.6%, 36 months)', () => {
    const schedule = calculateSchedule(BASE_INPUT);

    it('has interest 69120.00, total 189120.00 and fee 2400.00', () => {
      expect(schedule.interest).toBe('69120.00');
      expect(schedule.totalOfPayments).toBe('189120.00');
      expect(schedule.processingFee).toBe('2400.00');
    });

    it('has 36 lines numbered 1 to 36', () => {
      expect(schedule.lines.map((line) => line.instalmentNumber)).toEqual(
        Array.from({ length: 36 }, (_, index) => index + 1),
      );
    });

    it('has instalments 1 to 35 of 5253.33 and instalment 36 of 5253.45', () => {
      expect(schedule.lines.slice(0, 35).map((line) => line.instalment)).toEqual(Array(35).fill('5253.33'));
      expect(schedule.lines[35]?.instalment).toBe('5253.45');
    });

    it('has principal parts 1 to 35 of 3333.33 and part 36 of 3333.45', () => {
      expect(schedule.lines.slice(0, 35).map((line) => line.principalPart)).toEqual(Array(35).fill('3333.33'));
      expect(schedule.lines[35]?.principalPart).toBe('3333.45');
    });

    it('has an interest part of 1920.00 on every line', () => {
      expect(schedule.lines.map((line) => line.interestPart)).toEqual(Array(36).fill('1920.00'));
    });

    it('matures on the 36th due date', () => {
      expect(schedule.lines[0]?.dueDate).toBe('2027-01-15');
      expect(schedule.lines[35]?.dueDate).toBe('2029-12-15');
      expect(schedule.maturityDate).toBe('2029-12-15');
    });
  });

  // The rounding rule is ADR-001's 2026-11-28 amendment to R4.
  describe('interest rounding (ADR-001 R4)', () => {
    it('rounds 1680.105 half-up to 1680.11 for 20001.25 at 1.4% over 6 months', () => {
      const schedule = calculateSchedule({ ...BASE_INPUT, principal: '20001.25', monthlyAddOnRatePercent: '1.4', tenorMonths: 6 });
      expect(schedule.interest).toBe('1680.11');
      expect(schedule.totalOfPayments).toBe('21681.36');
    });

    it('rounds 69120.576 to 69120.58 for 120001.00 at 1.6% over 36 months', () => {
      const schedule = calculateSchedule({ ...BASE_INPUT, principal: '120001.00' });
      expect(schedule.interest).toBe('69120.58');
      expect(schedule.totalOfPayments).toBe('189121.58');
    });

    it('rounds 1440.00216 down to 1440.00 for 20000.03 at 1.2% over 6 months', () => {
      const schedule = calculateSchedule({ ...BASE_INPUT, principal: '20000.03', monthlyAddOnRatePercent: '1.2', tenorMonths: 6 });
      expect(schedule.interest).toBe('1440.00');
    });
  });

  describe('remainder on the last line', () => {
    const schedule = calculateSchedule({
      ...BASE_INPUT,
      principal: '20000.03',
      monthlyAddOnRatePercent: '1.2000',
      tenorMonths: 6,
    });

    it('rounds instalments up so the last one is smaller: 5 x 3573.34 then 3573.33', () => {
      expect(schedule.totalOfPayments).toBe('21440.03');
      expect(schedule.lines.slice(0, 5).map((line) => line.instalment)).toEqual(Array(5).fill('3573.34'));
      expect(schedule.lines[5]?.instalment).toBe('3573.33');
    });

    it('splits principal as 5 x 3333.34 then 3333.33 with an interest part of 240.00 each', () => {
      expect(schedule.lines.slice(0, 5).map((line) => line.principalPart)).toEqual(Array(5).fill('3333.34'));
      expect(schedule.lines[5]?.principalPart).toBe('3333.33');
      expect(schedule.lines.map((line) => line.interestPart)).toEqual(Array(6).fill('240.00'));
    });
  });

  describe('processing fee (ADR-001 R8)', () => {
    it('rounds 400.005 half-up to 400.01 for 20000.25 at 2%', () => {
      expect(calculateSchedule({ ...BASE_INPUT, principal: '20000.25', tenorMonths: 6 }).processingFee).toBe('400.01');
    });

    it('is 0.00 for a zero fee rate', () => {
      expect(calculateSchedule({ ...BASE_INPUT, processingFeeRatePercent: '0' }).processingFee).toBe('0.00');
    });
  });

  describe('edge cases', () => {
    it('makes a single instalment of the whole total for a 1-month tenor', () => {
      const schedule = calculateSchedule({ ...BASE_INPUT, principal: '20000.00', monthlyAddOnRatePercent: '2', tenorMonths: 1 });
      expect(schedule.lines).toEqual([
        { instalmentNumber: 1, dueDate: '2027-01-15', instalment: '20400.00', principalPart: '20000.00', interestPart: '400.00' },
      ]);
      expect(schedule.maturityDate).toBe('2027-01-15');
    });

    it('has no interest and splits principal alone for a zero add-on rate', () => {
      const schedule = calculateSchedule({ ...BASE_INPUT, principal: '100.00', monthlyAddOnRatePercent: '0', tenorMonths: 3 });
      expect(schedule.interest).toBe('0.00');
      expect(schedule.lines.map((line) => line.instalment)).toEqual(['33.33', '33.33', '33.34']);
      expect(schedule.lines.map((line) => line.interestPart)).toEqual(['0.00', '0.00', '0.00']);
    });

    it('accepts the largest principal and the longest tenor at the highest rate', () => {
      const schedule = calculateSchedule({
        principal: '1000000000.00',
        monthlyAddOnRatePercent: '100',
        processingFeeRatePercent: '100',
        tenorMonths: 360,
        valueDate: '2026-12-15',
      });
      expect(schedule.interest).toBe('360000000000.00');
      expect(schedule.totalOfPayments).toBe('361000000000.00');
      expect(schedule.processingFee).toBe('1000000000.00');
      expect(schedule.lines).toHaveLength(360);
    });

    it('accepts a whole-peso principal written without decimals', () => {
      expect(calculateSchedule({ ...BASE_INPUT, principal: '120000' }).interest).toBe('69120.00');
    });

    it('clamps due dates from a month-end value date', () => {
      const schedule = calculateSchedule({ ...BASE_INPUT, valueDate: '2027-01-31', tenorMonths: 6 });
      expect(schedule.lines.map((line) => line.dueDate)).toEqual([
        '2027-02-28',
        '2027-03-31',
        '2027-04-30',
        '2027-05-31',
        '2027-06-30',
        '2027-07-31',
      ]);
      expect(schedule.maturityDate).toBe('2027-07-31');
    });

    it('is deterministic: the same input gives an equal schedule', () => {
      expect(calculateSchedule(BASE_INPUT)).toEqual(calculateSchedule(BASE_INPUT));
    });
  });

  describe('input validation', () => {
    it.each(['120000.001', '0.00', '0', '-5.00', '1000000000.01', '', 'abc', '1e5', ' 100.00', '100.'])(
      'refuses principal %j, naming the principal',
      (principal) => {
        expect(invalidInputsOf({ ...BASE_INPUT, principal })).toEqual([ScheduleInputName.Principal]);
      },
    );

    it('refuses a principal that is a number rather than a string', () => {
      expect(invalidInputsOf({ ...BASE_INPUT, principal: 120000 as unknown as string })).toEqual(['principal']);
    });

    it.each(['0.01', '1', '1000000000.00'])('accepts principal %j over one month', (principal) => {
      expect(() => calculateSchedule({ ...BASE_INPUT, principal, tenorMonths: 1 })).not.toThrow();
    });

    it('accepts the cap of 1000000000.00 over the longest tenor', () => {
      expect(() => calculateSchedule({ ...BASE_INPUT, principal: '1000000000.00', tenorMonths: 360 })).not.toThrow();
    });

    // Spec gap, reported to the product owner: a valid principal this small over this many months
    // makes the rounded principal parts overshoot (35 x 0.03 > 1.00), so the last part is negative
    // and R6 refuses the schedule. Personal loan v1 (minimum 20000.00) never gets here.
    it('refuses a valid but tiny principal over a long tenor as unreconciled, not as bad input', () => {
      expect(() => calculateSchedule({ ...BASE_INPUT, principal: '1.00', tenorMonths: 36 })).toThrow(
        ScheduleNotReconciledError,
      );
    });

    it.each(['1.00001', '100.0001', '-0.5', '101', 'x', ''])(
      'refuses add-on rate %j, naming the rate',
      (monthlyAddOnRatePercent) => {
        expect(invalidInputsOf({ ...BASE_INPUT, monthlyAddOnRatePercent })).toEqual(['monthlyAddOnRatePercent']);
      },
    );

    it.each(['2.00001', '100.0001', '-2', '100.5', 'x'])(
      'refuses fee rate %j, naming the fee rate',
      (processingFeeRatePercent) => {
        expect(invalidInputsOf({ ...BASE_INPUT, processingFeeRatePercent })).toEqual(['processingFeeRatePercent']);
      },
    );

    it.each(['0', '100', '100.0000', '0.0001'])('accepts a rate of %j', (rate) => {
      expect(() =>
        calculateSchedule({ ...BASE_INPUT, monthlyAddOnRatePercent: rate, processingFeeRatePercent: rate }),
      ).not.toThrow();
    });

    it.each([0, 361, 12.5, -1, Number.NaN, Number.POSITIVE_INFINITY])(
      'refuses tenor %p, naming the tenor',
      (tenorMonths) => {
        expect(invalidInputsOf({ ...BASE_INPUT, tenorMonths })).toEqual(['tenorMonths']);
      },
    );

    it('refuses a tenor that is a string', () => {
      expect(invalidInputsOf({ ...BASE_INPUT, tenorMonths: '12' as unknown as number })).toEqual(['tenorMonths']);
    });

    it.each([1, 360])('accepts tenor %p', (tenorMonths) => {
      expect(() => calculateSchedule({ ...BASE_INPUT, tenorMonths })).not.toThrow();
    });

    it.each(['2026-02-30', '2026-13-01', '15/12/2026', ''])('refuses value date %j, naming it', (valueDate) => {
      expect(invalidInputsOf({ ...BASE_INPUT, valueDate })).toEqual(['valueDate']);
    });

    it('lists every invalid input, not just the first', () => {
      const input: ScheduleInput = {
        principal: '0.00',
        monthlyAddOnRatePercent: '101',
        processingFeeRatePercent: '-1',
        tenorMonths: 0,
        valueDate: 'tomorrow',
      };
      expect(invalidInputsOf(input)).toEqual([
        'principal',
        'monthlyAddOnRatePercent',
        'processingFeeRatePercent',
        'tenorMonths',
        'valueDate',
      ]);
    });

    it('names the invalid inputs in the message and carries no values', () => {
      const error = (() => {
        try {
          calculateSchedule({ ...BASE_INPUT, principal: '120000.001' });
        } catch (caught) {
          return caught as ScheduleInputError;
        }
        throw new Error('Expected the input to be refused');
      })();
      expect(error.message).toBe('Invalid schedule input: principal');
      expect(error.name).toBe('ScheduleInputError');
    });
  });
});
