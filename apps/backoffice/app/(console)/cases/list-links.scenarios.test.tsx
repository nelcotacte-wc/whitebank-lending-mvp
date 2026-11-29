import { Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOEL_SUMMARY, MARIA_SUMMARY } from '@/test-support/application-fixtures';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { BookingExceptionsList } from './booking-exceptions-list';
import { CaseListView } from './case-list-view';

// console-ux "Badge and back link do not touch", "Tap targets at phone width" (at the class level) and "Grades show
// as a badge" as the case list renders them.

afterEach(cleanup);

describe('Badge and back link do not touch', () => {
  it('stacks the Prototype badge and the back link with a gap of at least 8 px (gap-2)', () => {
    render(<CaseListView cases={[]} role={Role.LoanOfficer} />);

    const badge = screen.getByText('Prototype: services are simulated');
    const back = screen.getByRole('link', { name: 'Back to the console home' });
    expect(badge.parentElement).toBe(back.parentElement);
    expect(badge.parentElement).toHaveClass('flex', 'flex-col', 'gap-2');
  });
});

describe('Tap targets at phone width', () => {
  it('gives the "Back to …" link and every case reference link a 44 px minimum height', () => {
    render(<CaseListView cases={[JOEL_SUMMARY, MARIA_SUMMARY]} role={Role.LoanOfficer} />);

    const links = [
      screen.getByRole('link', { name: 'Back to the console home' }),
      ...screen.getAllByRole('link', { name: JOEL_SUMMARY.reference, hidden: true }),
      ...screen.getAllByRole('link', { name: MARIA_SUMMARY.reference, hidden: true }),
    ];
    expect(links).toHaveLength(5);
    for (const link of links) {
      expect(link).toHaveClass('min-h-touch', 'inline-flex', 'items-center');
    }
  });

  it('gives the case reference links of the booking exceptions list a 44 px minimum height', () => {
    const row = { ...JOEL_SUMMARY, bookingException: { kind: 'payout_not_started' as const, label: 'Booked, payout not started', cause: null } };
    render(<BookingExceptionsList rows={[row]} />);

    for (const link of screen.getAllByRole('link', { name: JOEL_SUMMARY.reference, hidden: true })) {
      expect(link).toHaveClass('min-h-touch', 'inline-flex', 'items-center');
    }
  });
});

describe('Grades show as a badge in the case list', () => {
  it('shows the grade as a badge named "Grade C" in the table and in the card, under the "Grade" column header', () => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, grade: 'C' }]} role={Role.LoanOfficer} />);

    const table = screen.getByRole('table', { hidden: true });
    expect(within(table).getByRole('columnheader', { name: 'Grade', hidden: true })).toBeInTheDocument();
    expect(within(table).getByRole('img', { name: 'Grade C', hidden: true })).toHaveTextContent('C');
    const card = within(screen.getByRole('list', { name: 'Cases, newest first', hidden: true })).getByRole('listitem', { hidden: true });
    expect(within(card).getByRole('img', { name: 'Grade C', hidden: true })).toHaveTextContent('C');
  });

  it('shows a dash and no badge when the case has no grade', () => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, grade: null }]} role={Role.LoanOfficer} />);

    expect(screen.queryByRole('img', { name: /^Grade/, hidden: true })).not.toBeInTheDocument();
    const table = screen.getByRole('table', { hidden: true });
    expect(within(table).getAllByRole('cell', { hidden: true })[4]).toHaveTextContent('—');
  });
});
