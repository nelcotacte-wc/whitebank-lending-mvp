import type * as ApiClient from '@/lib/api-client';
import { type BookingExceptionRow, BOOKING_EXCEPTION_LABELS, type Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bookingAttempt,
  CAN_RETRY_DISBURSEMENT,
  exceptionRow,
  JOEL_CASE_ID,
  joelOfferAcceptedCase,
  MARIA_ACCOUNT_NUMBER,
  MARIA_CASE_ID,
  mariaBookedCase,
  mariaBookingFailedCase,
  NO_CASE_ACTIONS,
  payoutUnavailable,
  RAMON_CASE_ID,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

// Scenarios of loan-booking and loan-disbursement for the staff console's "Booking exceptions" tab on the case
// list (page part): the rows, their wording (the case page's own), the links and the layout at 360 and 1280 px.
// The API decides which cases are listed; only the API client and the Next.js runtime are faked.

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const { withListPage } = await import('../../../test-support/list-page-double');
  return withListPage({
  ...(await importOriginal<typeof ApiClient>()),
  getApplication: vi.fn(),
  getConsoleHome: vi.fn(),
  listApplications: vi.fn(),
  listBookingExceptions: vi.fn(),
  });
});

import { getApplication, getConsoleHome, listApplications, listBookingExceptions } from '@/lib/api-client';
import CaseDetailPage from './[id]/page';
import CasesPage from './page';

const homeMock = vi.mocked(getConsoleHome);
const listMock = vi.mocked(listApplications);
const exceptionsMock = vi.mocked(listBookingExceptions);

const TAB = 'Booking exceptions';
const LIST_NAME = 'Booking exceptions, newest first';

const timeoutAttempt = bookingAttempt({ sequence: 1, unavailableCause: 'timeout' });
const rejectedAttempt = bookingAttempt({ sequence: 1, outcome: 'rejected', unavailableCause: null, rejectionCode: 'ALREADY_BOOKED' });

// Maria Santos: BOOKING_FAILED, timeout. Joel Reyes: BOOKING_FAILED, rejected (ALREADY_BOOKED).
const mariaFailedTimeout = exceptionRow(mariaBookingFailedCase([timeoutAttempt]), '2026-11-28T06:00:00.000Z', {
  kind: 'booking_failed',
  label: BOOKING_EXCEPTION_LABELS.booking_failed,
  cause: { outcome: 'unavailable', unavailableCause: 'timeout', rejectionCode: null, mismatchFields: [], text: 'timeout' },
});
const joelFailedRejected = exceptionRow(
  mariaBookingFailedCase([rejectedAttempt], { id: JOEL_CASE_ID, reference: 'APP-1002', applicant: joelOfferAcceptedCase().applicant }),
  '2026-11-28T06:30:00.000Z',
  {
    kind: 'booking_failed',
    label: BOOKING_EXCEPTION_LABELS.booking_failed,
    cause: { outcome: 'rejected', unavailableCause: null, rejectionCode: 'ALREADY_BOOKED', mismatchFields: [], text: 'rejected (ALREADY_BOOKED)' },
  },
);
// Booked cases: Maria's payout failed (outage); Joel's payout never started; Ramon is the other BOOKING_FAILED case (timeout).
const mariaPayoutFailed = exceptionRow(mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)]), '2026-11-28T07:00:00.000Z', {
  kind: 'payout_failed',
  label: BOOKING_EXCEPTION_LABELS.payout_failed,
  cause: { outcome: 'unavailable', unavailableCause: 'outage', rejectionCode: null, mismatchFields: [], text: 'outage' },
});
const joelNotStarted = exceptionRow(
  mariaBookedCase([], { id: JOEL_CASE_ID, reference: 'APP-1002', applicant: joelOfferAcceptedCase().applicant }),
  '2026-11-28T07:30:00.000Z',
  { kind: 'payout_not_started', label: BOOKING_EXCEPTION_LABELS.payout_not_started, cause: null },
);
const ramonFailedTimeout = exceptionRow(
  mariaBookingFailedCase([timeoutAttempt], { id: RAMON_CASE_ID, reference: 'APP-1003', applicant: ramonDeclinedCase().applicant }),
  '2026-11-28T08:00:00.000Z',
  {
    kind: 'booking_failed',
    label: BOOKING_EXCEPTION_LABELS.booking_failed,
    cause: { outcome: 'unavailable', unavailableCause: 'timeout', rejectionCode: null, mismatchFields: [], text: 'timeout' },
  },
);

function viewAs(role: Role, rows: readonly BookingExceptionRow[]): void {
  homeMock.mockResolvedValue({
    user: { id: 'u-test', displayName: role === 'loan_operations' ? 'Marco Bautista' : 'Ella Reyes', role },
    console: 'backoffice',
    available: [],
    upcoming: [],
  });
  exceptionsMock.mockResolvedValue(rows);
}

async function openExceptionsTab() {
  return render(await CasesPage({ searchParams: Promise.resolve({ view: 'booking-exceptions' }) }));
}

