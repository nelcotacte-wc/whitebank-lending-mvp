import type { ReactNode } from 'react';
import { Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseListView } from './cases/case-list-view';
import { CASE_LIST_LINK, homeFor, JOEL_SUMMARY, NEW_APPLICATION_LINK } from '@/test-support/application-fixtures';
import type * as ApiClient from '@/lib/api-client';

// role-access "Each role lands on the first page of its console, inside the shell" and loan-applications "Landing
// page leads to the cases". The shell is not mounted by a page, so each scenario is checked in two halves: the root
// address redirects to the case list, and the frame draws the identity and links the user then sees beside it.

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
vi.mock('next/navigation', () => ({ redirect: nav.redirect, usePathname: () => '/cases' }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('./actions', () => ({ signOutAction: vi.fn() }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>();
  return { ...actual, getConsoleHome: vi.fn() };
});

import { ConsoleFrame } from '../console-frame';
import { getConsoleHome } from '@/lib/api-client';
import ConsoleRootPage from './page';

const homeMock = vi.mocked(getConsoleHome);

function rootTarget(): string {
  try {
    ConsoleRootPage();
  } catch (error) {
    if (error instanceof nav.RedirectSignal) {
      return error.url;
    }
    throw error;
  }
  throw new Error('the root page did not redirect');
}

async function renderFrame(child: ReactNode = <p>Page content</p>) {
  render(await ConsoleFrame({ children: child }));
  return screen.getByRole('navigation', { name: 'Main' });
}

beforeEach(() => {
  nav.redirect.mockClear();
  homeMock.mockReset();
});
afterEach(cleanup);

describe('Landing page leads to the cases (loan-applications)', () => {
  it('opens the case list from the root address for a signed-in staff user', () => {
    expect(rootTarget()).toBe('/cases');
  });

  it('shows "Case list" as a working link to /cases for a signed-in staff user', async () => {
    homeMock.mockResolvedValue(homeFor('approver', [CASE_LIST_LINK]));
    const navigation = await renderFrame();

    expect(within(navigation).getByRole('link', { name: 'Case list' })).toHaveAttribute('href', '/cases');
  });

  it('shows "New application" as a working link to /applications/new for the loan officer', async () => {
    homeMock.mockResolvedValue(homeFor('loan_officer', [CASE_LIST_LINK, NEW_APPLICATION_LINK]));
    const navigation = await renderFrame();

    expect(within(navigation).getByRole('link', { name: 'Case list' })).toHaveAttribute('href', '/cases');
    expect(within(navigation).getByRole('link', { name: 'New application' })).toHaveAttribute('href', '/applications/new');
  });

  it('also offers the loan officer "New application" on the case list itself', () => {
    render(<CaseListView cases={[JOEL_SUMMARY]} role={Role.LoanOfficer} />);

    expect(screen.getByRole('link', { name: 'New application' })).toHaveAttribute('href', '/applications/new');
  });

  it('shows no "New application" link to the approver, whose home does not list it', async () => {
    homeMock.mockResolvedValue(homeFor('approver', [CASE_LIST_LINK]));
    const navigation = await renderFrame();

    expect(within(navigation).queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
  });

  it('drops a link that leaves the console, so a bad API answer cannot send a user to another site', async () => {
    homeMock.mockResolvedValue(
      homeFor('loan_officer', [CASE_LIST_LINK, { key: 'x', label: 'Elsewhere', href: 'https://example.invalid/cases' }, { key: 'y', label: 'Protocol relative', href: '//example.invalid' }]),
    );
    const navigation = await renderFrame();

    expect(within(navigation).queryByRole('link', { name: 'Elsewhere' })).not.toBeInTheDocument();
    expect(within(navigation).queryByRole('link', { name: 'Protocol relative' })).not.toBeInTheDocument();
    expect(within(navigation).getByRole('link', { name: 'Case list' })).toBeVisible();
  });
});

describe('Each role lands on the first page of its console, inside the shell (role-access)', () => {
  it('Loan officer lands on the case list: "Paolo Tan", "Loan officer" and "Sign out" sit in the shell', async () => {
    homeMock.mockResolvedValue(homeFor('loan_officer', [CASE_LIST_LINK, NEW_APPLICATION_LINK]));

    expect(rootTarget()).toBe('/cases');
    await renderFrame();

    expect(screen.getAllByText('Paolo Tan').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Loan officer').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Sign out' }).length).toBeGreaterThan(0);
  });

  it.each([
    ['approver', 'Rina Aquino', 'Approver'],
    ['approver', 'Ben Castro', 'Approver'],
    ['loan_operations', 'Marco Bautista', 'Loan operations'],
    ['loan_operations_supervisor', 'Ella Reyes', 'Loan operations supervisor'],
  ] as const)('Other staff roles land on the case list: %s %s shows their own name, role and "Sign out"', async (role, name, label) => {
    homeMock.mockResolvedValue({ ...homeFor('approver', [CASE_LIST_LINK]), user: { id: 'u-2', displayName: name, role } });

    expect(rootTarget()).toBe('/cases');
    await renderFrame();

    expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Sign out' }).length).toBeGreaterThan(0);
  });

  it('shows no ticket key such as "AIM-9" in the shell, whatever upcoming items the API sends', async () => {
    homeMock.mockResolvedValue({ ...homeFor('loan_officer', [CASE_LIST_LINK]), upcoming: [{ key: 'approvals', label: 'Approvals', item: 'AIM-3' }] });
    await renderFrame();

    expect(document.body.innerHTML).not.toMatch(/aim-\d/i);
  });
});
