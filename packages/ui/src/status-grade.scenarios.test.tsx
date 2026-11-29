import { APPLICATION_STATUSES, type ApplicationStatus, type CaseEventView, type DecisionGrade } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EmptyState } from './components/empty-state';
import { GradeBadge } from './components/grade-badge';
import { HistoryTimeline } from './components/history-timeline';
import { Money } from './components/money';
import { STATUS_TONES, StatusPill } from './components/status-pill';

// console-ux "Status pills show a tone, a dot or icon and a label", "Grades show as a badge", the tabular-figures and
// monospace sentence of "Dates and money read the same way everywhere", and the empty state of "Lists fit...". These
// are written from the Scenario text, so the labels and tones below are literals, not read back from the code under test.

afterEach(cleanup);

const SPEC_PILLS: ReadonlyArray<readonly [ApplicationStatus, string, 'ok' | 'warn' | 'bad' | 'neutral']> = [
  ['AUTO_APPROVED', 'Auto-approved', 'ok'],
  ['APPROVED', 'Approved', 'ok'],
  ['OFFER_ACCEPTED', 'Offer accepted', 'ok'],
  ['BOOKED', 'Booked', 'ok'],
  ['DISBURSED', 'Disbursed', 'ok'],
  ['REFERRED', 'Referred for review', 'warn'],
  ['RECOMMENDED', 'Recommended', 'warn'],
  ['BOOKING_PENDING_CHECK', 'Booking pending check', 'warn'],
  ['AUTO_DECLINED', 'Auto-declined', 'bad'],
  ['DECLINED', 'Declined', 'bad'],
  ['BOOKING_FAILED', 'Booking failed', 'bad'],
  ['DRAFT', 'Draft', 'neutral'],
  ['SUBMITTED', 'Submitted', 'neutral'],
];

function pillOf(status: ApplicationStatus): HTMLElement {
  const { container } = render(<StatusPill status={status} />);
  return container.firstElementChild as HTMLElement;
}

describe('Each status has its tone', () => {
  it('the spec lists every status of the closed set in core, and no other', () => {
    expect(SPEC_PILLS.map(([status]) => status).sort()).toEqual([...APPLICATION_STATUSES].sort());
  });

  it.each(SPEC_PILLS)('%s reads "%s" in the %s tone, by the exported tone table', (status, _label, tone) => {
    expect(STATUS_TONES[status]).toBe(tone);
  });

  it.each(SPEC_PILLS)('%s pill shows the exact label text "%s" and nothing more', (status, label) => {
    const pill = pillOf(status);

    expect(pill.textContent).toBe(label);
    expect(screen.getByText(label)).toBe(pill);
  });

  it.each(SPEC_PILLS)('%s pill carries the %s tone on the element', (status, _label, tone) => {
    expect(pillOf(status)).toHaveAttribute('data-tone', tone);
  });

  it('shows a different fill for each of the four tones', () => {
    const fills = (['AUTO_APPROVED', 'REFERRED', 'DECLINED', 'DRAFT'] as const).map((status) => {
      const pill = pillOf(status);
      const fill = pill.className.split(/\s+/).find((name) => name.startsWith('bg-'));
      cleanup();
      return fill;
    });

    expect(fills.every((fill) => fill !== undefined)).toBe(true);
    expect(new Set(fills).size).toBe(4);
  });
});

