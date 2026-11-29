import type { OfferScheduleLineView, RuleResultView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { formatAge } from './components/format-age';
import { formatInstant } from './components/format-instant';
import { formatScore } from './components/format-score';
import { RuleResultList } from './components/rule-result-list';
import { ScheduleTable } from './components/schedule-table';

// console-ux "The case page is navigable" (failing rules first, schedule in a scrollable area) and "Dates and money
// read the same way everywhere" (instants, age and score).

afterEach(cleanup);

function rule(id: RuleResultView['id'], result: RuleResultView['result']): RuleResultView {
  return { id, kind: 'trigger', result, value: null, threshold: null };
}

describe('formatInstant', () => {
  it.each([
    ['2026-11-28T23:03:00.000Z', '29 Nov 2026, 7:03 AM (Manila)'],
    ['2026-03-02T01:30:00.000Z', '2 Mar 2026, 9:30 AM (Manila)'],
    ['2026-03-02T04:05:00.000Z', '2 Mar 2026, 12:05 PM (Manila)'],
    ['2026-03-01T16:00:00.000Z', '2 Mar 2026, 12:00 AM (Manila)'],
    ['2026-03-02T11:45:00.000Z', '2 Mar 2026, 7:45 PM (Manila)'],
  ])('writes %s as %s', (iso, expected) => {
    expect(formatInstant(iso)).toBe(expected);
  });

  it('shows text that is not an instant as received', () => {
    expect(formatInstant('not a date')).toBe('not a date');
  });
});

describe('formatAge and formatScore', () => {
  it('writes an age in years', () => {
    expect(formatAge(34)).toBe('34 years');
  });

  it('writes the score, or "Not scored" when there is none', () => {
    expect(formatScore(612)).toBe('612');
    expect(formatScore(null)).toBe('Not scored');
  });
});

describe('RuleResultList order', () => {
  it('lists Fail, then Warning, then Pass, keeping the given order inside each group, and every rule once', () => {
    const rules = [
      rule('age', 'pass'),
      rule('thin_file', 'warn'),
      rule('dti', 'fail'),
      rule('sanctions', 'pass'),
      rule('refer_band', 'warn'),
      rule('existing_default', 'fail'),
    ];
    render(<RuleResultList rules={rules} />);

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(6);
    const text = items.map((item) => item.textContent ?? '');
    expect(text[0]).toContain('Debt-to-income');
    expect(text[0]).toContain('Fail');
    expect(text[1]).toContain('Existing default');
    expect(text[2]).toContain('Bureau file depth');
    expect(text[2]).toContain('Warning');
    expect(text[3]).toContain('Referral band');
    expect(text[4]).toContain('Applicant age');
    expect(text[4]).toContain('Pass');
    expect(text[5]).toContain('Sanctions screening');
  });

  it('does not change the order of the rules it was given', () => {
    const rules = [rule('age', 'pass'), rule('dti', 'fail')];
    render(<RuleResultList rules={rules} />);

    expect(rules.map((entry) => entry.id)).toEqual(['age', 'dti']);
  });
});

describe('ScheduleTable scrollable area', () => {
  const lines: readonly OfferScheduleLineView[] = Array.from({ length: 36 }, (_, index) => ({
    instalmentNumber: index + 1,
    dueDate: '2026-12-15',
    instalment: '5253.33',
    principalPart: '3333.33',
    interestPart: '1920.00',
  }));

  it('puts every line in a named region a keyboard can reach, with a sticky header row', () => {
    render(<ScheduleTable lines={lines} provider="Simulated core banking" caption="Repayment schedule, 36 instalments" />);

    const region = screen.getByRole('region', { name: 'Schedule lines' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('max-h-96', 'overflow-y-auto');
    expect(within(region).getAllByRole('row', { hidden: true })).toHaveLength(37);
    expect(within(region).getAllByRole('listitem', { hidden: true })).toHaveLength(36);
    expect(region.querySelector('thead')).toHaveClass('sticky', 'top-0');
  });
});
