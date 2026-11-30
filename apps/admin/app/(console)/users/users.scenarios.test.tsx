import { type AdminUserView, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

// Scenarios of admin-read-only-views: the Users and roles page. Only the API client and the Next.js runtime are faked.
// "At 360 and 1280 px" is checked at class level: the table is `hidden lg:table` and the cards are `lg:hidden`, so
// the cards are what a phone shows and the table what a desktop shows, and both hold the same fields.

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
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  getUsers: vi.fn(),
}));

import { ApiProblem, getConsoleHome, getUsers } from '@/lib/api-client';
import { resolvePage } from '@/test-support/resolve-page';
import UsersPage from './page';

const HOME = {
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' as const },
  console: 'admin' as const,
  available: [],
  upcoming: [],
};

function user(over: Partial<AdminUserView> & Pick<AdminUserView, 'id' | 'displayName' | 'email' | 'role'>): AdminUserView {
  return { console: 'backoffice', isActive: true, authority: null, ...over };
}

const USERS: readonly AdminUserView[] = [
  user({ id: '1', displayName: 'Ben Castro', email: 'ben.castro@whitebank.test', role: 'approver', authority: { maxAmount: '250000.00', grades: ['A', 'B', 'C'] } }),
  user({ id: '2', displayName: 'Ella Reyes', email: 'ella.reyes@whitebank.test', role: 'loan_operations_supervisor' }),
  user({ id: '3', displayName: 'Leo Santiago', email: 'leo.santiago@whitebank.test', role: 'tenant_admin', console: 'admin' }),
  user({ id: '4', displayName: 'Marco Bautista', email: 'marco.bautista@whitebank.test', role: 'loan_operations' }),
  user({ id: '5', displayName: 'Paolo Tan', email: 'paolo.tan@whitebank.test', role: 'loan_officer' }),
  user({ id: '6', displayName: 'Rina Aquino', email: 'rina.aquino@whitebank.test', role: 'approver', authority: { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] } }),
];

beforeEach(() => {
  vi.mocked(getConsoleHome).mockReset().mockResolvedValue(HOME);
  vi.mocked(getUsers).mockReset().mockResolvedValue({ users: USERS });
  nav.redirect.mockClear();
});

function rowOf(rows: readonly HTMLElement[], name: string): HTMLElement {
  const found = rows.find((row) => within(row).queryByText(name) !== null);
  if (found === undefined) {
    throw new Error(`No row for ${name}`);
  }
  return found;
}

const TABLE = (console: 'Staff' | 'Admin') => screen.getByRole('table', { name: `${console} console users, by name`, hidden: true });
const CARDS = (console: 'Staff' | 'Admin') => screen.getByRole('list', { name: `${console} console users, by name`, hidden: true });
const ALL_ROWS = () => screen.getAllByRole('table', { hidden: true }).flatMap((table) => within(table).getAllByRole('row', { hidden: true }).slice(1));

function groupHeading(name: string): HTMLElement {
  return screen.getByRole('heading', { level: 2, name: new RegExp(`^${name}\\s*\\d+$`) });
}

describe('Scenario: Leo opens Users and roles', () => {
  it('groups the six users under Staff console (5) and Admin console (1), staff first', async () => {
    render(await resolvePage(UsersPage));

    const headings = screen.getAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(['Staff console5', 'Admin console1']);
    expect(within(groupHeading('Staff console')).getByText('5')).toBeInTheDocument();
    expect(within(groupHeading('Admin console')).getByText('1')).toBeInTheDocument();
    expect(within(TABLE('Staff')).getAllByRole('row', { hidden: true }).slice(1)).toHaveLength(5);
    expect(within(TABLE('Admin')).getAllByRole('row', { hidden: true }).slice(1)).toHaveLength(1);
  });

  it('lists each user once with email, role and status, in the API order within a group', async () => {
    render(await resolvePage(UsersPage));

    const rows = ALL_ROWS();
    expect(rows).toHaveLength(6);
    const paolo = rowOf(rows, 'Paolo Tan');
    for (const text of ['paolo.tan@whitebank.test', 'Loan officer', 'Active']) {
      expect(within(paolo).getByText(text)).toBeInTheDocument();
    }
    const leo = rowOf(rows, 'Leo Santiago');
    expect(within(leo).getByText('Tenant administrator')).toBeInTheDocument();
    expect(within(TABLE('Admin')).getByText('Leo Santiago')).toBeInTheDocument();
    expect(within(TABLE('Staff')).queryByText('Leo Santiago')).not.toBeInTheDocument();
    const staffNames = within(TABLE('Staff')).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.querySelector('.font-semibold')?.textContent);
    expect(staffNames).toEqual(['Ben Castro', 'Ella Reyes', 'Marco Bautista', 'Paolo Tan', 'Rina Aquino']);
  });

  it('has no Console column, and no Email column of its own', async () => {
    render(await resolvePage(UsersPage));

    const headers = within(TABLE('Staff')).getAllByRole('columnheader', { hidden: true }).map((header) => header.textContent);
    expect(headers).toEqual(['Name', 'Role', 'Status', 'Authority']);
  });

  it('never shows an empty group', async () => {
    vi.mocked(getUsers).mockResolvedValue({ users: [USERS[2] as AdminUserView] });

    render(await resolvePage(UsersPage));

    expect(screen.queryByRole('heading', { level: 2, name: /Staff console/ })).not.toBeInTheDocument();
    expect(groupHeading('Admin console')).toBeInTheDocument();
  });
});

