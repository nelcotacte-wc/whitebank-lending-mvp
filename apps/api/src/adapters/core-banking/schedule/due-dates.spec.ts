import { addMonthsClamped, dueDatesFor, isValidIsoDate, maturityDateFor } from './due-dates';

describe('due dates', () => {
  it('falls on the value date day each month for a mid-month value date', () => {
    expect(dueDatesFor('2026-12-15', 6)).toEqual([
      '2027-01-15',
      '2027-02-15',
      '2027-03-15',
      '2027-04-15',
      '2027-05-15',
      '2027-06-15',
    ]);
    expect(maturityDateFor('2026-12-15', 6)).toBe('2027-06-15');
  });

  it('clamps to the last day of a shorter month and recovers the original day after it', () => {
    expect(dueDatesFor('2027-01-31', 6)).toEqual([
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30',
      '2027-07-31',
    ]);
    expect(maturityDateFor('2027-01-31', 6)).toBe('2027-07-31');
  });

  it('counts from the original day, not from the previous due date', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2027-01-31', 2)).toBe('2027-03-31');
  });

  it('uses 29 February in a leap year and 28 otherwise', () => {
    expect(addMonthsClamped('2027-01-31', 13)).toBe('2028-02-29');
    expect(addMonthsClamped('2028-01-30', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2100-01-31', 1)).toBe('2100-02-28');
    expect(addMonthsClamped('2000-01-31', 1)).toBe('2000-02-29');
  });

  it('rolls over the year end and long tenors', () => {
    expect(addMonthsClamped('2026-11-30', 1)).toBe('2026-12-30');
    expect(addMonthsClamped('2026-11-30', 2)).toBe('2027-01-30');
    expect(addMonthsClamped('2026-12-31', 12)).toBe('2027-12-31');
    expect(addMonthsClamped('2026-12-31', 360)).toBe('2056-12-31');
  });

  it('returns the same date for zero months', () => {
    expect(addMonthsClamped('2026-12-15', 0)).toBe('2026-12-15');
  });

  it('gives the same dates whatever the host timezone', () => {
    const originalTimeZone = process.env.TZ;
    const results: string[][] = [];
    try {
      for (const timeZone of ['America/Los_Angeles', 'Asia/Manila', 'Pacific/Kiritimati', 'UTC']) {
        process.env.TZ = timeZone;
        results.push(dueDatesFor('2027-01-31', 6), dueDatesFor('2026-03-01', 12));
      }
    } finally {
      if (originalTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimeZone;
    }
    const [firstMonthEnd, firstMarch, ...others] = results;
    expect(firstMonthEnd?.[0]).toBe('2027-02-28');
    expect(firstMarch?.[0]).toBe('2026-04-01');
    for (let index = 0; index < others.length; index += 2) {
      expect(others[index]).toEqual(firstMonthEnd);
      expect(others[index + 1]).toEqual(firstMarch);
    }
  });

  it('refuses a date or a month count that is not valid', () => {
    expect(() => addMonthsClamped('2026-02-30', 1)).toThrow(RangeError);
    expect(() => addMonthsClamped('2026-12-15', 1.5)).toThrow(RangeError);
    expect(() => addMonthsClamped('2026-12-15', -1)).toThrow(RangeError);
  });

  describe('isValidIsoDate', () => {
    it.each(['2026-12-15', '2028-02-29', '0001-01-01'])('accepts %s', (value) => {
      expect(isValidIsoDate(value)).toBe(true);
    });

    it.each(['2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-1', '15/12/2026', '2026-12-15T00:00:00Z', '', '0000-01-01', '9999-01-01'])(
      'refuses %s',
      (value) => {
        expect(isValidIsoDate(value)).toBe(false);
      },
    );

    it('refuses values that are not strings', () => {
      expect(isValidIsoDate(undefined)).toBe(false);
      expect(isValidIsoDate(20261215)).toBe(false);
      expect(isValidIsoDate(new Date())).toBe(false);
    });
  });
});
