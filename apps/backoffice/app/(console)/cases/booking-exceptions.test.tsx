import { ProblemCode, type ApplicationSummary, type BookingExceptionRow, type Role } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const { withListPage } = await import('../../../test-support/list-page-double');
  return withListPage({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  listApplications: vi.fn(),
  listBookingExceptions: vi.fn(),
  });
});

import { ApiProblem, getConsoleHome, listApplications, listBookingExceptions } from '@/lib/api-client';
import CasesPage from './page';

const getHome = vi.mocked(getConsoleHome);
const list = vi.mocked(listApplications);
const exceptions = vi.mocked(listBookingExceptions);

function homeFor(role: Role) {
  return { user: { id: 'u-1', displayName: 'Test User', role }, console: 'backoffice' as const, available: [], upcoming: [] };
}

const BASE: ApplicationSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  reference: 'APP-1001',
  applicantName: 'Maria Santos',
  customerReference: 'SYN-0001',
  amount: '150000.00',
  tenorMonths: 24,
  status: 'BOOKED',
  grade: 'A',
  firstReason: null,
  createdAt: '2026-11-28T01:00:00+00:00',
};

const PAYOUT_FAILED: BookingExceptionRow = {
  ...BASE,
  bookingException: {
    kind: 'payout_failed',
    label: 'Booked, not yet disbursed',
    cause: { outcome: 'unavailable', unavailableCause: 'outage', rejectionCode: null, mismatchFields: [], text: 'outage' },
  },
};
const NOT_STARTED: BookingExceptionRow = {
  ...BASE,
  id: '22222222-2222-4222-8222-222222222222',
  reference: 'APP-1002',
  applicantName: 'Joel Reyes',
  createdAt: '2026-11-28T02:00:00+00:00',
  bookingException: { kind: 'payout_not_started', label: 'Booked, payout not started', cause: null },
};
const BOOKING_FAILED: BookingExceptionRow = {
  ...BASE,
  id: '33333333-3333-4333-8333-333333333333',
  reference: 'APP-1003',
  applicantName: 'Ramon Cruz',
  status: 'BOOKING_FAILED',
  createdAt: '2026-11-28T03:00:00+00:00',
  bookingException: {
    kind: 'booking_failed',
    label: 'Booking failed',
    cause: { outcome: 'rejected', unavailableCause: null, rejectionCode: 'ALREADY_BOOKED', mismatchFields: [], text: 'rejected (ALREADY_BOOKED)' },
  },
};

