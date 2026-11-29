import type * as ApiClient from '@/lib/api-client';
import { HTTP_STATUS, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CASE_LIST_LINK, homeFor, NEW_APPLICATION_LINK } from '@/test-support/application-fixtures';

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
vi.mock('./actions', () => ({ signOutAction: vi.fn() }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>();
  return { ...actual, getConsoleHome: vi.fn() };
});

import { ApiProblem, getConsoleHome } from '@/lib/api-client';
import LandingPage from './page';

const homeMock = vi.mocked(getConsoleHome);

beforeEach(() => {
  nav.redirect.mockClear();
  homeMock.mockReset();
});
afterEach(cleanup);

describe('Landing page leads to the cases (loan-applications)', () => {
  it('shows "Case list" as a working link to /cases for a signed-in staff user', async () => {
    homeMock.mockResolvedValue(homeFor('approver', [CASE_LIST_LINK]));
    render(await LandingPage());

    expect(screen.getByRole('link', { name: 'Case list' })).toHaveAttribute('href', '/cases');
  });

  it('shows "New application" as a working link to /applications/new for the loan officer', async () => {
    homeMock.mockResolvedValue(homeFor('loan_officer', [CASE_LIST_LINK, NEW_APPLICATION_LINK]));
    render(await LandingPage());

    expect(screen.getByRole('link', { name: 'Case list' })).toHaveAttribute('href', '/cases');
    expect(screen.getByRole('link', { name: 'New application' })).toHaveAttribute('href', '/applications/new');
  });

  it('shows no "New application" link to the approver, whose home does not list it', async () => {
    homeMock.mockResolvedValue(homeFor('approver', [CASE_LIST_LINK]));
    render(await LandingPage());

    expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
  });

  it('lists the links under "Available now"', async () => {
    homeMock.mockResolvedValue(homeFor('loan_officer', [CASE_LIST_LINK, NEW_APPLICATION_LINK]));
    render(await LandingPage());

    const available = screen.getByRole('list', { name: 'Available now' });
    expect(within(available).getAllByRole('link').map((link) => link.textContent)).toEqual(['Case list', 'New application']);
  });

  it('does not show "Case list" as "Not in this release" once the API lists it as available', async () => {
    homeMock.mockResolvedValue(homeFor('loan_officer', [CASE_LIST_LINK]));
    render(await LandingPage());

    expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
  });

  it('drops a link that leaves the console, so a bad API answer cannot send a user to another site', async () => {
    homeMock.mockResolvedValue(
      homeFor('loan_officer', [CASE_LIST_LINK, { key: 'x', label: 'Elsewhere', href: 'https://example.invalid/cases' }, { key: 'y', label: 'Protocol relative', href: '//example.invalid' }]),
    );
    render(await LandingPage());

    expect(screen.queryByRole('link', { name: 'Elsewhere' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Protocol relative' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Case list' })).toBeVisible();
  });

  it('shows no "Available now" list when the API lists nothing', async () => {
    homeMock.mockResolvedValue(homeFor('approver', []));
    render(await LandingPage());

    expect(screen.queryByRole('heading', { name: 'Available now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Case list' })).not.toBeInTheDocument();
  });

  it('shows who is signed in and the role', async () => {
    homeMock.mockResolvedValue(homeFor('loan_officer', [CASE_LIST_LINK]));
    render(await LandingPage());

    expect(screen.getByText('Paolo Tan')).toBeVisible();
    expect(screen.getByText('Loan officer')).toBeVisible();
  });

  it('ends the session when the API answers 401', async () => {
    homeMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.SessionExpired, 'Your session expired.'));

    await expect(LandingPage()).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });
});
