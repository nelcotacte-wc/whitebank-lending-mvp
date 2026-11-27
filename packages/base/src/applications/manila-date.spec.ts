import { ageOn, manilaDate } from './manila-date';

describe('manilaDate', () => {
  it.each([
    ['2026-11-28T00:00:00.000Z', '2026-11-28'],
    ['2026-11-28T15:59:59.999Z', '2026-11-28'],
    ['2026-11-28T16:00:00.000Z', '2026-11-29'],
    ['2026-12-31T16:30:00.000Z', '2027-01-01'],
  ])('reads %s as %s in Asia/Manila (UTC+8)', (instant, expected) => {
    expect(manilaDate(new Date(instant))).toBe(expected);
  });
});

describe('ageOn', () => {
  it.each([
    ['1990-04-12', '2026-04-11', 35],
    ['1990-04-12', '2026-04-12', 36],
    ['1990-04-12', '2026-11-28', 36],
    ['2000-02-29', '2021-02-28', 20],
    ['2000-02-29', '2021-03-01', 21],
    ['1960-12-31', '2026-01-01', 65],
  ])('born %s, on %s: age %i', (born, on, years) => {
    expect(ageOn(born, on)).toBe(years);
  });

  it('refuses a value that is not an ISO date without echoing it', () => {
    expect(() => ageOn('12/04/1990', '2026-11-28')).toThrow(new RangeError('Expected ISO dates (YYYY-MM-DD)'));
  });
});
