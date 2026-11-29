import {
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUSES,
  type ApplicationStatus,
  type DecisionGrade,
  type RuleResultView,
  type ScoreBreakdownView,
} from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EmptyState } from './components/empty-state';
import { GradeBadge } from './components/grade-badge';
import { Money } from './components/money';
import { ReasonList } from './components/reason-list';
import { RuleResultList } from './components/rule-result-list';
import { ScheduleTable } from './components/schedule-table';
import { ScoreBreakdown } from './components/score-breakdown';
import { StatusPill } from './components/status-pill';

// console-ux "Status pills show a tone, a dot or icon and a label", "Grades show as a badge" and the type and table
// parts of "Dates and money read the same way everywhere" and "Lists fit at desktop width...".

const TONE_OF: Readonly<Record<ApplicationStatus, 'ok' | 'warn' | 'bad' | 'neutral'>> = {
  AUTO_APPROVED: 'ok',
  APPROVED: 'ok',
  OFFER_ACCEPTED: 'ok',
  BOOKED: 'ok',
  DISBURSED: 'ok',
  REFERRED: 'warn',
  RECOMMENDED: 'warn',
  BOOKING_PENDING_CHECK: 'warn',
  AUTO_DECLINED: 'bad',
  DECLINED: 'bad',
  BOOKING_FAILED: 'bad',
  DRAFT: 'neutral',
  SUBMITTED: 'neutral',
};

const TONE_CLASS = {
  ok: 'bg-success-soft',
  warn: 'bg-warning-soft',
  bad: 'bg-destructive-soft',
  neutral: 'bg-muted',
} as const;

function pillOf(status: ApplicationStatus): HTMLElement {
  const { container } = render(<StatusPill status={status} />);
  return container.firstElementChild as HTMLElement;
}

describe('StatusPill tones', () => {
  it('Approved reads as a state, not a button: ok tone, a dot, no button colours, not a button', () => {
    const pill = pillOf('APPROVED');

    expect(pill).toHaveAttribute('data-tone', 'ok');
    expect(pill).toHaveTextContent('Approved');
    expect(pill.querySelector('[aria-hidden="true"].rounded-full')).not.toBeNull();
    expect(pill.className).not.toMatch(/\bbg-(primary|accent)\b/);
    expect(pill.tagName).not.toBe('BUTTON');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each(APPLICATION_STATUSES)('Each status has its tone: %s', (status) => {
    const pill = pillOf(status);
    const tone = TONE_OF[status];

    expect(pill).toHaveAttribute('data-tone', tone);
    expect(pill).toHaveClass(TONE_CLASS[tone]);
    expect(pill).toHaveTextContent(APPLICATION_STATUS_LABELS[status]);
    expect(pill.className).not.toMatch(/\bbg-(primary|accent|secondary)\b/);
  });

  it('A pill stays on one line', () => {
    expect(pillOf('BOOKING_PENDING_CHECK')).toHaveClass('whitespace-nowrap');
  });
});

describe('GradeBadge', () => {
  it.each<DecisionGrade>(['A', 'B', 'C', 'D', 'E'])('shows %s as text with the accessible name "Grade %s"', (grade) => {
    render(<GradeBadge grade={grade} />);

    const badge = screen.getByRole('img', { name: `Grade ${grade}` });
    expect(badge).toHaveTextContent(grade);
    expect(screen.getByLabelText(`Grade ${grade}`)).toBe(badge);
  });
});

describe('Money and type', () => {
  it('Money uses tabular figures and stays on one line', () => {
    render(<Money amount="189119.88" />);

    expect(screen.getByText('₱189,119.88')).toHaveClass('tabular-nums', 'whitespace-nowrap');
  });
});

describe('Rule rows, reasons and the score table', () => {
  const rules: RuleResultView[] = [
    { id: 'age', kind: 'knockout', result: 'pass', value: '34', threshold: '21-65' },
    { id: 'above_auto_limit', kind: 'trigger', result: 'warn', value: '200000.00', threshold: '150000.00' },
    { id: 'dti', kind: 'trigger', result: 'fail', value: '0.43', threshold: '0.40' },
  ];

  it('shows a check, an exclamation mark and a cross as hidden glyphs beside the result word', () => {
    render(<RuleResultList rules={rules} />);
    // Rows come Fail, Warning, Pass (console-ux "Failing rules first, all rules shown").
    const [fail, warn, pass] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement, HTMLElement];

    for (const [item, glyph, word] of [
      [pass, '✓', 'Pass'],
      [warn, '!', 'Warning'],
      [fail, '✕', 'Fail'],
    ] as const) {
      expect(within(item).getByText(glyph)).toHaveAttribute('aria-hidden', 'true');
      expect(within(item).getByText(word)).toBeVisible();
    }
    expect(within(pass).getByText('Pass')).toHaveClass('bg-success-soft');
    expect(within(warn).getByText('Warning')).toHaveClass('bg-warning-soft');
    expect(within(fail).getByText('Fail')).toHaveClass('bg-destructive-soft');
  });

  it('shows reason codes at text-sm, in a text and code pair', () => {
    render(<ReasonList reasons={[{ code: 'REF_DTI', text: 'Debt-to-income is above the limit.' }]} />);

    const item = screen.getByRole('listitem');
    expect(within(item).getByText('REF_DTI')).toHaveClass('text-sm');
    expect(within(item).getByText('REF_DTI')).not.toHaveClass('text-xs');
    expect(within(item).getByText('REF_DTI').tagName).toBe('CODE');
  });

  it('keeps the score table name and its "Total score" row header', () => {
    const breakdown: ScoreBreakdownView = {
      lines: [
        { key: 'base', label: 'Base points', detail: null, points: 552 },
        { key: 'penalty', label: 'Penalty', detail: null, points: -20 },
      ],
      total: 532,
    };
    render(<ScoreBreakdown breakdown={breakdown} />);

    const table = screen.getByRole('table', { name: 'Score breakdown' });
    expect(within(table).getByRole('rowheader', { name: 'Total score' })).toBeVisible();
    expect(within(table).getByText('+552')).toBeVisible();
    expect(within(table).getByText('-20')).toBeVisible();
  });
});

describe('Table headers, row hover and the empty state', () => {
  const lines = [{ instalmentNumber: 1, dueDate: '2026-12-15', instalment: '5253.33', principalPart: '3333.33', interestPart: '1920.00' }];

  it('shows the schedule headers in small uppercase, at least 11 px, and a soft row hover', () => {
    render(<ScheduleTable lines={lines} provider="Simulated core banking" />);

    const header = screen.getByRole('columnheader', { name: 'Due date' }).closest('tr') as HTMLElement;
    expect(header).toHaveClass('uppercase', 'tracking-wide', 'text-xs');
    expect(header.className).not.toMatch(/text-\[(\d|10)(\.\d+)?px\]/);
    const row = screen.getByRole('rowheader', { name: '1' }).closest('tr') as HTMLElement;
    expect(row).toHaveClass('hover:bg-accent-soft');
  });

  it('uses the shared empty state, with its text and a status role, for a schedule with no lines', () => {
    render(<ScheduleTable lines={[]} provider="Simulated core banking" />);
    const shared = render(<EmptyState>Nothing here.</EmptyState>);

    const status = screen.getAllByRole('status');
    expect(status[0]).toHaveTextContent('No instalments were returned by the simulated core banking service.');
    expect(status[0]?.className).toBe(shared.container.querySelector('[role="status"]')?.className);
  });
});
