import type * as ApiClient from '@/lib/api-client';
import { HTTP_STATUS, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  homeFor,
  JOEL_SUMMARY,
  MARIA_SUMMARY,
  RAMON_SUMMARY,
} from '@/test-support/application-fixtures';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return {
    RedirectSignal,
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url);
    }),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const { withListPage } = await import('../../../test-support/list-page-double');
  const actual = await importOriginal<typeof ApiClient>();
  return withListPage({ ...actual, listApplications: vi.fn(), getConsoleHome: vi.fn() });
});

import { ApiProblem, getConsoleHome, listApplications } from '@/lib/api-client';
import CasesPage from './page';

const listMock = vi.mocked(listApplications);
const homeMock = vi.mocked(getConsoleHome);

async function renderCases() {
  render(await CasesPage());
}

beforeEach(() => {
  nav.redirect.mockClear();
  listMock.mockReset();
  homeMock.mockReset();
});
afterEach(cleanup);

describe('the staff case list (loan-applications: Each role sees only the cases its role may see)', () => {
  describe('Loan officer\'s case list', () => {
    beforeEach(() => {
      // The API sends them in an arbitrary order; the page shows newest first.
      listMock.mockResolvedValue([MARIA_SUMMARY, RAMON_SUMMARY, JOEL_SUMMARY]);
      homeMock.mockResolvedValue(homeFor('loan_officer', []));
    });

    it('lists all three cases newest first', async () => {
      await renderCases();

      const table = screen.getByRole('table', { name: 'Cases, newest first' });
      const rows = within(table).getAllByRole('row').slice(1);
      expect(rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['APP-1003', 'APP-1002', 'APP-1001']);
    });

    it('shows reference, applicant, amount and tenor, status label, grade and first reason on each row', async () => {
      await renderCases();

      const table = screen.getByRole('table');
      const joel = within(table).getByRole('row', { name: /APP-1002/ });
      const cells = within(joel).getAllByRole('cell').map((cell) => cell.textContent);
      expect(cells).toEqual([
        'APP-1002',
        'Joel Reyes',
        '₱200,000.00 over 24 months',
        'Referred for review',
        'C',
        'Thin credit bureau file: 1 trade line.',
      ]);

      const ramon = within(table).getByRole('row', { name: /APP-1003/ });
      const ramonCells = within(ramon).getAllByRole('cell').map((cell) => cell.textContent);
      expect(ramonCells).toEqual([
        'APP-1003',
        'Ramon Cruz',
        '₱100,000.00 over 12 months',
        'Auto-declined',
        '—',
        'Possible match on the simulated sanctions list.',
      ]);

      const maria = within(table).getByRole('row', { name: /APP-1001/ });
      const mariaCells = within(maria).getAllByRole('cell').map((cell) => cell.textContent);
      expect(mariaCells.slice(3)).toEqual(['Auto-approved', 'A', '—']);
    });

    it('links each reference to its case page', async () => {
      await renderCases();

      const link = within(screen.getByRole('table')).getByRole('link', { name: 'APP-1002' });
      expect(link).toHaveAttribute('href', `/cases/${JOEL_SUMMARY.id}`);
    });

    it('offers "New application" to the loan officer', async () => {
      await renderCases();

      expect(screen.getByRole('link', { name: 'New application' })).toHaveAttribute('href', '/applications/new');
    });

    it('shows the same cases as stacked cards for phone width, in the same order', async () => {
      await renderCases();

      const cards = screen.getByRole('list', { name: 'Cases, newest first' });
      const items = within(cards).getAllByRole('listitem');
      expect(items).toHaveLength(3);
      expect(items[0]).toHaveTextContent('APP-1003');
      expect(items[0]).toHaveTextContent('Ramon Cruz');
      expect(items[0]).toHaveTextContent('₱100,000.00 over 12 months');
      expect(items[0]).toHaveTextContent('Auto-declined');
      expect(items[1]).toHaveTextContent('APP-1002');
      expect(items[1]).toHaveTextContent('Grade C');
      expect(items[1]).toHaveTextContent('Thin credit bureau file: 1 trade line.');
      expect(items[2]).toHaveTextContent('APP-1001');
    });

    it('switches between table and cards with the 1024 px breakpoint, never showing both layouts', async () => {
      await renderCases();

      expect(screen.getByRole('table', { hidden: true })).toHaveClass('hidden', 'lg:table');
      expect(screen.getByRole('list', { name: 'Cases, newest first', hidden: true })).toHaveClass('lg:hidden');
    });

    it('says there are no applications yet, and how to start one, when the list is empty', async () => {
      listMock.mockResolvedValue([]);
      await renderCases();

      expect(screen.getByRole('status')).toHaveTextContent('No applications yet. Start one with "New application".');
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });
  });

  describe('Approver\'s case list has nothing to act on yet', () => {
    beforeEach(() => {
      // The API shows the approver only RECOMMENDED, APPROVED and DECLINED cases; none exist yet.
      listMock.mockResolvedValue([]);
      homeMock.mockResolvedValue(homeFor('approver', []));
    });

    it('shows an empty list and explains that cases reach approvers once a loan officer recommends them', async () => {
      await renderCases();

      expect(screen.getByRole('status')).toHaveTextContent(
        'There are no cases to show. Cases reach approvers once a loan officer recommends them.',
      );
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /APP-/ })).not.toBeInTheDocument();
    });

    it('does not offer "New application" to the approver', async () => {
      await renderCases();

      expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
    });

    it('draws no link back to a console home for the approver, who lands on the case list', async () => {
      await renderCases();

      expect(screen.queryByRole('link', { name: /^Back to/ })).not.toBeInTheDocument();
    });

    it('lists only what the API sent and never adds cases the role was not sent', async () => {
      listMock.mockResolvedValue([]);
      await renderCases();

      expect(screen.queryByText('Joel Reyes')).not.toBeInTheDocument();
      expect(screen.queryByText('Maria Santos')).not.toBeInTheDocument();
      expect(screen.queryByText('Ramon Cruz')).not.toBeInTheDocument();
    });
  });

  describe('when the API refuses or fails', () => {
    it('shows the not-allowed view naming the role and no cases on 403', async () => {
      const detail = 'Your role (Tenant administrator) cannot use this page.';
      listMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, detail));
      homeMock.mockResolvedValue(homeFor('approver', []));
      await renderCases();

      expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent(detail);
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });

    it('ends the session when the API answers 401', async () => {
      listMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.AuthenticationRequired, 'Sign in to continue.'));
      homeMock.mockResolvedValue(homeFor('loan_officer', []));

      await expect(CasesPage()).rejects.toMatchObject({ url: expect.stringContaining('/session/end?reason=') });
      expect(nav.redirect).toHaveBeenCalledTimes(1);
    });

    it('shows what happened, the request id and a way to retry when the service is unreachable', async () => {
      listMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', {
          requestId: 'req-8421',
        }),
      );
      homeMock.mockResolvedValue(homeFor('loan_officer', []));
      await renderCases();

      expect(screen.getByText(/The service is not reachable\. Try again shortly\./)).toBeVisible();
      expect(screen.getByText(/req-8421/)).toBeVisible();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });

    it('does not swallow an unexpected failure as an empty list', async () => {
      listMock.mockRejectedValue(new TypeError('boom'));
      homeMock.mockResolvedValue(homeFor('loan_officer', []));

      await expect(CasesPage()).rejects.toThrow('boom');
    });
  });
});
