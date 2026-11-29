import { type ApplicationStatus, APPLICATION_STATUSES, type BookingExceptionRow, Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOEL_SUMMARY, MARIA_SUMMARY, RAMON_SUMMARY } from '@/test-support/application-fixtures';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { BookingExceptionsList } from './booking-exceptions-list';
import { CaseListView } from './case-list-view';

// console-ux "Status pills show a tone...", "Case reference stays whole" and "Same empty state in both lists", as
// the two lists render them.

afterEach(cleanup);

const TONES: Readonly<Record<ApplicationStatus, string>> = {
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

const LABELS: Readonly<Record<ApplicationStatus, string>> = {
  AUTO_APPROVED: 'Auto-approved',
  APPROVED: 'Approved',
  OFFER_ACCEPTED: 'Offer accepted',
  BOOKED: 'Booked',
  DISBURSED: 'Disbursed',
  REFERRED: 'Referred for review',
  RECOMMENDED: 'Recommended',
  BOOKING_PENDING_CHECK: 'Booking pending check',
  AUTO_DECLINED: 'Auto-declined',
  DECLINED: 'Declined',
  BOOKING_FAILED: 'Booking failed',
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
};

const EMPTY_BY_ROLE: ReadonlyArray<readonly [Role, string]> = [
  [Role.LoanOfficer, 'No applications yet. Start one with "New application".'],
  [Role.Approver, 'There are no cases to show. Cases reach approvers once a loan officer recommends them.'],
  [Role.LoanOperations, 'There are no cases to show. Cases reach loan operations from offer acceptance.'],
  [Role.LoanOperationsSupervisor, 'There are no cases to show. Cases reach loan operations from offer acceptance.'],
  [Role.TenantAdmin, 'There are no cases to show for this role.'],
];

const NO_EXCEPTIONS = 'There are no booking exceptions. Failed bookings, and booked cases that have no payout yet, are listed here.';

function exception(status: ApplicationStatus, reference: string, id: string): BookingExceptionRow {
  return {
    ...JOEL_SUMMARY,
    id,
    reference,
    status,
    bookingException: { kind: 'payout_not_started', label: 'Booked, payout not started', cause: null },
  };
}

describe('Every status pill in the case list shows its tone and label', () => {
  it.each(APPLICATION_STATUSES)('%s shows its tone and label in the table and in the card', (status) => {
    const { container } = render(<CaseListView cases={[{ ...JOEL_SUMMARY, status }]} role={Role.LoanOfficer} />);

    const pills = Array.from(container.querySelectorAll('[data-tone]'));
    expect(pills).toHaveLength(2);
    for (const pill of pills) {
      expect(pill).toHaveAttribute('data-tone', TONES[status]);
      expect(pill.textContent).toBe(LABELS[status]);
    }
  });

  it('keeps "Booking pending check" on one line in the table and in the card', () => {
    const { container } = render(<CaseListView cases={[{ ...JOEL_SUMMARY, status: 'BOOKING_PENDING_CHECK' }]} role={Role.LoanOperations} />);

    const pills = Array.from(container.querySelectorAll('[data-tone]'));
    expect(pills).toHaveLength(2);
    for (const pill of pills) {
      expect(pill).toHaveClass('whitespace-nowrap');
    }
  });

  it('puts the pill in the Status column of the table, not in another column', () => {
    render(<CaseListView cases={[MARIA_SUMMARY]} role={Role.LoanOfficer} />);

    const table = screen.getByRole('table', { name: 'Cases, newest first', hidden: true });
    const status = within(table).getByRole('cell', { name: 'Auto-approved', hidden: true });
    const column = Array.from(status.parentElement?.children ?? []).indexOf(status);
    const headers = within(table).getAllByRole('columnheader', { hidden: true });
    expect(headers[column]).toHaveTextContent('Status');
  });

  it('shows no pill as a button or link', () => {
    const { container } = render(<CaseListView cases={[JOEL_SUMMARY, MARIA_SUMMARY, RAMON_SUMMARY]} role={Role.LoanOfficer} />);

    for (const pill of Array.from(container.querySelectorAll('[data-tone]'))) {
      expect(pill.closest('a, button')).toBeNull();
    }
  });
});

describe('Every status pill in the booking exceptions list shows its tone and label', () => {
  it.each(['BOOKING_FAILED', 'BOOKED', 'DISBURSED'] as const)('%s shows its tone and label in the table and in the card', (status) => {
    const { container } = render(<BookingExceptionsList rows={[exception(status, 'APP-1008', 'id-1')]} />);

    const pills = Array.from(container.querySelectorAll('[data-tone]'));
    expect(pills).toHaveLength(2);
    for (const pill of pills) {
      expect(pill).toHaveAttribute('data-tone', TONES[status]);
      expect(pill.textContent).toBe(LABELS[status]);
      expect(pill).toHaveClass('whitespace-nowrap');
    }
  });
});

describe('Case reference stays whole', () => {
  const REFERENCES = ['APP-1008', 'APP-100000008', 'APP-1'];

  it('keeps every reference link on one line, in the table and in the cards, for every case', () => {
    const cases = REFERENCES.map((reference, index) => ({ ...JOEL_SUMMARY, id: `id-${index}`, reference }));
    render(<CaseListView cases={cases} role={Role.LoanOfficer} />);

    for (const reference of REFERENCES) {
      const links = screen.getAllByRole('link', { name: reference, hidden: true });
      expect(links).toHaveLength(2);
      for (const link of links) {
        expect(link).toHaveClass('whitespace-nowrap');
      }
    }
  });

  it('keeps every reference link on one line in the booking exceptions list, in the table and in the cards', () => {
    const rows = REFERENCES.map((reference, index) => exception('BOOKED', reference, `id-${index}`));
    render(<BookingExceptionsList rows={rows} />);

    for (const reference of REFERENCES) {
      const links = screen.getAllByRole('link', { name: reference, hidden: true });
      expect(links).toHaveLength(2);
      for (const link of links) {
        expect(link).toHaveClass('whitespace-nowrap');
      }
    }
  });

  it('keeps the booking exceptions view of the case list on one line too', () => {
    render(<CaseListView cases={[]} role={Role.LoanOperations} exceptions={[exception('BOOKING_FAILED', 'APP-1008', 'id-1')]} />);

    for (const link of screen.getAllByRole('link', { name: 'APP-1008', hidden: true })) {
      expect(link).toHaveClass('whitespace-nowrap');
    }
  });

  it('allows no class that wraps, breaks anywhere or truncates on the link, its cell or its card', () => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, reference: 'APP-1008' }]} role={Role.LoanOfficer} />);

    for (const link of screen.getAllByRole('link', { name: 'APP-1008', hidden: true })) {
      for (let element: HTMLElement | null = link; element !== null && element.tagName !== 'MAIN'; element = element.parentElement) {
        expect(element.className).not.toMatch(/break-all|\bwrap-anywhere\b|\bwhitespace-normal\b|\bwhitespace-pre-wrap\b|\btruncate\b|\btext-ellipsis\b/);
      }
    }
  });

  it('shows the reference text exactly, unchanged, inside the link', () => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, reference: 'APP-1008' }]} role={Role.LoanOfficer} />);

    for (const link of screen.getAllByRole('link', { name: 'APP-1008', hidden: true })) {
      expect(link.textContent).toBe('APP-1008');
      expect(link).toHaveAttribute('href', `/cases/${JOEL_SUMMARY.id}`);
    }
  });
});