const FIXED_WIDTH = /[ "](w-\[|min-w-[1-9[])|\[\d+(px|rem)\]/;

function pageProps(view?: string) {
  return { searchParams: Promise.resolve(view === undefined ? {} : { view }) };
}

beforeEach(() => {
  getHome.mockReset();
  list.mockReset();
  exceptions.mockReset();
  list.mockResolvedValue([]);
});

describe('Case list tabs (loan-booking: Booking exceptions filter in the console)', () => {
  it.each<Role>(['loan_operations', 'loan_operations_supervisor'])('offers %s the "Booking exceptions" tab beside the plain list', async (role) => {
    getHome.mockResolvedValue(homeFor(role));

    render(await CasesPage(pageProps()));

    const tabs = screen.getByRole('navigation', { name: 'Case list views' });
    expect(within(tabs).getByRole('link', { name: 'All cases' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Booking exceptions' })).toHaveAttribute('href', '/cases?view=booking-exceptions');
    expect(exceptions).not.toHaveBeenCalled();
  });

  it.each<Role>(['loan_officer', 'approver', 'tenant_admin'])('offers %s no tab', async (role) => {
    getHome.mockResolvedValue(homeFor(role));

    render(await CasesPage(pageProps()));

    expect(screen.queryByRole('navigation', { name: 'Case list views' })).not.toBeInTheDocument();
  });

  it('gives a role without the tab the plain list even when the address asks for the exceptions', async () => {
    getHome.mockResolvedValue(homeFor('loan_officer'));
    list.mockResolvedValue([{ ...BASE, status: 'REFERRED' }]);

    render(await CasesPage(pageProps('booking-exceptions')));

    expect(exceptions).not.toHaveBeenCalled();
    expect(screen.getByRole('table', { name: 'Cases, newest first' })).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Case list views' })).not.toBeInTheDocument();
  });

  it('ignores a view it does not know and shows the plain list', async () => {
    getHome.mockResolvedValue(homeFor('loan_operations'));

    render(await CasesPage(pageProps('everything')));

    expect(exceptions).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'All cases' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('Booking exceptions tab (loan-booking: Booked cases in the exceptions tab)', () => {
  beforeEach(() => {
    getHome.mockResolvedValue(homeFor('loan_operations'));
    exceptions.mockResolvedValue([PAYOUT_FAILED, BOOKING_FAILED, NOT_STARTED]);
  });

  it('names the list with a visible "Booking exceptions" heading under the tabs', async () => {
    render(await CasesPage(pageProps('booking-exceptions')));

    expect(screen.getByRole('heading', { level: 2, name: 'Booking exceptions' })).toBeVisible();
  });

  it('shows no such heading on the plain list', async () => {
    list.mockResolvedValue([]);
    render(await CasesPage(pageProps(undefined)));

    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  });

  it('marks the tab as chosen and asks the API for the exceptions only', async () => {
    render(await CasesPage(pageProps('booking-exceptions')));

    expect(screen.getByRole('link', { name: 'Booking exceptions' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'All cases' })).not.toHaveAttribute('aria-current');
    expect(exceptions).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled();
  });

  it('words each row as the case page does, with the cause, newest first, each linking to its case', async () => {
    render(await CasesPage(pageProps('booking-exceptions')));

    const rows = within(screen.getByRole('table', { name: 'Booking exceptions, newest first' })).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['APP-1003', 'APP-1002', 'APP-1001']);

    const [failed, notStarted, payoutFailed] = rows as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(failed).getByRole('link', { name: 'APP-1003' })).toHaveAttribute('href', `/cases/${BOOKING_FAILED.id}`);
    expect(failed).toHaveTextContent('Booking failed');
    expect(failed).toHaveTextContent('rejected (ALREADY_BOOKED)');
    expect(failed).not.toHaveTextContent('Booked, not yet disbursed');
    expect(failed).not.toHaveTextContent('Booked, payout not started');
    expect(notStarted).toHaveTextContent('Booked, payout not started');
    expect(payoutFailed).toHaveTextContent('Booked, not yet disbursed');
    expect(payoutFailed).toHaveTextContent('outage');
    expect(payoutFailed).toHaveTextContent('₱150,000.00 over 24 months');
  });

  it('also renders stacked cards, shown below 1024 px, with the same wording and no fixed width', async () => {
    const { container } = render(await CasesPage(pageProps('booking-exceptions')));

    expect(screen.getByRole('table', { hidden: true })).toHaveClass('hidden', 'lg:table');
    const cards = within(screen.getByRole('list', { name: 'Booking exceptions, newest first', hidden: true })).getAllByRole('listitem');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent('Booking failed');
    expect(cards[0]).toHaveTextContent('Cause: rejected (ALREADY_BOOKED)');
    expect(cards[1]).toHaveTextContent('Booked, payout not started');
    expect(cards[1]).not.toHaveTextContent('Cause:');
    expect(cards[2]).toHaveTextContent('Booked, not yet disbursed');
    expect(cards[2]).toHaveTextContent('Cause: outage');
    expect(container.innerHTML).not.toMatch(FIXED_WIDTH);
  });

  it('explains an empty list and keeps the tabs', async () => {
    exceptions.mockResolvedValue([]);

    render(await CasesPage(pageProps('booking-exceptions')));

    expect(screen.getByRole('status')).toHaveTextContent('There are no booking exceptions.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All cases' })).toBeVisible();
  });

  it('shows the API text in the error view, and retries into the same tab', async () => {
    exceptions.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

    render(await CasesPage(pageProps('booking-exceptions')));

    expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/cases?view=booking-exceptions');
  });
});