function tableRows(): HTMLElement[] {
  return within(screen.getByRole('table', { name: LIST_NAME })).getAllByRole('row').slice(1);
}

function rowOf(reference: string): HTMLElement {
  const row = tableRows().find((candidate) => within(candidate).queryByRole('link', { name: reference }));
  if (!row) {
    throw new Error(`No row for ${reference}`);
  }
  return row;
}

function cardOf(reference: string): HTMLElement {
  const cards = within(screen.getByRole('list', { name: LIST_NAME, hidden: true })).getAllByRole('listitem', { hidden: true });
  const card = cards.find((candidate) => candidate.textContent?.includes(reference));
  if (!card) {
    throw new Error(`No card for ${reference}`);
  }
  return card;
}

beforeEach(() => {
  homeMock.mockReset();
  listMock.mockReset();
  exceptionsMock.mockReset();
  listMock.mockResolvedValue([]);
});
afterEach(cleanup);

describe('loan-booking: Loan operations finds failed bookings in the booking exceptions list (page part)', () => {
  describe('Scenario: Booking exceptions filter in the console', () => {
    beforeEach(() => viewAs('loan_operations', [mariaFailedTimeout, joelFailedRejected]));

    it('shows the two cases when Marco chooses "Booking exceptions"', async () => {
      await openExceptionsTab();

      expect(tableRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['APP-1002', 'APP-1001']);
    });

    it('shows Maria Santos\'s case as "Booking failed" with the cause "timeout"', async () => {
      await openExceptionsTab();

      const row = rowOf('APP-1001');
      expect(row).toHaveTextContent('Maria Santos');
      expect(row).toHaveTextContent('Booking failed');
      expect(row).toHaveTextContent('timeout');
    });

    it('shows Joel Reyes\'s case as "Booking failed" with the cause "rejected (ALREADY_BOOKED)"', async () => {
      await openExceptionsTab();

      const row = rowOf('APP-1002');
      expect(row).toHaveTextContent('Joel Reyes');
      expect(row).toHaveTextContent('Booking failed');
      expect(row).toHaveTextContent('rejected (ALREADY_BOOKED)');
    });

    it('links each row to its case page', async () => {
      await openExceptionsTab();

      expect(within(rowOf('APP-1001')).getByRole('link', { name: 'APP-1001' })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
      expect(within(rowOf('APP-1002')).getByRole('link', { name: 'APP-1002' })).toHaveAttribute('href', `/cases/${JOEL_CASE_ID}`);
    });

    it('reads neither "Booked, not yet disbursed" nor "Booked, payout not started" on a BOOKING_FAILED row', async () => {
      await openExceptionsTab();

      for (const row of tableRows()) {
        expect(row).not.toHaveTextContent('Booked, not yet disbursed');
        expect(row).not.toHaveTextContent('Booked, payout not started');
      }
    });

    it('chooses the tab, keeping "All cases" one click away', async () => {
      await openExceptionsTab();

      expect(screen.getByRole('link', { name: TAB })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('link', { name: 'All cases' })).toHaveAttribute('href', '/cases');
    });

    it('is readable at 360 px: stacked cards with the same wording, a wide table hidden below 1024 px and no fixed widths', async () => {
      const { container } = await openExceptionsTab();

      expect(screen.getByRole('table', { name: LIST_NAME, hidden: true })).toHaveClass('hidden', 'lg:table');
      const card = cardOf('APP-1001');
      expect(card).toHaveTextContent('Booking failed');
      expect(card).toHaveTextContent('timeout');
      expect(within(card).getByRole('link', { name: 'APP-1001', hidden: true })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
      expect(screen.getByRole('list', { name: LIST_NAME, hidden: true })).toHaveClass('lg:hidden');
      for (const element of container.querySelectorAll('*')) {
        expect(element.getAttribute('class') ?? '').not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(element.getAttribute('class') ?? '').not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('is readable at 1280 px: the table has a column for the status, the exception and the cause', async () => {
      await openExceptionsTab();

      const headers = within(screen.getByRole('table', { name: LIST_NAME })).getAllByRole('columnheader').map((header) => header.textContent);
      expect(headers).toEqual(expect.arrayContaining(['Reference', 'Applicant', 'Status', 'Booking exception', 'Cause']));
    });
  });

  describe('Scenario: Booked cases in the exceptions tab', () => {
    beforeEach(() => viewAs('loan_operations', [mariaPayoutFailed, joelNotStarted, ramonFailedTimeout]));

    it('shows Maria Santos\'s case as "Booked, not yet disbursed"', async () => {
      await openExceptionsTab();

      expect(rowOf('APP-1001')).toHaveTextContent('Booked, not yet disbursed');
    });

    it('shows Joel Reyes\'s case as "Booked, payout not started"', async () => {
      await openExceptionsTab();

      expect(rowOf('APP-1002')).toHaveTextContent('Booked, payout not started');
    });

    it('shows the other case as "Booking failed" with the cause "timeout"', async () => {
      await openExceptionsTab();

      const row = rowOf('APP-1003');
      expect(row).toHaveTextContent('Booking failed');
      expect(row).toHaveTextContent('timeout');
    });

    it('links each row to its case page', async () => {
      await openExceptionsTab();

      expect(within(rowOf('APP-1001')).getByRole('link', { name: 'APP-1001' })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
      expect(within(rowOf('APP-1002')).getByRole('link', { name: 'APP-1002' })).toHaveAttribute('href', `/cases/${JOEL_CASE_ID}`);
      expect(within(rowOf('APP-1003')).getByRole('link', { name: 'APP-1003' })).toHaveAttribute('href', `/cases/${RAMON_CASE_ID}`);
    });

    it('shows no cause for a booked case whose payout never started', async () => {
      await openExceptionsTab();

      expect(rowOf('APP-1002')).not.toHaveTextContent(/outage|timeout|rejected|mismatch/);
    });
  });
});

describe('loan-disbursement: booked cases without a payout are worded the same everywhere (page part)', () => {
  describe('Scenario: Failed payout in the booking exceptions view (page part)', () => {
    it.each<[string, Role]>([
      ['Marco Bautista', 'loan_operations'],
      ['Ella Reyes', 'loan_operations_supervisor'],
    ])('lists Maria Santos\'s case as "Booked, not yet disbursed" with the cause for %s', async (_name, role) => {
      viewAs(role, [mariaPayoutFailed]);

      await openExceptionsTab();

      const row = rowOf('APP-1001');
      expect(row).toHaveTextContent('Booked, not yet disbursed');
      expect(row).toHaveTextContent('outage');
    });

    it('words the row as the case page does', async () => {
      viewAs('loan_operations', [mariaPayoutFailed]);
      await openExceptionsTab();
      const rowLabel = BOOKING_EXCEPTION_LABELS.payout_failed;
      expect(rowOf('APP-1001')).toHaveTextContent(rowLabel);
      cleanup();

      vi.mocked(getApplication).mockResolvedValue({ ...mariaPayoutFailedDetail(), actions: CAN_RETRY_DISBURSEMENT });
      render(await CaseDetailPage({ params: Promise.resolve({ id: MARIA_CASE_ID }), searchParams: Promise.resolve({}) }));

      expect(screen.getByText(new RegExp(`^${rowLabel}\\.`))).toBeVisible();
    });
  });

  describe('Scenario: Booked case whose payout never started (page part)', () => {
    it('shows her case as "Booked, payout not started" in the booking exceptions list', async () => {
      viewAs('loan_operations', [{ ...joelNotStarted, id: MARIA_CASE_ID, reference: 'APP-1001', applicantName: 'Maria Santos' }]);

      await openExceptionsTab();

      expect(rowOf('APP-1001')).toHaveTextContent('Booked, payout not started');
    });
  });

  describe('Scenario: Payout retry ends rejected or mismatch (list part)', () => {
    it.each([
      ['rejected', 'ALREADY_DISBURSED', 'rejected (ALREADY_DISBURSED)'],
      ['mismatch', null, 'mismatch (amount)'],
    ] as const)('still shows her case as "Booked, not yet disbursed" after a payout that ended %s', async (outcome, code, text) => {
      viewAs('loan_operations', [
        {
          ...mariaPayoutFailed,
          bookingException: {
            kind: 'payout_failed',
            label: BOOKING_EXCEPTION_LABELS.payout_failed,
            cause: {
              outcome,
              unavailableCause: null,
              rejectionCode: code,
              mismatchFields: outcome === 'mismatch' ? ['amount'] : [],
              text,
            },
          },
        },
      ]);

      await openExceptionsTab();

      const row = rowOf('APP-1001');
      expect(row).toHaveTextContent('Booked, not yet disbursed');
      expect(row).toHaveTextContent(text);
    });
  });

  describe('Scenario: Disbursed case leaves the exceptions view (page part)', () => {
    it('explains an empty list once nothing is booked without a payout', async () => {
      viewAs('loan_operations', []);

      await openExceptionsTab();

      expect(screen.getByRole('status')).toHaveTextContent('There are no booking exceptions.');
      expect(screen.queryByRole('link', { name: 'APP-1001' })).not.toBeInTheDocument();
    });
  });
});

describe('loan-booking: An approver sees none (page part)', () => {
  it('offers an approver no "Booking exceptions" tab and does not ask the API for the list', async () => {
    viewAs('approver', []);
    listMock.mockResolvedValue([]);

    await openExceptionsTab();

    expect(screen.queryByRole('link', { name: TAB })).not.toBeInTheDocument();
    expect(exceptionsMock).not.toHaveBeenCalled();
  });

  it('offers a loan officer no tab either', async () => {
    viewAs('loan_officer', []);

    render(await CasesPage({ searchParams: Promise.resolve({}) }));

    expect(screen.queryByRole('navigation', { name: 'Case list views' })).not.toBeInTheDocument();
  });
});

/** Maria Santos's BOOKED case after a payout outage, the same case the list row stands for. */
function mariaPayoutFailedDetail() {
  return mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)], { actions: NO_CASE_ACTIONS });
}
