import {
  ApplicationListView,
  ProblemCode,
  type ApplicationSummary,
  type BookingExceptionRow,
  type Role,
} from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  listApplicationsPage: vi.fn(),
}));

import { ApiProblem, getConsoleHome, listApplicationsPage } from '@/lib/api-client';
import CasesPage from './page';

const getHome = vi.mocked(getConsoleHome);
// The overloads of the real function cannot be mocked as one signature; the tests only use its request and its page.
const pageMock = vi.mocked(listApplicationsPage) as unknown as ReturnType<
  typeof vi.fn<(request: { view?: string; cursor?: string; limit: number }) => Promise<{ items: readonly unknown[]; next: string | null }>>
>;

const NEXT_CURSOR = '00000000-0000-4000-8000-000000000020';

function idFor(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function summary(index: number): ApplicationSummary {
  return {
    id: idFor(index),
    reference: `APP-${1000 + index}`,
    applicantName: `Applicant ${index}`,
    customerReference: `SYN-${String(index).padStart(4, '0')}`,
    amount: '150000.00',
    tenorMonths: 24,
    status: 'AUTO_APPROVED',
    grade: 'A',
    firstReason: null,
    createdAt: `2026-11-28T${String(index % 24).padStart(2, '0')}:00:00+00:00`,
  };
}

function exceptionRow(index: number): BookingExceptionRow {
  return {
    ...summary(index),
    status: 'BOOKING_FAILED',
    bookingException: {
      kind: 'booking_failed',
      label: 'Booking failed',
      cause: { outcome: 'unavailable', unavailableCause: 'timeout', rejectionCode: null, mismatchFields: [], text: 'timeout' },
    },
  };
}

function homeFor(role: Role) {
  return { user: { id: 'u-1', displayName: 'Test User', role }, console: 'backoffice' as const, available: [], upcoming: [] };
}

function props(query: Record<string, string | string[]> = {}) {
  return { searchParams: Promise.resolve(query) };
}

/** `count` cases, newest (highest index) first the way the API sends them. */
function newestFirstCases(count: number, build: (index: number) => unknown = summary) {
  return Array.from({ length: count }, (_unused, offset) => build(count - offset));
}

function tableRows() {
  return within(screen.getByRole('table', { hidden: true })).getAllByRole('row').slice(1);
}

beforeEach(() => {
  getHome.mockReset();
  pageMock.mockReset();
});

describe('The consoles show the case list 20 at a time, newest first (loan-applications)', () => {
  beforeEach(() => {
    getHome.mockResolvedValue(homeFor('loan_officer'));
  });

  it('First page of a long list: asks for 20, shows 20, says newest first, offers "Show older cases" and no "Back to newest"', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(20), next: NEXT_CURSOR });

    render(await CasesPage(props()));

    expect(pageMock).toHaveBeenCalledWith({ limit: 20 });
    expect(tableRows()).toHaveLength(20);
    expect(screen.getByText('Newest first, 20 per page.')).toBeVisible();
    expect(screen.getByRole('table', { name: 'Cases, newest first', hidden: true })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Case pages' });
    expect(within(nav).getByRole('link', { name: 'Show older cases' })).toHaveAttribute('href', `/cases?cursor=${NEXT_CURSOR}`);
    expect(screen.queryByRole('link', { name: 'Back to newest' })).not.toBeInTheDocument();
  });

  it('shows no total count or page number', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(20), next: NEXT_CURSOR });

    render(await CasesPage(props()));

    expect(screen.getByRole('navigation', { name: 'Case pages' })).not.toHaveTextContent(/\d/);
    expect(screen.queryByText(/\b(of|total)\b.*\bcases\b/i)).not.toBeInTheDocument();
  });

  it('shows neither link on a list that fits one page', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(3), next: null });

    render(await CasesPage(props()));

    expect(screen.queryByRole('navigation', { name: 'Case pages' })).not.toBeInTheDocument();
  });

  it('Older cases: passes the cursor to the API and shows the 5 older cases with "Back to newest" and no "Show older cases"', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(5), next: null });

    render(await CasesPage(props({ cursor: NEXT_CURSOR })));

    expect(pageMock).toHaveBeenCalledWith({ limit: 20, cursor: NEXT_CURSOR });
    expect(tableRows()).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Show older cases' })).not.toBeInTheDocument();
  });

  it('Older cases: focus moves to the "Cases" heading, so it does not start on the page body', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(5), next: null });

    render(await CasesPage(props({ cursor: NEXT_CURSOR })));

    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  it('A later page moves focus again: a new cursor re-focuses the heading', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(20), next: idFor(50) });
    const { rerender } = render(await CasesPage(props({ cursor: NEXT_CURSOR })));
    const heading = screen.getByRole('heading', { level: 1, name: 'Cases' });
    expect(heading).toHaveFocus();

    (document.activeElement as HTMLElement).blur();
    expect(heading).not.toHaveFocus();
    pageMock.mockResolvedValue({ items: newestFirstCases(20), next: null });
    rerender(await CasesPage(props({ cursor: idFor(50) })));

    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toHaveFocus();
  });

  it('First page: focus is not moved', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(20), next: NEXT_CURSOR });

    render(await CasesPage(props()));

    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).not.toHaveFocus();
  });

  it('Back to newest: the link carries no cursor, so the first page is asked for again', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(5), next: null });
    render(await CasesPage(props({ cursor: NEXT_CURSOR })));
    const href = screen.getByRole('link', { name: 'Back to newest' }).getAttribute('href');
    expect(href).toBe('/cases');

    pageMock.mockReset();
    pageMock.mockResolvedValue({ items: newestFirstCases(20), next: NEXT_CURSOR });
    render(await CasesPage(props()));

    expect(pageMock).toHaveBeenCalledWith({ limit: 20 });
  });

  it('Phone cards page the same way: one nav under the 20 cards, both links at least 44 px tall', async () => {
    pageMock.mockResolvedValue({ items: newestFirstCases(20), next: NEXT_CURSOR });

    const { container } = render(await CasesPage(props({ cursor: idFor(99) })));

    const cards = within(screen.getByRole('list', { name: 'Cases, newest first', hidden: true })).getAllByRole('listitem');
    expect(cards).toHaveLength(20);
    expect(screen.getAllByRole('navigation', { name: 'Case pages' })).toHaveLength(1);
    for (const name of ['Show older cases', 'Back to newest']) {
      expect(screen.getByRole('link', { name })).toHaveClass('min-h-touch');
    }
    expect(container.innerHTML).not.toMatch(/[ "](w-\[|min-w-[1-9[])|\[\d+(px|rem)\]/);
  });

  it('keeps "No applications yet" for a list that has no cases and no cursor', async () => {
    pageMock.mockResolvedValue({ items: [], next: null });

    render(await CasesPage(props()));

    expect(screen.getByRole('status')).toHaveTextContent('No applications yet');
    expect(screen.queryByText('Newest first, 20 per page.')).not.toBeInTheDocument();
  });

  it('says there are no older cases, not "No applications yet", for an empty page after the first', async () => {
    pageMock.mockResolvedValue({ items: [], next: null });

    render(await CasesPage(props({ cursor: NEXT_CURSOR })));

    expect(screen.getByRole('status')).toHaveTextContent('There are no older cases to show.');
    expect(screen.getByRole('status')).not.toHaveTextContent('No applications yet');
    expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases');
  });

  describe('A page that is no longer available', () => {
    it('turns the API 422 on the cursor into "page not available" with "Back to newest", not the generic error', async () => {
      pageMock.mockRejectedValue(new ApiProblem(422, ProblemCode.ValidationFailed, 'The request has invalid input.', { fieldErrors: [{ field: 'cursor', message: 'unknown' }] }));

      render(await CasesPage(props({ cursor: NEXT_CURSOR })));

      expect(screen.getByRole('heading', { level: 1, name: 'Page not available' })).toBeVisible();
      expect(screen.getByText(/That page of cases is not available\./)).toBeVisible();
      expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases');
      expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
    });

    it.each(['not-an-id', '../../etc'])('does not call the API for a cursor of the wrong shape (%j)', async (cursor) => {
      render(await CasesPage(props({ cursor })));

      expect(pageMock).not.toHaveBeenCalled();
      expect(screen.getByText(/That page of cases is not available\./)).toBeVisible();
      expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases');
      expect(screen.queryByText(cursor, { exact: false })).not.toBeInTheDocument();
    });

    it('does not call the API for an empty cursor', async () => {
      render(await CasesPage(props({ cursor: '' })));

      expect(pageMock).not.toHaveBeenCalled();
      expect(screen.getByText(/That page of cases is not available\./)).toBeVisible();
    });

    it('does not call the API for two cursors', async () => {
      render(await CasesPage(props({ cursor: [NEXT_CURSOR, idFor(3)] })));

      expect(pageMock).not.toHaveBeenCalled();
      expect(screen.getByText(/That page of cases is not available\./)).toBeVisible();
    });

    it('keeps the tab on the way back from an exceptions address', async () => {
      render(await CasesPage(props({ view: ApplicationListView.BookingExceptions, cursor: 'nope' })));

      expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases?view=booking-exceptions');
    });

    it('still shows the API message for other failures on a paged address', async () => {
      pageMock.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

      render(await CasesPage(props({ cursor: NEXT_CURSOR })));

      expect(screen.getByText('The service is not reachable. Try again shortly.')).toBeVisible();
      expect(screen.queryByText(/That page of cases is not available/)).not.toBeInTheDocument();
    });
  });
});

