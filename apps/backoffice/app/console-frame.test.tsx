import type { ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }), pathname: { value: '/cases' } };
});
const jar = vi.hoisted(() => ({
  broken: false,
  get: (name: string) => (name === 'wb_backoffice_session' ? { name, value: 'synthetic.jwt.token' } : undefined),
  set: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: nav.redirect, usePathname: () => nav.pathname.value }));
vi.mock('next/headers', () => ({ cookies: () => (jar.broken ? Promise.reject(new RangeError('bug')) : Promise.resolve(jar)) }));

import RootError from '@/app/error';
import { ConsoleFrame } from '@/app/console-frame';
import ConsoleLayout from '@/app/(console)/layout';

const fetchMock = vi.fn<typeof fetch>();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });
}
function problem(status: number, code: string, detail: string, requestId?: string): Response {
  return json(status, { type: '/p', title: 't', status, detail, instance: '/x', code, ...(requestId === undefined ? {} : { requestId }) });
}
function home(role: string, displayName: string, available: readonly { key: string; label: string; href: string }[]): Response {
  return json(200, { user: { id: 'u-1', displayName, role }, console: 'backoffice', available, upcoming: [] });
}
const CASE_LIST = { key: 'case-list', label: 'Case list', href: '/cases' };
const NEW_APPLICATION = { key: 'new-application', label: 'New application', href: '/applications/new' };

beforeEach(() => {
  jar.broken = false;
  nav.redirect.mockClear();
  nav.pathname.value = '/cases';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the staff console frame: the shell for a readable session', () => {
  it.each([
    ['loan_officer', 'Paolo Tan', 'Loan officer', [CASE_LIST, NEW_APPLICATION]],
    ['approver', 'Rina Aquino', 'Approver', [CASE_LIST]],
    ['loan_operations', 'Marco Bautista', 'Loan operations', [CASE_LIST]],
    ['loan_operations_supervisor', 'Ella Reyes', 'Loan operations supervisor', [CASE_LIST]],
  ])('the layout draws the shell with identity and role links for %s', async (role, name, label, available) => {
    fetchMock.mockResolvedValue(home(role, name, available));

    const layout = ConsoleLayout({ children: <p>Page content</p> });
    render(await ConsoleFrame(layout.props as { children: ReactNode }));

    expect(screen.getByText('Staff console')).toBeVisible();
    expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Sign out' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Page content')).toBeVisible();
    const nav_ = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav_).getAllByRole('link').map((link) => link.textContent)).toEqual(available.map((item) => item.label));
    expect(within(nav_).queryByRole('link', { name: 'New application' }) !== null).toBe(role === 'loan_officer');
  });

  it('still lists only the three shared items under "Not in this release"', async () => {
    fetchMock.mockResolvedValue(home('loan_officer', 'Paolo Tan', [CASE_LIST, NEW_APPLICATION]));

    render(await ConsoleFrame({ children: <p>Page content</p> }));

    const group = screen.getByText('Not in this release').closest('section') as HTMLElement;
    expect(within(group).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Customer site',
      'Real credit bureau and KYC/AML',
      'Real core banking and payouts',
    ]);
  });

  it('marks the link of the open page as current', async () => {
    nav.pathname.value = '/applications/new';
    fetchMock.mockResolvedValue(home('loan_officer', 'Paolo Tan', [CASE_LIST, NEW_APPLICATION]));

    render(await ConsoleFrame({ children: <p>Page content</p> }));

    const nav_ = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav_).getByRole('link', { name: 'New application' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav_).getByRole('link', { name: 'Case list' })).not.toHaveAttribute('aria-current');
  });

  it('reads the session once', async () => {
    fetchMock.mockResolvedValue(home('approver', 'Rina Aquino', [CASE_LIST]));

    render(await ConsoleFrame({ children: <p>Page content</p> }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('the staff console frame: a failed session read shows no shell', () => {
  function expectNoShell(): void {
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByText('Page content')).not.toBeInTheDocument();
    expect(screen.queryByText('Staff console')).not.toBeInTheDocument();
  }

  it('401 redirects to /session/end with the reason', async () => {
    fetchMock.mockResolvedValue(problem(401, 'SESSION_EXPIRED', 'x'));

    await expect(ConsoleFrame({ children: <p>Page content</p> })).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });

  it('403 shows the bare not-allowed view with "Back to sign-in" and no "Back to cases"', async () => {
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', 'Your role cannot open the staff console.'));

    render(await ConsoleFrame({ children: <p>Page content</p> }));

    expect(screen.getByRole('alert')).toHaveTextContent('Your role cannot open the staff console.');
    expect(screen.getByRole('link', { name: 'Back to sign-in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByRole('link', { name: 'Back to cases' })).not.toBeInTheDocument();
    expectNoShell();
  });

  it('unreachable shows the message, a reload "Try again", and "Back to cases"', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });

    render(await ConsoleFrame({ children: <p>Page content</p> }));

    expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(nav.redirect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expectNoShell();
  });

  it('5xx shows the API message, the request id, "Try again" and "Back to cases"', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', 'Something went wrong. Try again shortly.', 'req-9'));

    render(await ConsoleFrame({ children: <p>Page content</p> }));

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong. Try again shortly.');
    expect(screen.getByText('req-9')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expectNoShell();
  });

  it('rethrows an error that is not an API refusal, for the root error page', async () => {
    jar.broken = true;

    await expect(ConsoleFrame({ children: <p>Page content</p> })).rejects.toThrow('bug');
  });
});

describe('the root error backstop', () => {
  it('shows the safe message, retries, and offers "Back to cases"', () => {
    const retry = vi.fn();
    render(<RootError error={new Error('secret stack at x.js:1')} retry={retry} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong while loading this page. Try again.');
    expect(document.body.textContent).not.toContain('x.js');
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
