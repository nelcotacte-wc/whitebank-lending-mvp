import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { formatAge } from './components/format-age';
import { formatCalendarDate } from './components/format-date';
import { formatInstant } from './components/format-instant';
import { formatScore } from './components/format-score';
import { Money, pesos } from './components/money';

// console-ux "Dates and money read the same way everywhere": the formatters at their edges. Gaps beyond
// case-readability.scenarios.test.tsx. No real clock: every instant is a fixed string.

afterEach(cleanup);

describe('formatInstant at the edges of a day, a month and a year (Manila is UTC+8, no daylight saving)', () => {
  it.each([
    ['2026-12-31T16:00:00.000Z', '1 Jan 2027, 12:00 AM (Manila)'],
    ['2026-12-31T15:59:59.999Z', '31 Dec 2026, 11:59 PM (Manila)'],
    ['2028-02-28T16:00:00.000Z', '29 Feb 2028, 12:00 AM (Manila)'],
    ['2027-02-28T16:00:00.000Z', '1 Mar 2027, 12:00 AM (Manila)'],
    ['2026-03-31T16:00:00.000Z', '1 Apr 2026, 12:00 AM (Manila)'],
    ['2026-06-15T03:59:00.000Z', '15 Jun 2026, 11:59 AM (Manila)'],
    ['2026-06-15T04:00:00.000Z', '15 Jun 2026, 12:00 PM (Manila)'],
    ['2026-07-01T23:05:00.000Z', '2 Jul 2026, 7:05 AM (Manila)'],
    ['2026-11-29T07:03:00+08:00', '29 Nov 2026, 7:03 AM (Manila)'],
    ['2026-11-29T07:03:00+00:00', '29 Nov 2026, 3:03 PM (Manila)'],
    ['2026-11-28T23:03:00-08:00', '29 Nov 2026, 3:03 PM (Manila)'],
    ['2026-11-28T23:03:45.678Z', '29 Nov 2026, 7:03 AM (Manila)'],
  ])('writes %s as %s', (iso, expected) => {
    expect(formatInstant(iso)).toBe(expected);
  });

  it('writes every hour of a day with a 12-hour clock, an upper-case period and no leading zero on the hour', () => {
    const hours = Array.from({ length: 24 }, (_, hour) => formatInstant(`2026-03-02T${String(hour).padStart(2, '0')}:07:00.000Z`));

    for (const text of hours) {
      expect(text).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, (1[0-2]|[1-9]):07 (AM|PM) \(Manila\)$/);
    }
    expect(new Set(hours).size).toBe(24);
  });

  it('shows text that is not an instant exactly as received', () => {
    for (const text of ['', ' ', 'Invalid Date', 'yesterday', '2026-13-45T99:99:99Z', 'T07:03:00Z']) {
      expect(formatInstant(text)).toBe(text);
    }
  });

  it('never prints the year-first form or a lower-case period', () => {
    const text = formatInstant('2026-11-28T23:03:00.000Z');

    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(text).not.toMatch(/\b(am|pm)\b/);
  });
});

describe('formatCalendarDate', () => {
  it.each([
    ['2026-11-29', '29 Nov 2026'],
    ['2026-01-05', '5 Jan 2026'],
    ['2026-12-31', '31 Dec 2026'],
    ['2028-02-29', '29 Feb 2028'],
    ['0999-01-01', '1 Jan 0999'],
  ])('writes %s as %s', (iso, expected) => {
    expect(formatCalendarDate(iso)).toBe(expected);
  });

  it.each(['2026-13-01', '2026-00-10', '2026-11-00', '2026-11-32', '29 Nov 2026', ' 2026-11-29', '2026-11-29 ', '2026-11-29T00:00:00Z', '26-11-29', '2026/11/29', ''])(
    'shows %j exactly as received',
    (text) => {
      expect(formatCalendarDate(text)).toBe(text);
    },
  );

  it('is stable: writing a written date again leaves it alone', () => {
    expect(formatCalendarDate(formatCalendarDate('2026-11-29'))).toBe('29 Nov 2026');
  });
});

describe('formatAge and formatScore at their edges', () => {
  it('writes an age with its number and the word years, never a blank for a small number', () => {
    expect(formatAge(21)).toBe('21 years');
    expect(formatAge(65)).toBe('65 years');
    expect(formatAge(0)).toBe('0 years');
  });

  it('shows a score of zero as "0", not as "Not scored"', () => {
    expect(formatScore(0)).toBe('0');
  });

  it('shows the lowest and highest plausible scores as numbers', () => {
    expect(formatScore(300)).toBe('300');
    expect(formatScore(850)).toBe('850');
  });
});

describe('Pesos to the centavo', () => {
  it.each([
    ['0', '₱0.00'],
    ['0.00', '₱0.00'],
    ['0.1', '₱0.10'],
    ['5', '₱5.00'],
    ['999.99', '₱999.99'],
    ['1000', '₱1,000.00'],
    ['12000.00', '₱12,000.00'],
    ['12000.5', '₱12,000.50'],
    ['1234567.89', '₱1,234,567.89'],
    ['100000000.00', '₱100,000,000.00'],
    ['0.004', '₱0.00'],
    ['0.005', '₱0.01'],
    ['99.995', '₱100.00'],
    ['999999.995', '₱1,000,000.00'],
    ['9007199254740993.01', '₱9,007,199,254,740,993.01'],
    ['12345678901234567890.12', '₱12,345,678,901,234,567,890.12'],
  ])('writes %s as %s, exactly', (amount, expected) => {
    expect(pesos(amount)).toBe(expected);
  });

  it.each(['', ' ', '-5', '-0.01', '1e3', '1,000.00', '₱1000.00', '12 000', '.5', '5.', 'NaN', 'n/a', '12000.00 '])(
    'shows %j as received, never as a wrong amount',
    (amount) => {
      expect(pesos(amount)).toBe(amount);
    },
  );

  it('keeps tabular figures and one line for every amount, whatever its size', () => {
    for (const amount of ['0.00', '12000.00', '12345678901234567890.12', 'n/a']) {
      const { container, unmount } = render(<Money amount={amount} />);

      const span = container.firstElementChild;
      expect(span).toHaveClass('tabular-nums', 'whitespace-nowrap');
      unmount();
    }
  });
});
