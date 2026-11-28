import type { ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { calculateSchedule, type RepaymentSchedule } from './calculate-schedule';
import { checkReconciliation, ScheduleNotReconciledError, UnreconciledPart } from './check-reconciliation';
import { ScheduleInputError, type ScheduleInput } from './schedule-input';

/**
 * Scenario tests for the repayment-schedule spec (change aim-7-8-simulated-core-and-disbursement).
 * Every expected figure is written out from the spec, never computed with the code under test.
 */

const VALUE_DATE = '2026-12-15';

function inputFor(overrides: Partial<ScheduleInput> = {}): ScheduleInput {
  return {
    principal: '120000.00',
    monthlyAddOnRatePercent: '1.6000',
    processingFeeRatePercent: '2.0000',
    tenorMonths: 36,
    valueDate: VALUE_DATE,
    ...overrides,
  };
}

/** Amounts as integer centavos, so sums are exact and independent of the code under test. */
function centavos(amount: string): bigint {
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(amount);
  if (!match) throw new Error(`Not an amount with two decimal places: ${amount}`);
  const value = BigInt(`${match[2]}${match[3]}`);
  return match[1] === '-' ? -value : value;
}

function sum(amounts: readonly string[]): bigint {
  return amounts.reduce((total, amount) => total + centavos(amount), 0n);
}

function inputErrorOf(input: ScheduleInput): ScheduleInputError {
  try {
    calculateSchedule(input);
  } catch (error) {
    if (error instanceof ScheduleInputError) return error;
    throw error;
  }
  throw new Error('Expected the schedule to be refused');
}

function reconciliationErrorOf(schedule: Parameters<typeof checkReconciliation>[0]): ScheduleNotReconciledError {
  try {
    checkReconciliation(schedule);
  } catch (error) {
    if (error instanceof ScheduleNotReconciledError) return error;
    throw error;
  }
  throw new Error('Expected the schedule to be refused');
}

function line(number: number, dueDate: string, instalment: string, principalPart: string, interestPart: string): ScheduleLine {
  return { instalmentNumber: number, dueDate, instalment, principalPart, interestPart };
}

describe('repayment-schedule: Interest is add-on and the total of payments is principal plus interest', () => {
  it('ADR-001 worked example', () => {
    const schedule = calculateSchedule(inputFor());

    expect(schedule.interest).toBe('69120.00');
    expect(schedule.totalOfPayments).toBe('189120.00');
  });

  it('Interest that is not a whole number of centavos rounds half-up', () => {
    const schedule = calculateSchedule(inputFor({ principal: '20001.25', monthlyAddOnRatePercent: '1.4000', tenorMonths: 6 }));

    expect(schedule.interest).toBe('1680.11');
    expect(schedule.totalOfPayments).toBe('21681.36');
  });

  it('a rate written without trailing zeros gives the same schedule as the four-place form', () => {
    expect(calculateSchedule(inputFor({ monthlyAddOnRatePercent: '1.6', processingFeeRatePercent: '2' }))).toEqual(calculateSchedule(inputFor()));
  });

  it('a monthly rate of 0 gives no interest and the total equals the principal', () => {
    const schedule = calculateSchedule(inputFor({ principal: '1200.00', monthlyAddOnRatePercent: '0', tenorMonths: 12 }));

    expect(schedule.interest).toBe('0.00');
    expect(schedule.totalOfPayments).toBe('1200.00');
    expect(sum(schedule.lines.map((l) => l.interestPart))).toBe(0n);
  });
});

describe('repayment-schedule: Instalments are rounded half-up with the remainder on the last', () => {
  it('ADR-001 worked example instalments', () => {
    const { lines } = calculateSchedule(inputFor());

    expect(lines).toHaveLength(36);
    expect(lines.slice(0, 35).map((l) => l.instalment)).toEqual(Array<string>(35).fill('5253.33'));
    expect(lines[35]?.instalment).toBe('5253.45');
  });

  it('Rounding up makes the last instalment smaller', () => {
    const schedule = calculateSchedule(inputFor({ principal: '20000.03', monthlyAddOnRatePercent: '1.2000', tenorMonths: 6 }));

    expect(schedule.interest).toBe('1440.00');
    expect(schedule.lines.slice(0, 5).map((l) => l.instalment)).toEqual(Array<string>(5).fill('3573.34'));
    expect(schedule.lines[5]?.instalment).toBe('3573.33');
  });

  it('a one-month loan has a single instalment equal to the total of payments', () => {
    const schedule = calculateSchedule(inputFor({ principal: '1000.00', monthlyAddOnRatePercent: '1.5', tenorMonths: 1 }));

    expect(schedule.lines).toHaveLength(1);
    expect(schedule.lines[0]?.instalment).toBe('1015.00');
    expect(schedule.lines[0]?.principalPart).toBe('1000.00');
    expect(schedule.lines[0]?.interestPart).toBe('15.00');
  });

  it('instalments are numbered from 1 in order', () => {
    const { lines } = calculateSchedule(inputFor({ tenorMonths: 6 }));

    expect(lines.map((l) => l.instalmentNumber)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('repayment-schedule: Principal and interest parts of each instalment', () => {
  it('ADR-001 worked example parts', () => {
    const { lines } = calculateSchedule(inputFor());

    expect(lines.slice(0, 35).map((l) => l.principalPart)).toEqual(Array<string>(35).fill('3333.33'));
    expect(lines[35]?.principalPart).toBe('3333.45');
    expect(lines.map((l) => l.interestPart)).toEqual(Array<string>(36).fill('1920.00'));
  });

  it('Parts when the last instalment is smaller', () => {
    const { lines } = calculateSchedule(inputFor({ principal: '20000.03', monthlyAddOnRatePercent: '1.2000', tenorMonths: 6 }));

    expect(lines.slice(0, 5).map((l) => l.principalPart)).toEqual(Array<string>(5).fill('3333.34'));
    expect(lines[5]?.principalPart).toBe('3333.33');
    expect(lines.map((l) => l.interestPart)).toEqual(Array<string>(6).fill('240.00'));
  });

  it('every interest part is the instalment minus its principal part', () => {
    const { lines } = calculateSchedule(inputFor({ principal: '20001.25', monthlyAddOnRatePercent: '1.4', tenorMonths: 6 }));

    for (const l of lines) {
      expect(centavos(l.interestPart)).toBe(centavos(l.instalment) - centavos(l.principalPart));
    }
  });
});

describe('repayment-schedule: The processing fee is the product fee rate of principal, rounded half-up', () => {
  it('ADR-001 worked example fee', () => {
    expect(calculateSchedule(inputFor({ principal: '120000.00', processingFeeRatePercent: '2.0000' })).processingFee).toBe('2400.00');
  });

  it('Fee on a half centavo rounds up', () => {
    const schedule = calculateSchedule(inputFor({ principal: '20000.25', processingFeeRatePercent: '2.0000', monthlyAddOnRatePercent: '1.2', tenorMonths: 6 }));

    expect(schedule.processingFee).toBe('400.01');
  });

  it('a fee rate of 0 gives a fee of 0.00', () => {
    expect(calculateSchedule(inputFor({ processingFeeRatePercent: '0' })).processingFee).toBe('0.00');
  });
});

describe('repayment-schedule: A schedule that does not reconcile is refused', () => {
  const REPRESENTATIVE_INPUTS: readonly ScheduleInput[] = [
    inputFor(),
    inputFor({ principal: '20001.25', monthlyAddOnRatePercent: '1.4000', tenorMonths: 6 }),
    inputFor({ principal: '20000.03', monthlyAddOnRatePercent: '1.2000', tenorMonths: 6 }),
    inputFor({ principal: '20000.25', processingFeeRatePercent: '2.0000', monthlyAddOnRatePercent: '1.2', tenorMonths: 6 }),
    inputFor({ tenorMonths: 6 }),
    inputFor({ valueDate: '2027-01-31', tenorMonths: 6 }),
    inputFor({ principal: '1000000000.00', tenorMonths: 360, monthlyAddOnRatePercent: '2' }),
    inputFor({ principal: '0.01', tenorMonths: 1 }),
  ];

  const GRADE_RATES = ['1.2', '1.4', '1.6', '1.8', '2.0'] as const;
  const PRINCIPALS = ['20000.00', '20000.03', '20001.25', '120001.00', '500000.00', '99999.99'] as const;
  const GRID: readonly ScheduleInput[] = GRADE_RATES.flatMap((rate) =>
    PRINCIPALS.flatMap((principal) =>
      [6, 7, 11, 13, 24, 36].map((tenor) => inputFor({ principal, monthlyAddOnRatePercent: rate, tenorMonths: tenor })),
    ),
  );

  it.each([...REPRESENTATIVE_INPUTS, ...GRID].map((input) => [`${input.principal} @ ${input.monthlyAddOnRatePercent}% x ${input.tenorMonths}`, input] as const))(
    'Calculated schedules reconcile: %s',
    (_name, input) => {
      const schedule: RepaymentSchedule = calculateSchedule(input);

      expect(sum(schedule.lines.map((l) => l.instalment))).toBe(centavos(schedule.totalOfPayments));
      expect(sum(schedule.lines.map((l) => l.principalPart))).toBe(centavos(input.principal));
      expect(sum(schedule.lines.map((l) => l.interestPart))).toBe(centavos(schedule.interest));
      expect(schedule.lines.every((l) => centavos(l.principalPart) >= 0n && centavos(l.interestPart) >= 0n)).toBe(true);
      expect(() => checkReconciliation({ principal: input.principal, ...schedule })).not.toThrow();
    },
  );

  it('Instalments one centavo short', () => {
    const short = {
      principal: '300.00',
      interest: '30.00',
      totalOfPayments: '330.00',
      lines: [
        line(1, '2027-01-15', '110.00', '100.00', '10.00'),
        line(2, '2027-02-15', '110.00', '100.00', '10.00'),
        line(3, '2027-03-15', '109.99', '100.00', '9.99'),
      ],
    };

    const error = reconciliationErrorOf(short);

    expect(error.part).toBe(UnreconciledPart.InstalmentSum);
  });

  it('Negative interest part', () => {
    const negative = {
      principal: '300.00',
      interest: '30.00',
      totalOfPayments: '330.00',
      lines: [
        line(1, '2027-01-15', '110.00', '100.00', '10.00'),
        line(2, '2027-02-15', '110.00', '110.01', '-0.01'),
        line(3, '2027-03-15', '110.00', '89.99', '20.01'),
      ],
    };

    const error = reconciliationErrorOf(negative);

    expect(error.part).toBe(UnreconciledPart.NegativeInterestPart);
  });

  it('refuses a schedule whose principal parts are one centavo over the principal', () => {
    const over = {
      principal: '300.00',
      interest: '30.00',
      totalOfPayments: '330.00',
      lines: [
        line(1, '2027-01-15', '110.00', '100.01', '9.99'),
        line(2, '2027-02-15', '110.00', '100.00', '10.00'),
        line(3, '2027-03-15', '110.00', '100.00', '10.00'),
      ],
    };

    expect(reconciliationErrorOf(over).part).toBe(UnreconciledPart.PrincipalSum);
  });

  it('refuses a schedule with a negative principal part', () => {
    const negative = {
      principal: '300.00',
      interest: '30.00',
      totalOfPayments: '330.00',
      lines: [
        line(1, '2027-01-15', '110.00', '100.00', '10.00'),
        line(2, '2027-02-15', '110.00', '200.01', '-90.01'),
        line(3, '2027-03-15', '110.00', '-0.01', '110.01'),
      ],
    };

    expect(reconciliationErrorOf(negative).part).toMatch(/negative/);
  });

  it('terms that would leave the last principal part negative are refused when calculated, not returned', () => {
    // 1.00 over 36 months: 35 x 0.03 = 1.05 is more than the principal.
    expect(() => calculateSchedule(inputFor({ principal: '1.00', tenorMonths: 36 }))).toThrow(ScheduleNotReconciledError);
  });
});

describe('repayment-schedule: Schedule inputs are exact and within range', () => {
  describe('Too many decimal places', () => {
    it('refuses principal "120000.001", naming the principal', () => {
      expect(inputErrorOf(inputFor({ principal: '120000.001' })).invalidInputs).toEqual(['principal']);
    });

    it('refuses a monthly rate with five decimal places, naming the monthly rate', () => {
      expect(inputErrorOf(inputFor({ monthlyAddOnRatePercent: '1.60001' })).invalidInputs).toEqual(['monthlyAddOnRatePercent']);
    });

    it('refuses a fee rate with five decimal places, naming the fee rate', () => {
      expect(inputErrorOf(inputFor({ processingFeeRatePercent: '2.00001' })).invalidInputs).toEqual(['processingFeeRatePercent']);
    });
  });

  describe('Zero, negative or too large principal', () => {
    it.each(['0.00', '-5.00', '1000000000.01'])('refuses principal "%s", naming the principal', (principal) => {
      expect(inputErrorOf(inputFor({ principal })).invalidInputs).toEqual(['principal']);
    });

    it.each(['0', '0.0', '-0.01', '1000000000.001', '1000000001', '', ' 100.00', '1e5', '1,000.00', 'abc'])(
      'refuses the malformed or out-of-range principal "%s"',
      (principal) => {
        expect(inputErrorOf(inputFor({ principal })).invalidInputs).toContain('principal');
      },
    );

    it('refuses a principal that is a number rather than a decimal string', () => {
      expect(inputErrorOf(inputFor({ principal: 120000 as unknown as string })).invalidInputs).toContain('principal');
    });

    it.each(['1000000000.00', '1000000000', '0.01', '1'])('accepts the boundary principal "%s"', (principal) => {
      expect(() => calculateSchedule(inputFor({ principal, tenorMonths: 1 }))).not.toThrow();
    });
  });

  describe('Tenor that is not a whole number of months', () => {
    it.each([0, 361, 12.5])('refuses a tenor of %s, naming the tenor', (tenorMonths) => {
      expect(inputErrorOf(inputFor({ tenorMonths })).invalidInputs).toEqual(['tenorMonths']);
    });

    it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('refuses the tenor %s', (tenorMonths) => {
      expect(inputErrorOf(inputFor({ tenorMonths })).invalidInputs).toContain('tenorMonths');
    });

    it('refuses a tenor given as a string', () => {
      expect(inputErrorOf(inputFor({ tenorMonths: '12' as unknown as number })).invalidInputs).toContain('tenorMonths');
    });

    it.each([1, 360])('accepts the boundary tenor of %s months', (tenorMonths) => {
      expect(calculateSchedule(inputFor({ tenorMonths, principal: '1000000.00' })).lines).toHaveLength(tenorMonths);
    });
  });

  describe('Rates from 0 to 100 with at most four decimal places', () => {
    it.each(['-0.0001', '100.0001', '101', 'abc', ''])('refuses the monthly rate "%s", naming the monthly rate', (rate) => {
      expect(inputErrorOf(inputFor({ monthlyAddOnRatePercent: rate })).invalidInputs).toContain('monthlyAddOnRatePercent');
    });

    it.each(['-0.0001', '100.0001', '101', 'abc', ''])('refuses the fee rate "%s", naming the fee rate', (rate) => {
      expect(inputErrorOf(inputFor({ processingFeeRatePercent: rate })).invalidInputs).toContain('processingFeeRatePercent');
    });

    it.each(['0', '0.0000', '100', '100.0000', '1.2345'])('accepts the boundary rate "%s"', (rate) => {
      expect(() => calculateSchedule(inputFor({ principal: '100.00', tenorMonths: 1, monthlyAddOnRatePercent: rate, processingFeeRatePercent: rate }))).not.toThrow();
    });
  });

  it('names every invalid input at once', () => {
    const error = inputErrorOf(inputFor({ principal: '0.00', tenorMonths: 0, monthlyAddOnRatePercent: '101' }));

    expect([...error.invalidInputs].sort()).toEqual(['monthlyAddOnRatePercent', 'principal', 'tenorMonths']);
  });

  it('an error naming an input does not carry the offending value', () => {
    expect(inputErrorOf(inputFor({ principal: '120000.001' })).message).not.toContain('120000.001');
  });
});

describe('repayment-schedule: Due dates are monthly from the value date', () => {
  it('Value date mid-month', () => {
    const schedule = calculateSchedule(inputFor({ valueDate: '2026-12-15', tenorMonths: 6 }));

    expect(schedule.lines.map((l) => l.dueDate)).toEqual(['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15', '2027-05-15', '2027-06-15']);
    expect(schedule.maturityDate).toBe('2027-06-15');
  });

  it("Value date at a month's end", () => {
    const schedule = calculateSchedule(inputFor({ valueDate: '2027-01-31', tenorMonths: 6 }));

    expect(schedule.lines.map((l) => l.dueDate)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30', '2027-07-31']);
    expect(schedule.maturityDate).toBe('2027-07-31');
  });

  it('a leap-year February takes the 29th', () => {
    const schedule = calculateSchedule(inputFor({ valueDate: '2027-12-31', tenorMonths: 3 }));

    expect(schedule.lines.map((l) => l.dueDate)).toEqual(['2028-01-31', '2028-02-29', '2028-03-31']);
  });

  it('the 30th clamps only in February', () => {
    const schedule = calculateSchedule(inputFor({ valueDate: '2027-01-30', tenorMonths: 3 }));

    expect(schedule.lines.map((l) => l.dueDate)).toEqual(['2027-02-28', '2027-03-30', '2027-04-30']);
  });

  it('a twelve-month loan from the end of the year has its maturity one year on', () => {
    const schedule = calculateSchedule(inputFor({ valueDate: '2026-12-31', tenorMonths: 12 }));

    expect(schedule.lines[0]?.dueDate).toBe('2027-01-31');
    expect(schedule.maturityDate).toBe('2027-12-31');
  });

  it('the maturity date is the last instalment due date', () => {
    const schedule = calculateSchedule(inputFor({ valueDate: '2026-12-15', tenorMonths: 36 }));

    expect(schedule.maturityDate).toBe(schedule.lines[35]?.dueDate);
    expect(schedule.maturityDate).toBe('2029-12-15');
  });
});
