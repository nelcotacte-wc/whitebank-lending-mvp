import type { OfferScheduleLineView } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ScheduleTable } from './components/schedule-table';

const FIRST: OfferScheduleLineView = {
  instalmentNumber: 1,
  dueDate: '2026-12-15',
  instalment: '5253.33',
  principalPart: '3333.33',
  interestPart: '1920.00',
};
const LAST: OfferScheduleLineView = {
  instalmentNumber: 36,
  dueDate: '2029-12-15',
  instalment: '5253.45',
  principalPart: '3333.45',
  interestPart: '1920.00',
};
const PROVIDER = 'Simulated core banking';

describe('ScheduleTable', () => {
  it('shows every line in the table with its due date, instalment, principal part and interest part', () => {
    render(<ScheduleTable lines={[FIRST, LAST]} provider={PROVIDER} caption="Repayment schedule, 2 instalments" />);

    const table = screen.getByRole('table', { name: 'Repayment schedule, 2 instalments' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('1');
    expect(rows[0]).toHaveTextContent('15 Dec 2026');
    expect(rows[0]).toHaveTextContent('₱5,253.33');
    expect(rows[0]).toHaveTextContent('₱3,333.33');
    expect(rows[0]).toHaveTextContent('₱1,920.00');
    expect(rows[1]).toHaveTextContent('36');
    expect(rows[1]).toHaveTextContent('15 Dec 2029');
    expect(rows[1]).toHaveTextContent('₱5,253.45');
    expect(rows[1]).toHaveTextContent('₱3,333.45');
  });

  it('shows the same lines as a list of cards with labelled amounts', () => {
    render(<ScheduleTable lines={[FIRST, LAST]} provider={PROVIDER} caption="Repayment schedule, 2 instalments" />);

    const cards = within(screen.getByRole('list', { name: 'Repayment schedule, 2 instalments' })).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(cards[1]).toHaveTextContent('Instalment 36, due 15 Dec 2029');
    expect(cards[1]).toHaveTextContent('Instalment₱5,253.45');
    expect(cards[1]).toHaveTextContent('Principal part₱3,333.45');
    expect(cards[1]).toHaveTextContent('Interest part₱1,920.00');
  });

  it('switches between the list and the table with CSS at a 448 px container (was 768 px viewport) and uses no fixed width', () => {
    const { container } = render(<ScheduleTable lines={[FIRST]} provider={PROVIDER} />);

    expect(screen.getByRole('table', { hidden: true })).toHaveClass('hidden', '@md:table');
    expect(screen.getByRole('list', { hidden: true })).toHaveClass('@md:hidden');
    expect(container.innerHTML).not.toMatch(/[ "](w-\[|min-w-[1-9[])|\[\d+(px|rem)\]/);
  });

  it('carries the Simulated badge beside the provider', () => {
    render(<ScheduleTable lines={[FIRST]} provider={PROVIDER} />);

    expect(screen.getByText('Simulated')).toBeVisible();
    expect(screen.getByText(PROVIDER)).toBeVisible();
  });

  it('shows an amount it cannot read as received, never as a wrong figure', () => {
    render(<ScheduleTable lines={[{ ...FIRST, instalment: 'n/a' }]} provider={PROVIDER} />);

    expect(within(screen.getByRole('table')).getByText('n/a')).toBeVisible();
  });

  it('says no instalments were returned, with the Simulated label, instead of an empty table', () => {
    render(<ScheduleTable lines={[]} provider={PROVIDER} />);

    expect(screen.getByRole('status')).toHaveTextContent('No instalments were returned by the simulated core banking service.');
    expect(screen.getByText('Simulated')).toBeVisible();
    expect(screen.queryByRole('table', { hidden: true })).not.toBeInTheDocument();
  });

  it('names the schedule "Repayment schedule" when no caption is given', () => {
    render(<ScheduleTable lines={[FIRST]} provider={PROVIDER} />);

    expect(screen.getByRole('table', { name: 'Repayment schedule' })).toBeInTheDocument();
  });
});

describe('ScheduleTable layout rule', () => {
  it('switches between table and cards on its own container width, never the viewport, so a narrow column never overflows', () => {
    const { container } = render(<ScheduleTable lines={[FIRST]} provider={PROVIDER} />);

    expect(container.firstElementChild).toHaveClass('@container');
    expect(screen.getByRole('table', { hidden: true })).toHaveClass('hidden', '@md:table');
    expect(screen.getByRole('list', { hidden: true })).toHaveClass('@md:hidden');
    expect(container.innerHTML).not.toMatch(/(^|[\s"])(sm|md|lg|xl):(table|hidden)/);
  });
});
