import { HTTP_STATUS, ProblemCode, type ApplicationSummary, type Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

// console-ux "Return lands on the case list with a notice": the `notice` query is attacker-controlled, so only
// the one allow-listed value may produce text, nothing from the address is echoed, and a refused or failed page
// shows no notice. list-notice.test.tsx has the headline cases; these try the rest.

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

const JOEL: ApplicationSummary = {
  id: '22222222-2222-4222-8222-222222222222',
  reference: 'APP-1002',
  applicantName: 'Joel Reyes',
  customerReference: 'SYN-0002',
  amount: '200000.00',
  tenorMonths: 24,
  status: 'REFERRED',
  grade: 'C',
  firstReason: 'Debt-to-income 43% is above 40%.',
  createdAt: '2026-11-28T02:00:00+00:00',
};

const RETURNED_NOTICE = 'Case returned to the loan officer.';

function homeFor(role: Role) {
  return { user: { id: 'u-1', displayName: 'Test User', role }, console: 'backoffice' as const, available: [], upcoming: [] };
}

type Query = Readonly<Record<string, string | string[] | undefined>>;

async function renderList(query: Query) {
  return render(await CasesPage({ searchParams: Promise.resolve(query) }));
}

beforeEach(() => {
  vi.mocked(getConsoleHome).mockResolvedValue(homeFor('approver'));
  vi.mocked(listApplications).mockResolvedValue([JOEL]);
  vi.mocked(listBookingExceptions).mockResolvedValue([]);
});
afterEach(cleanup);

describe('Case list notice (hostile queries)', () => {
  const HOSTILE = [
    'Returned',
    'RETURNED',
    ' returned',
    'returned ',
    'returned\n',
    'returned\u0000',
    'returned%20',
    'returned,returned',
    'returned&notice=returned',
    '',
    '0',
    'constructor',
    'hasOwnProperty',
    '__proto__',
    'toString',
    '<script>alert(1)</script>',
    '"><img src=x onerror=alert(1)>',
    'javascript:alert(1)',
    'Case returned to the loan officer.',
    'x'.repeat(10_000),
  ];

  it.each(HOSTILE.map((value) => [JSON.stringify(value.slice(0, 40)), value] as const))(
    'shows nothing for %s and echoes none of it',
    async (_label, value) => {
      const { container } = await renderList({ notice: value });

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(container).not.toHaveTextContent(RETURNED_NOTICE);
      if (value.length > 1) {
        expect(container.innerHTML).not.toContain(value.trim());
      }
      expect(container.querySelector('script, img')).toBeNull();
    },
  );

  it('shows nothing when the notice is repeated, even if one of the values is the allow-listed one', async () => {
    await renderList({ notice: ['returned', 'returned'] });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    cleanup();

    await renderList({ notice: ['unknown', 'returned'] });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('ignores other query keys, including one called "notice " with a trailing space', async () => {
    await renderList({ 'notice ': 'returned', message: RETURNED_NOTICE });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows exactly one notice for the allow-listed value, in a polite status that is not an alert', async () => {
    await renderList({ notice: 'returned' });

    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveTextContent(new RegExp(`^${RETURNED_NOTICE}$`));
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('keeps the heading "Cases" and the case rows beside the notice, with no link home', async () => {
    await renderList({ notice: 'returned' });

    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Back to the console home' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'APP-1002' }).length).toBeGreaterThan(0);
  });

  it('shows the notice for an approver, who is the one who returns a case, and leaves a loan officer\'s New application button alone', async () => {
    vi.mocked(getConsoleHome).mockResolvedValue(homeFor('approver'));
    await renderList({ notice: 'returned' });
    expect(screen.getByRole('status')).toHaveTextContent(RETURNED_NOTICE);
    expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
    cleanup();

    vi.mocked(getConsoleHome).mockResolvedValue(homeFor('loan_officer'));
    await renderList({ notice: 'returned' });
    expect(screen.getByRole('link', { name: 'New application' })).toBeVisible();
  });

  it('shows the notice above an empty case list too, and the empty text is still there', async () => {
    vi.mocked(listApplications).mockResolvedValue([]);

    await renderList({ notice: 'returned' });

    expect(screen.getByText(RETURNED_NOTICE)).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  });

  it('shows no notice when the API refuses the list for the role, only the refusal', async () => {
    vi.mocked(listApplications).mockRejectedValue(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, 'Your role cannot list cases.'));

    const { container } = await renderList({ notice: 'returned' });

    expect(container).not.toHaveTextContent(RETURNED_NOTICE);
    expect(screen.getByText('Your role cannot list cases.')).toBeVisible();
  });

  it('shows no notice when the API is unavailable, only the error', async () => {
    vi.mocked(listApplications).mockRejectedValue(
      new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'The API did not answer.'),
    );

    const { container } = await renderList({ notice: 'returned' });

    expect(container).not.toHaveTextContent(RETURNED_NOTICE);
    expect(screen.getByText('The API did not answer.')).toBeVisible();
  });

  it('does not put the notice on the booking exceptions list for a hostile value', async () => {
    vi.mocked(getConsoleHome).mockResolvedValue(homeFor('loan_operations'));

    const { container } = await renderList({ view: 'booking-exceptions', notice: '<b>returned</b>' });

    expect(screen.queryAllByRole('status').map((status) => status.textContent).join(' ')).not.toContain('returned');
    expect(container.innerHTML).not.toContain('<b>returned</b>');
  });
});