describe('A pill carries a dot and an icon besides its label', () => {
  it.each(SPEC_PILLS)('%s pill has a hidden dot and a hidden icon, so colour is not the only signal', (status) => {
    const pill = pillOf(status);

    expect(pill.querySelector('span[aria-hidden="true"].rounded-full')).not.toBeNull();
    expect(pill.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('keeps the dot and the icon out of the accessible name, so a screen reader hears the label once', () => {
    const pill = pillOf('BOOKING_FAILED');

    expect(pill.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
    expect(pill.textContent).toBe('Booking failed');
  });
});

describe('A pill is never styled like a button', () => {
  it.each(SPEC_PILLS)('%s pill and its parts use no primary, accent or secondary class at all', (status) => {
    const pill = pillOf(status);

    for (const element of [pill, ...Array.from(pill.querySelectorAll('*'))]) {
      const classes = element.getAttribute('class') ?? '';
      expect(classes).not.toMatch(/(^|[\s:])(bg|text|border|ring|from|to)-(primary|accent|secondary)(?![-\w])/);
    }
  });

  it.each(SPEC_PILLS)('%s pill is not interactive: no button, link or tab stop, no button role', (status) => {
    const pill = pillOf(status);

    expect(pill.tagName).not.toBe('BUTTON');
    expect(pill.tagName).not.toBe('A');
    expect(pill).not.toHaveAttribute('role');
    expect(pill).not.toHaveAttribute('tabindex');
    expect(pill).not.toHaveAttribute('href');
    expect(pill.querySelector('button, a, [tabindex], [role="button"]')).toBeNull();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it.each(SPEC_PILLS)('%s pill has no hover, active or pointer affordance', (status) => {
    expect(pillOf(status).className).not.toMatch(/hover:|active:|cursor-pointer|focus/);
  });

  it('keeps every status pill on one line', () => {
    for (const [status] of SPEC_PILLS) {
      expect(pillOf(status)).toHaveClass('whitespace-nowrap');
      cleanup();
    }
  });
});

describe('Grade badge', () => {
  it.each<DecisionGrade>(['A', 'B', 'C', 'D', 'E'])('shows exactly the letter %s and is named "Grade %s" once', (grade) => {
    const { container } = render(<GradeBadge grade={grade} />);

    expect(container.textContent).toBe(grade);
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img', { name: `Grade ${grade}` })).toBe(container.firstElementChild);
  });

  it('is not a button, a link or a tab stop', () => {
    render(<GradeBadge grade="C" />);
    const badge = screen.getByRole('img', { name: 'Grade C' });

    expect(badge.tagName).not.toBe('BUTTON');
    expect(badge).not.toHaveAttribute('tabindex');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each<DecisionGrade>(['A', 'B', 'C', 'D', 'E'])('grade %s uses no button colours', (grade) => {
    render(<GradeBadge grade={grade} />);

    expect(screen.getByRole('img', { name: `Grade ${grade}` }).className).not.toMatch(/(bg|text|border)-(primary|accent|secondary)(?![-\w])/);
  });

  it('keeps the accessible name when the badge sits inside a labelled value', () => {
    render(
      <dl>
        <dt>Grade</dt>
        <dd>
          <GradeBadge grade="B" />
        </dd>
      </dl>,
    );

    expect(screen.getByRole('img', { name: 'Grade B' })).toBeVisible();
    expect(screen.getByText('Grade', { selector: 'dt' }).nextElementSibling).toHaveTextContent('B');
  });
});

describe('Money and timestamps type', () => {
  it.each(['0.00', '0.01', '12000.00', '999999999.99'])('Money %s uses tabular figures', (amount) => {
    const { container } = render(<Money amount={amount} />);

    expect(container.firstElementChild).toHaveClass('tabular-nums');
  });

  it('keeps tabular figures when a caller adds its own classes', () => {
    const { container } = render(<Money amount="12000.00" className="font-semibold" />);

    expect(container.firstElementChild).toHaveClass('tabular-nums', 'font-semibold');
  });

  it('keeps tabular figures on a value that is not a decimal string, shown as received', () => {
    const { container } = render(<Money amount="not-money" />);

    expect(container.firstElementChild).toHaveClass('tabular-nums');
    expect(container).toHaveTextContent('not-money');
  });

  it('history entries show each timestamp in a monospaced time element that keeps its datetime attribute', () => {
    const events: CaseEventView[] = [1, 2, 3].map((sequence) => ({
      sequence,
      occurredAt: `2026-03-0${sequence}T0${sequence}:15:30.000Z`,
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      fromStatus: null,
      toStatus: 'DRAFT',
      reason: 'Application captured',
      changes: { before: {}, after: {} },
    }));
    const { container } = render(<HistoryTimeline events={events} />);

    const times = Array.from(container.querySelectorAll('time'));
    expect(times).toHaveLength(3);
    expect(times.map((time) => time.getAttribute('datetime'))).toEqual([
      '2026-03-03T03:15:30.000Z',
      '2026-03-02T02:15:30.000Z',
      '2026-03-01T01:15:30.000Z',
    ]);
    for (const time of times) {
      expect(time).toHaveClass('font-mono');
    }
  });

  it('keeps the datetime attribute and the monospaced face for a timestamp that does not parse', () => {
    const events: CaseEventView[] = [
      {
        sequence: 1,
        occurredAt: 'not-a-date',
        actor: { kind: 'system', displayName: 'System', roleLabel: 'System' },
        fromStatus: null,
        toStatus: 'DRAFT',
        reason: 'x',
        changes: { before: {}, after: {} },
      },
    ];
    const { container } = render(<HistoryTimeline events={events} />);

    const time = container.querySelector('time');
    expect(time).toHaveAttribute('datetime', 'not-a-date');
    expect(time).toHaveClass('font-mono');
  });
});

describe('Empty state', () => {
  it('is a polite status, never an alert, and keeps its exact text', () => {
    render(<EmptyState>There are no booking exceptions.</EmptyState>);

    expect(screen.getByRole('status')).toHaveTextContent(/^There are no booking exceptions\.$/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps straight quotes in its text so the e2e harness literal still matches', () => {
    render(<EmptyState>{'No applications yet. Start one with "New application".'}</EmptyState>);

    expect(screen.getByRole('status')).toHaveTextContent('No applications yet. Start one with "New application".');
  });

  it('gives two empty states the same presentation whatever their text', () => {
    const first = render(<EmptyState>One</EmptyState>);
    const second = render(<EmptyState>A much longer sentence that says what is empty and what to do about it.</EmptyState>);

    const [a, b] = [first.container, second.container].map((c) => c.querySelector('[role="status"]')?.className);
    expect(a).toBeDefined();
    expect(a).toBe(b);
  });
});
