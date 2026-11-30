import type { ApplicationSummary } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

// console-ux "Return lands on the case list with a notice": only the allow-listed value shows a notice, in a
// polite status element, and nothing from the URL is echoed.

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const { withListPage } = await import('../../../test-support/list-page-double');
  return withListPage({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  listApplications: vi.fn(),
  });
});

import { getConsoleHome, listApplications } from '@/lib/api-client';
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

async function renderList(notice?: string | string[]) {
  const searchParams = Promise.resolve(notice === undefined ? {} : { notice });
  return render(await CasesPage({ searchParams }));
}

beforeEach(() => {
  vi.mocked(getConsoleHome).mockResolvedValue({
    user: { id: 'u-1', displayName: 'Test User', role: 'loan_officer' },
    console: 'backoffice',
    available: [],
    upcoming: [],
  });
  vi.mocked(listApplications).mockResolvedValue([JOEL]);
});
afterEach(cleanup);

describe('Case list notice', () => {
  it('shows the return notice as a status for ?notice=returned, with the heading and list unchanged', async () => {
    await renderList('returned');

    expect(screen.getByRole('status')).toHaveTextContent(RETURNED_NOTICE);
    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['<b>approved</b>', 'RETURNED', 'toString', ['returned', 'returned']])(
    'shows nothing for an unknown notice (%j) and does not echo it',
    async (value) => {
      const { container } = await renderList(value);

      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(container).not.toHaveTextContent('approved');
      expect(container).not.toHaveTextContent('toString');
      expect(container).not.toHaveTextContent(RETURNED_NOTICE);
    },
  );

  it('shows nothing without a notice', async () => {
    await renderList();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
