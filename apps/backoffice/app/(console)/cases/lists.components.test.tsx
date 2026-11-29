import { Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOEL_SUMMARY } from '@/test-support/application-fixtures';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { BookingExceptionsList } from './booking-exceptions-list';
import { CaseListView } from './case-list-view';

// console-ux "Case reference stays whole" and "Same empty state in both lists".

afterEach(cleanup);

describe('Case reference stays whole', () => {
  it('keeps the reference link on one line in the case list, in the table and in the cards', () => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, reference: 'APP-1008' }]} role={Role.LoanOfficer} />);

    const links = screen.getAllByRole('link', { name: 'APP-1008', hidden: true });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveClass('whitespace-nowrap');
    }
  });

  it('keeps the reference link on one line in the booking exceptions list', () => {
    render(
      <BookingExceptionsList
        rows={[
          {
            ...JOEL_SUMMARY,
            reference: 'APP-1008',
            bookingException: { kind: 'payout_not_started', label: 'Booked, payout not started', cause: null },
          },
        ]}
      />,
    );

    for (const link of screen.getAllByRole('link', { name: 'APP-1008', hidden: true })) {
      expect(link).toHaveClass('whitespace-nowrap');
    }
  });

  it('shows the case list headers in small uppercase, at least 11 px, and a soft row hover', () => {
    render(<CaseListView cases={[JOEL_SUMMARY]} role={Role.LoanOfficer} />);

    const table = screen.getByRole('table', { name: 'Cases, newest first', hidden: true });
    const header = within(table).getByRole('columnheader', { name: 'Reference', hidden: true }).closest('tr') as HTMLElement;
    expect(header).toHaveClass('uppercase', 'tracking-wide', 'text-xs');
    expect(within(table).getAllByRole('row', { hidden: true })[1]).toHaveClass('hover:bg-accent-soft');
  });
});

describe('Same empty state in both lists', () => {
  it('shows the existing text of each list in a status element with the same classes', () => {
    const cases = render(<CaseListView cases={[]} role={Role.LoanOfficer} />);
    const casesStatus = within(cases.container).getByRole('status');
    cleanup();
    const exceptions = render(<BookingExceptionsList rows={[]} />);
    const exceptionsStatus = within(exceptions.container).getByRole('status');

    expect(casesStatus).toHaveTextContent('No applications yet. Start one with "New application".');
    expect(exceptionsStatus).toHaveTextContent('There are no booking exceptions.');
    expect(casesStatus.className).toBe(exceptionsStatus.className);
    expect(casesStatus.className).toContain('border-dashed');
  });
});