describe('Scenario: Approvers show their authority', () => {
  it('shows the limit and grades for approvers and none for the others', async () => {
    render(await resolvePage(UsersPage));

    const rows = ALL_ROWS();
    const rina = rowOf(rows, 'Rina Aquino');
    const ben = rowOf(rows, 'Ben Castro');
    expect(rina.textContent).toContain('Up to ₱1,000,000.00');
    expect(rina.textContent).toContain('grades A, B, C');
    expect(ben.textContent).toContain('Up to ₱250,000.00');
    expect(ben.textContent).toContain('grades A, B, C');
    expect(within(TABLE('Staff')).getAllByText('Not an approver', { exact: false })).toHaveLength(3);
    expect(within(TABLE('Admin')).getAllByText('Not an approver', { exact: false })).toHaveLength(1);
  });
});

describe('Scenario: An inactive user reads as inactive', () => {
  it('says Inactive in words', async () => {
    vi.mocked(getUsers).mockResolvedValue({ users: [user({ id: '9', displayName: 'Dana Off', email: 'dana.off@whitebank.test', role: 'loan_officer', isActive: false })] });

    render(await resolvePage(UsersPage));

    const row = rowOf(ALL_ROWS(), 'Dana Off');
    expect(within(row).getByText('Inactive')).toBeInTheDocument();
    expect(within(row).queryByText('Active')).not.toBeInTheDocument();
  });
});

describe('Scenario: No secrets on the page / Header and label / Nothing to edit', () => {
  it('shows no secret words and says Read only', async () => {
    render(await resolvePage(UsersPage));

    expect(screen.getByText('Read only')).toBeVisible();
    expect(document.body.textContent).not.toMatch(/password|hash|session|token|tenant id|\$2[aby]\$/i);
  });

  it('opens with the context line and the heading, with the label beside it', async () => {
    render(await resolvePage(UsersPage));

    const main = screen.getByRole('main');
    expect(main.firstElementChild?.tagName).toBe('HEADER');
    expect(within(main).getByText('Tenant administrator · Leo Santiago')).toBeVisible();
    const heading = within(main).getByRole('heading', { level: 1, name: 'Users and roles' });
    expect(heading.closest('header')).toContainElement(screen.getByText('Read only'));
  });

  it('has no form, input or button', async () => {
    render(await resolvePage(UsersPage));

    expect(document.querySelector('form, input, select, textarea, button')).toBeNull();
    expect(screen.queryByText(/Editing users/)).not.toBeInTheDocument();
  });
});

describe('Scenario: Users and roles at phone width', () => {
  it('shows each user as a card under the same group headings, and the tables only from 1024 px', async () => {
    render(await resolvePage(UsersPage));

    for (const group of ['Staff', 'Admin'] as const) {
      expect(TABLE(group).className).toMatch(/\bhidden\b/);
      expect(TABLE(group).className).toContain('lg:table');
      expect(CARDS(group).className).toContain('lg:hidden');
    }
    expect(within(CARDS('Staff')).getAllByRole('listitem', { hidden: true })).toHaveLength(5);
    const leoCards = within(CARDS('Admin')).getAllByRole('listitem', { hidden: true });
    expect(leoCards).toHaveLength(1);
    const rina = rowOf(within(CARDS('Staff')).getAllByRole('listitem', { hidden: true }), 'Rina Aquino');
    for (const text of ['rina.aquino@whitebank.test', 'Approver', 'Active', 'Authority']) {
      expect(within(rina).getByText(text)).toBeInTheDocument();
    }
    expect(rina.textContent).toContain('Up to ₱1,000,000.00 · grades A, B, C');
    expect(within(leoCards[0] as HTMLElement).getByText('Not an approver')).toBeInTheDocument();
  });
});

describe('Loading, empty and failure states', () => {
  it('says so when there are no users', async () => {
    vi.mocked(getUsers).mockResolvedValue({ users: [] });

    render(await resolvePage(UsersPage));

    expect(screen.getByRole('status')).toHaveTextContent('There are no staff users in this tenant.');
  });

  it('shows the API message and no users when the list fails', async () => {
    vi.mocked(getUsers).mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', { requestId: 'req-9' }));

    render(await resolvePage(UsersPage));

    expect(screen.getByText('The service is not reachable. Try again shortly.')).toBeVisible();
    expect(screen.queryByText('Paolo Tan')).not.toBeInTheDocument();
  });

  it('shows the not-allowed view for a 403', async () => {
    vi.mocked(getUsers).mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role (Loan officer) cannot use this.'));

    render(await resolvePage(UsersPage));

    expect(screen.getByText('You are not allowed to open this page')).toBeVisible();
  });

  it('sends a 401 to sign in again', async () => {
    vi.mocked(getUsers).mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session has ended.'));

    await expect(resolvePage(UsersPage)).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });
});
