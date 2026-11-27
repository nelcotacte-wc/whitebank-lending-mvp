import {
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUSES,
  type ApplicationStatus,
  type CaseEventView,
} from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HistoryTimeline } from './components/history-timeline';
import { StatusPill } from './components/status-pill';

/** The history status line: the arrow is hidden from assistive tech and read as "to", so match the normalised text. */
function statusLine(expected: string) {
  return (_content: string, element: Element | null): boolean =>
    element?.tagName === 'P' && (element.textContent ?? '').replace(/\s+/g, ' ').trim() === expected;
}


const SYSTEM = { kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' } as const;
const PAOLO = { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' } as const;
const NO_CHANGES = { before: {}, after: {} } as const;

function event(overrides: Partial<CaseEventView> & Pick<CaseEventView, 'sequence'>): CaseEventView {
  return {
    occurredAt: '2026-03-02T01:30:00.000Z',
    actor: PAOLO,
    fromStatus: null,
    toStatus: 'DRAFT',
    reason: 'Application created.',
    changes: NO_CHANGES,
    ...overrides,
  };
}

/** Maria Santos's auto-approved case: three entries, as the application-lifecycle spec lists them. */
const MARIA_HISTORY: readonly CaseEventView[] = [
  event({ sequence: 1, occurredAt: '2026-03-02T01:30:00.000Z', fromStatus: null, toStatus: 'DRAFT', reason: 'Application created.' }),
  event({
    sequence: 2,
    occurredAt: '2026-03-02T01:30:05.000Z',
    fromStatus: 'DRAFT',
    toStatus: 'SUBMITTED',
    reason: 'Submitted for the automated decision.',
  }),
  event({
    sequence: 3,
    occurredAt: '2026-03-02T01:30:06.000Z',
    actor: SYSTEM,
    fromStatus: 'SUBMITTED',
    toStatus: 'AUTO_APPROVED',
    reason: 'Auto-approved; see the decision record.',
  }),
];

describe('application-lifecycle: every status has a staff label (StatusPill)', () => {
  it('covers all thirteen statuses', () => {
    expect(APPLICATION_STATUSES).toHaveLength(13);
  });

  it.each(APPLICATION_STATUSES.map((status) => [status, APPLICATION_STATUS_LABELS[status]] as const))(
    'shows %s as "%s"',
    (status, label) => {
      render(<StatusPill status={status} />);

      expect(screen.getByText(label)).toBeVisible();
    },
  );

  it.each([
    ['AUTO_APPROVED', 'Auto-approved'],
    ['REFERRED', 'Referred for review'],
    ['AUTO_DECLINED', 'Auto-declined'],
  ] as const)('reads %s as the spec example "%s"', (status, label) => {
    const { container } = render(<StatusPill status={status} />);

    expect(container).toHaveTextContent(new RegExp(`^${label}$`));
  });

  it.each(APPLICATION_STATUSES)('never shows the stored value %s to staff', (status) => {
    const { container } = render(<StatusPill status={status} />);

    expect(container.textContent).not.toContain(status);
    expect(container.textContent).not.toMatch(/_/);
  });

  it.each(APPLICATION_STATUSES)('gives %s an icon next to its label so colour is not the only signal', (status) => {
    const { container } = render(<StatusPill status={status} />);

    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('gives every status a label that differs from every other status', () => {
    const labels = APPLICATION_STATUSES.map((status: ApplicationStatus) => APPLICATION_STATUS_LABELS[status]);

    expect(new Set(labels).size).toBe(13);
    expect(labels.every((label) => label.trim().length > 0)).toBe(true);
  });

  it('passes an extra class name through to the pill', () => {
    render(<StatusPill status="BOOKED" className="ml-2" />);

    expect(screen.getByText('Booked')).toHaveClass('ml-2');
  });
});

describe('application-lifecycle: history on the case page (HistoryTimeline)', () => {
  it('lists the newest entry first even when the events arrive oldest first', () => {
    render(<HistoryTimeline events={MARIA_HISTORY} />);

    const items = within(screen.getByRole('list')).getAllByRole('listitem');

    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Submitted → to Auto-approved');
    expect(items[1]).toHaveTextContent('Draft → to Submitted');
    expect(items[2]).toHaveTextContent('New → to Draft');
  });

  it('lists the newest entry first when the events arrive newest first', () => {
    render(<HistoryTimeline events={[...MARIA_HISTORY].reverse()} />);

    const items = screen.getAllByRole('listitem');

    expect(items[0]).toHaveTextContent('Submitted → to Auto-approved');
    expect(items[2]).toHaveTextContent('New → to Draft');
  });

  it('does not reorder the array it was given', () => {
    const events = [...MARIA_HISTORY];

    render(<HistoryTimeline events={events} />);

    expect(events.map((e) => e.sequence)).toEqual([1, 2, 3]);
  });

  it('shows "System (automated decision)" as the actor of the automated move', () => {
    render(<HistoryTimeline events={MARIA_HISTORY} />);

    const [first] = screen.getAllByRole('listitem');

    expect(first).toHaveTextContent('System (automated decision)');
    expect(within(first as HTMLElement).getByText('System')).toBeVisible();
  });

  it('shows "Paolo Tan" with the role "Loan officer" on the creation and submit entries', () => {
    render(<HistoryTimeline events={MARIA_HISTORY} />);

    const items = screen.getAllByRole('listitem');

    for (const item of [items[1], items[2]] as HTMLElement[]) {
      expect(within(item).getByText('Paolo Tan')).toBeVisible();
      expect(within(item).getByText('Loan officer')).toBeVisible();
    }
  });

  it('shows the actor, role, time, from and to statuses and reason of one entry', () => {
    render(
      <HistoryTimeline
        events={[
          event({
            sequence: 2,
            occurredAt: '2026-03-02T01:30:05.000Z',
            fromStatus: 'DRAFT',
            toStatus: 'SUBMITTED',
            reason: 'Submitted for the automated decision.',
          }),
        ]}
      />,
    );

    const item = screen.getByRole('listitem');

    expect(within(item).getByText(statusLine('Draft → to Submitted'))).toBeVisible();
    expect(within(item).getByText('Paolo Tan')).toBeVisible();
    expect(within(item).getByText('Loan officer')).toBeVisible();
    expect(within(item).getByText('Submitted for the automated decision.')).toBeVisible();
    expect(item.querySelector('time')).toHaveAttribute('dateTime', '2026-03-02T01:30:05.000Z');
  });

  it('shows each entry time in Manila time with its own wording', () => {
    render(<HistoryTimeline events={[event({ sequence: 1, occurredAt: '2026-03-02T01:30:00.000Z' })]} />);

    const time = screen.getByRole('listitem').querySelector('time');

    expect(time).toHaveTextContent('9:30');
    expect(time).toHaveTextContent('(Manila)');
  });

  it('shows each entry its own reason', () => {
    render(<HistoryTimeline events={MARIA_HISTORY} />);

    for (const e of MARIA_HISTORY) {
      expect(screen.getByText(e.reason)).toBeVisible();
    }
  });

  it('shows the staff status label, never the stored status value', () => {
    const { container } = render(<HistoryTimeline events={MARIA_HISTORY} />);

    expect(container.textContent).not.toMatch(/AUTO_APPROVED|SUBMITTED|DRAFT/);
  });

  it('reads the creation entry, which has no from status, as starting from "New"', () => {
    render(<HistoryTimeline events={[event({ sequence: 1, fromStatus: null, toStatus: 'DRAFT' })]} />);

    expect(screen.getByText(statusLine('New → to Draft'))).toBeVisible();
  });

  it('says there is no history when there are no entries', () => {
    render(<HistoryTimeline events={[]} />);

    expect(screen.getByText('No history yet.')).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows an unparseable time as given instead of "Invalid Date"', () => {
    render(<HistoryTimeline events={[event({ sequence: 1, occurredAt: 'not-a-date' })]} />);

    expect(screen.getByRole('listitem')).not.toHaveTextContent('Invalid Date');
    expect(screen.getByRole('listitem')).toHaveTextContent('not-a-date');
  });
});

/**
 * jsdom does no layout, so phone width (360 px) is checked the way the code can break it: a fixed
 * width or a no-wrap rule on an entry, or text that cannot wrap, would force horizontal scrolling.
 */
describe('application-lifecycle: history at phone width (360 px)', () => {
  const LONG_REASON = `Referred because ${'verylongunbrokenreasontext'.repeat(8)} was found.`;
  const LONG_NAME = 'Maria Cristina Dela Cruz-Santos-Villanueva-Aquino';

  function renderLong() {
    return render(
      <HistoryTimeline
        events={[
          ...MARIA_HISTORY,
          event({ sequence: 4, actor: { ...PAOLO, displayName: LONG_NAME }, fromStatus: 'SUBMITTED', toStatus: 'REFERRED', reason: LONG_REASON }),
        ]}
      />,
    );
  }

  // Tailwind utilities that pin a width, or stop wrapping, and so can push the page past 360 px.
  const FIXED_WIDTH = /(^|\s)(?:[a-z]+:)*(?:min-w|w)-(?:\[[^\]]+\]|[1-9]\d*(?:\.\d+)?|screen|max|min)(?=\s|$)/;
  const NO_WRAP = /(^|\s)(?:[a-z]+:)*(?:whitespace-nowrap|whitespace-pre|overflow-x-scroll|overflow-x-auto)(?=\s|$)/;

  it('puts every entry in a single column that stacks its parts', () => {
    renderLong();

    for (const item of screen.getAllByRole('listitem')) {
      expect(item).toHaveClass('flex', 'flex-col');
    }
  });

  it('uses no fixed width on the list, an entry or anything inside an entry', () => {
    const { container } = renderLong();

    for (const element of container.querySelectorAll('*')) {
      expect(element.getAttribute('class') ?? '').not.toMatch(FIXED_WIDTH);
      expect(element.getAttribute('style') ?? '').not.toMatch(/(^|;|\s)(min-)?width\s*:/);
    }
  });

  it('never stops text wrapping or adds its own horizontal scroll', () => {
    const { container } = renderLong();

    for (const element of container.querySelectorAll('*')) {
      expect(element.getAttribute('class') ?? '').not.toMatch(NO_WRAP);
    }
  });

  it('lets a long unbroken reason break inside its entry', () => {
    renderLong();

    expect(screen.getByText(LONG_REASON)).toHaveClass('break-words');
  });

  it('lets a long actor name shrink and break so the role badge wraps below it', () => {
    renderLong();

    const name = screen.getByText(LONG_NAME);

    expect(name).toHaveClass('min-w-0', 'break-words');
    expect(name.parentElement).toHaveClass('flex-wrap');
  });

  it('lets the status line break', () => {
    renderLong();

    expect(screen.getByText(statusLine('Submitted → to Referred for review'))).toHaveClass('break-words');
  });

  it('keeps the actor, role, time, statuses and reason of a long entry in the document', () => {
    renderLong();

    const item = screen.getAllByRole('listitem')[0] as HTMLElement;

    expect(within(item).getByText(statusLine('Submitted → to Referred for review'))).toBeVisible();
    expect(within(item).getByText(LONG_NAME)).toBeVisible();
    expect(within(item).getByText('Loan officer')).toBeVisible();
    expect(item.querySelector('time')).toBeVisible();
    expect(within(item).getByText(LONG_REASON)).toBeVisible();
  });

  it('applies a caller class name to the list without losing the stacked layout', () => {
    render(<HistoryTimeline events={MARIA_HISTORY} className="mt-4" />);

    expect(screen.getByRole('list')).toHaveClass('mt-4', 'flex', 'flex-col');
  });
});
