import { ProblemCode, type ApplicationSummary, type Role } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const { withListPage } = await import('../../../test-support/list-page-double');
  return withListPage({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  listApplications: vi.fn(),
  });
});

import { ApiProblem, getConsoleHome, listApplications } from '@/lib/api-client';
import CasesPage from './page';

const getHome = vi.mocked(getConsoleHome);
const list = vi.mocked(listApplications);

function homeFor(role: Role) {
  return {
    user: { id: 'u-1', displayName: 'Test User', role },
    console: 'backoffice' as const,
    available: [],
    upcoming: [],
  };
}

const MARIA: ApplicationSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  reference: 'APP-1001',
  applicantName: 'Maria Santos',
  customerReference: 'SYN-0001',
  amount: '150000.00',
  tenorMonths: 24,
  status: 'AUTO_APPROVED',
  grade: 'A',
  firstReason: null,
  createdAt: '2026-11-28T01:00:00+00:00',
};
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
const RAMON: ApplicationSummary = {
  id: '33333333-3333-4333-8333-333333333333',
  reference: 'APP-1003',
  applicantName: 'Ramon Cruz',
  customerReference: 'SYN-0003',
  amount: '80000.00',
  tenorMonths: 12,
  status: 'AUTO_DECLINED',
  grade: null,
  firstReason: 'Possible match on the simulated sanctions list.',
  createdAt: '2026-11-28T03:00:00+00:00',
};

const FIXED_WIDTH = /[ "](w-\[|min-w-[1-9[])|\[\d+(px|rem)\]/;

async function redirectTargetOf(): Promise<string> {
  const error: unknown = await CasesPage().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(nav.RedirectSignal);
  return (error as InstanceType<typeof nav.RedirectSignal>).url;
}

beforeEach(() => {
  getHome.mockReset();
  list.mockReset();
  nav.redirect.mockClear();
});

describe('Case list for the loan officer (loan-applications: Loan officer\'s case list)', () => {
  beforeEach(() => {
    getHome.mockResolvedValue(homeFor('loan_officer'));
    list.mockResolvedValue([MARIA, RAMON, JOEL]);
  });

  it('lists every case newest first with reference, applicant, amount and tenor, status, grade and first reason', async () => {
    render(await CasesPage());

    const table = screen.getByRole('table', { name: 'Cases, newest first' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['APP-1003', 'APP-1002', 'APP-1001']);

    const joel = within(rows[1] as HTMLElement);
    expect(joel.getByRole('link', { name: 'APP-1002' })).toHaveAttribute('href', `/cases/${JOEL.id}`);
    expect(joel.getByText('Joel Reyes')).toBeVisible();
    expect(joel.getByText('₱200,000.00')).toBeVisible();
    expect(joel.getAllByRole('cell')[2]).toHaveTextContent('₱200,000.00 over 24 months');
    expect(joel.getByText('Referred for review')).toBeVisible();
    expect(joel.getAllByRole('cell')[4]).toHaveTextContent('C');
    expect(joel.getByText('Debt-to-income 43% is above 40%.')).toBeVisible();

    const ramon = within(rows[0] as HTMLElement);
    expect(ramon.getByText('Auto-declined')).toBeVisible();
    expect(ramon.getByText('Possible match on the simulated sanctions list.')).toBeVisible();
    expect(within(rows[2] as HTMLElement).getByText('Auto-approved')).toBeVisible();
  });

  it('also renders stacked cards, shown below 1024 px, with the same fields', async () => {
    render(await CasesPage());

    const cards = within(screen.getByRole('list', { name: 'Cases, newest first' })).getAllByRole('listitem');
    expect(cards).toHaveLength(3);
    expect(cards[1]).toHaveTextContent('APP-1002');
    expect(cards[1]).toHaveTextContent('Joel Reyes');
    expect(cards[1]).toHaveTextContent('₱200,000.00 over 24 months');
    expect(cards[1]).toHaveTextContent('Referred for review');
    expect(cards[1]).toHaveTextContent('Grade C');
    expect(cards[1]).toHaveTextContent('Debt-to-income 43% is above 40%.');
    expect(within(cards[1] as HTMLElement).getByRole('link', { name: 'APP-1002' })).toHaveAttribute('href', `/cases/${JOEL.id}`);
  });

  it('leaves the prototype label to the shell: it is not in the page and the page has exactly one main', async () => {
    const { container } = render(await CasesPage());

    expect(screen.queryByText('Prototype: services are simulated')).not.toBeInTheDocument();
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  });

  it('switches between table and cards with CSS at 1024 px and uses no fixed width', async () => {
    const { container } = render(await CasesPage());

    expect(screen.getByRole('table', { hidden: true })).toHaveClass('hidden', 'lg:table');
    expect(screen.getByRole('list', { name: 'Cases, newest first', hidden: true })).toHaveClass('lg:hidden');
    // jsdom does no layout, so phone width is checked as the code can break it: no pixel or rem width anywhere.
    expect(container.innerHTML).not.toMatch(FIXED_WIDTH);
  });

  it('offers "New application"', async () => {
    render(await CasesPage());

    expect(screen.getByRole('link', { name: 'New application' })).toHaveAttribute('href', '/applications/new');
  });

  it('explains an empty list and still offers "New application"', async () => {
    list.mockResolvedValue([]);

    render(await CasesPage());

    expect(screen.getByRole('status')).toHaveTextContent('No applications yet');
    expect(screen.getByRole('link', { name: 'New application' })).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('Case list empty state by role (loan-applications: Approver\'s case list has nothing to act on yet)', () => {
  it('tells an approver that cases reach approvers once a loan officer recommends them, with no "New application"', async () => {
    getHome.mockResolvedValue(homeFor('approver'));
    list.mockResolvedValue([]);

    render(await CasesPage());

    expect(screen.getByRole('status')).toHaveTextContent('Cases reach approvers once a loan officer recommends them.');
    expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
  });

  it.each<Role>(['loan_operations', 'loan_operations_supervisor'])('tells %s that cases arrive from offer acceptance', async (role) => {
    getHome.mockResolvedValue(homeFor(role));
    list.mockResolvedValue([]);

    render(await CasesPage());

    expect(screen.getByRole('status')).toHaveTextContent('Cases reach loan operations from offer acceptance.');
    expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
  });
});

describe('Case list when the API refuses or cannot answer', () => {
  it('sends a 401 to /session/end', async () => {
    getHome.mockResolvedValue(homeFor('loan_officer'));
    list.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session has expired.'));

    expect(await redirectTargetOf()).toBe('/session/end?reason=expired');
  });

  it('shows the not-allowed view for a 403 (tenant administrator) and no list', async () => {
    const detail = 'Your role (Tenant administrator) cannot use this. Sign in with an account that has access.';
    getHome.mockResolvedValue(homeFor('tenant_admin'));
    list.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, detail));

    render(await CasesPage());

    expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Tenant administrator');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the API text in the error view for any other failure', async () => {
    getHome.mockResolvedValue(homeFor('loan_officer'));
    list.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

    render(await CasesPage());

    expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/cases');
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('lets an unexpected, non-API error reach the error boundary', async () => {
    getHome.mockResolvedValue(homeFor('loan_officer'));
    list.mockRejectedValue(new TypeError('boom'));

    await expect(CasesPage()).rejects.toThrow('boom');
  });
});