describe('The Booking exceptions tab pages (loan-booking)', () => {
  const exceptionsQuery = { view: ApplicationListView.BookingExceptions };

  beforeEach(() => {
    getHome.mockResolvedValue(homeFor('loan_operations'));
  });

  it('The Booking exceptions tab pages: 20 on the first page, older ones on the next, the tab kept in both links', async () => {
    pageMock.mockResolvedValueOnce({ items: newestFirstCases(20, exceptionRow), next: NEXT_CURSOR });

    const first = render(await CasesPage(props(exceptionsQuery)));

    expect(pageMock).toHaveBeenLastCalledWith({ view: 'booking-exceptions', limit: 20 });
    expect(within(screen.getByRole('table', { hidden: true })).getAllByRole('row').slice(1)).toHaveLength(20);
    expect(screen.getByText('Newest first, 20 per page.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Booking exceptions' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Show older cases' })).toHaveAttribute(
      'href',
      `/cases?view=booking-exceptions&cursor=${NEXT_CURSOR}`,
    );
    expect(screen.queryByRole('link', { name: 'Back to newest' })).not.toBeInTheDocument();
    first.unmount();

    pageMock.mockResolvedValueOnce({ items: newestFirstCases(5, exceptionRow), next: null });
    render(await CasesPage(props({ ...exceptionsQuery, cursor: NEXT_CURSOR })));

    expect(pageMock).toHaveBeenLastCalledWith({ view: 'booking-exceptions', limit: 20, cursor: NEXT_CURSOR });
    expect(within(screen.getByRole('table', { hidden: true })).getAllByRole('row').slice(1)).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'Booking exceptions' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases?view=booking-exceptions');
    expect(screen.queryByRole('link', { name: 'Show older cases' })).not.toBeInTheDocument();
  });

  it('An empty page that still has a next page: says there are none on this page yet and offers "Show older cases"', async () => {
    pageMock.mockResolvedValue({ items: [], next: NEXT_CURSOR });

    render(await CasesPage(props({ ...exceptionsQuery, cursor: idFor(77) })));

    expect(screen.getByRole('status')).toHaveTextContent('No booking exceptions on this page yet.');
    expect(screen.getByRole('link', { name: 'Show older cases' })).toHaveAttribute(
      'href',
      `/cases?view=booking-exceptions&cursor=${NEXT_CURSOR}`,
    );
    expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases?view=booking-exceptions');
  });

  it('keeps the first-page empty state when there are no exceptions and no next page', async () => {
    pageMock.mockResolvedValue({ items: [], next: null });

    render(await CasesPage(props(exceptionsQuery)));

    expect(screen.getByRole('status')).toHaveTextContent('There are no booking exceptions.');
    expect(screen.queryByRole('navigation', { name: 'Case pages' })).not.toBeInTheDocument();
  });

  it('turns the API 422 on a cursor into "page not available" with a way back to the Booking exceptions tab', async () => {
    pageMock.mockRejectedValue(new ApiProblem(422, ProblemCode.ValidationFailed, 'The request has invalid input.'));

    render(await CasesPage(props({ ...exceptionsQuery, cursor: NEXT_CURSOR })));

    expect(screen.getByText(/That page of cases is not available\./)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to newest' })).toHaveAttribute('href', '/cases?view=booking-exceptions');
  });
});