describe('Same empty state in both lists', () => {
  it.each(EMPTY_BY_ROLE)('shows the exact empty text for %s in one polite status element', (role, text) => {
    const { container } = render(<CaseListView cases={[]} role={role} />);

    const statuses = within(container).getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe(text);
  });

  it('shows the exact text the e2e harness waits for, for the loan officer', () => {
    render(<CaseListView cases={[]} role={Role.LoanOfficer} />);

    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('No applications yet. Start one with "New application".');
    expect(screen.getByText('No applications yet. Start one with "New application".')).toHaveAttribute('role', 'status');
  });

  it('gives all five roles and the booking exceptions list the very same presentation', () => {
    const classes: Array<string | undefined> = [];
    for (const [role] of EMPTY_BY_ROLE) {
      const { container } = render(<CaseListView cases={[]} role={role} />);
      classes.push(container.querySelector('[role="status"]')?.className);
      cleanup();
    }
    const exceptions = render(<BookingExceptionsList rows={[]} />);
    classes.push(exceptions.container.querySelector('[role="status"]')?.className);

    expect(classes[0]).toBeTruthy();
    expect(new Set(classes).size).toBe(1);
  });

  it('shows the exact empty text of the booking exceptions list in one status element', () => {
    const { container } = render(<BookingExceptionsList rows={[]} />);

    const statuses = within(container).getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe(NO_EXCEPTIONS);
  });

  it('shows the same text and status in the booking exceptions view of the case list', () => {
    const { container } = render(<CaseListView cases={[]} role={Role.LoanOperationsSupervisor} exceptions={[]} />);

    const statuses = within(container).getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe(NO_EXCEPTIONS);
    expect(screen.getByRole('heading', { name: 'Booking exceptions' })).toBeVisible();
  });

  it('shows the exceptions text, not the case-list text, when the exceptions view is empty but cases exist', () => {
    const { container } = render(<CaseListView cases={[JOEL_SUMMARY]} role={Role.LoanOperations} exceptions={[]} />);

    expect(within(container).getByRole('status').textContent).toBe(NO_EXCEPTIONS);
    expect(screen.queryByText('Cases, newest first')).not.toBeInTheDocument();
  });

  it('never announces an empty state as an alert', () => {
    render(<CaseListView cases={[]} role={Role.Approver} />);
    render(<BookingExceptionsList rows={[]} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows no table, card list or column headers when the list is empty', () => {
    render(<CaseListView cases={[]} role={Role.LoanOfficer} />);

    expect(screen.queryByRole('table', { hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Cases, newest first', hidden: true })).not.toBeInTheDocument();
  });

  it('shows no empty state when the lists have rows', () => {
    const cases = render(<CaseListView cases={[JOEL_SUMMARY]} role={Role.LoanOfficer} />);
    expect(within(cases.container).queryByRole('status')).not.toBeInTheDocument();
    cleanup();
    const exceptions = render(<BookingExceptionsList rows={[exception('BOOKED', 'APP-1008', 'id-1')]} />);

    expect(within(exceptions.container).queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps a return notice and the empty state as two separate status elements', () => {
    const { container } = render(<CaseListView cases={[]} role={Role.LoanOfficer} notice="Case returned to the loan officer." />);

    const statuses = within(container).getAllByRole('status');
    expect(statuses.map((status) => status.textContent)).toEqual([
      'Case returned to the loan officer.',
      'No applications yet. Start one with "New application".',
    ]);
    expect(statuses[0]?.className).not.toBe(statuses[1]?.className);
  });

  it('keeps the list heading and its links when the list is empty', () => {
    render(<CaseListView cases={[]} role={Role.LoanOfficer} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'New application' })).toBeVisible();
  });
});
