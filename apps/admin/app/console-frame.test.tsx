import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
const jar = vi.hoisted(() => ({
  broken: false,
  get(name: string) {
    if (this.broken) {
      throw new RangeError('a bug');
    }
    return { name, value: 'synthetic.jwt.token' };
  },
  set: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: nav.redirect, usePathname: () => '/' }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(jar) }));

import { ConsoleFrame } from '@/app/console-frame';

const fetchMock = vi.fn<typeof fetch>();

const HOME = {
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' },
  console: 'admin',
  available: [],
  upcoming: [],
};

function problem(status: number, code: string, detail: string, requestId = 'req-1'): Response {
  return new Response(JSON.stringify({ type: '/p', title: 't', status, detail, instance: '/x', code, requestId }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

async function renderFrame() {
  render(await ConsoleFrame({ children: <p>Page content</p> }));
}

function expectNoShell(): void {
  expect(screen.queryByText('Page content')).not.toBeInTheDocument();
  expect(screen.queryByText('Leo Santiago')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
}

beforeEach(() => {
  jar.broken = false;
  jar.delete.mockClear();
  nav.redirect.mockClear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('console-shell: the admin console frame', () => {
  it('draws the shell with the administrator navigation, identity and sign-out around the page', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(HOME), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    await renderFrame();

    expect(screen.getByText('Admin console')).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav.querySelectorAll('a')).toHaveLength(3);
    expect([...nav.querySelectorAll('a')].map((link) => link.textContent)).toEqual(['Simulated services', 'Users and roles', 'Credit policy']);
    expect(screen.getByRole('link', { name: 'Simulated services' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Leo Santiago')).toBeVisible();
    expect(screen.getByText('Tenant administrator')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(screen.getByText('Page content')).toBeVisible();
  });

  it('lists its own items too, as text and not as links (Scenario: The admin console lists its own items too)', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(HOME), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    await renderFrame();

    const group = screen.getByText('Not in this release').closest('section') as HTMLElement;
    expect(within(group).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Customer site',
      'Real credit bureau and KYC/AML',
      'Real core banking and payouts',
      'Editing users',
      'Editing credit policy',
    ]);
    expect(within(group).queryByRole('link')).not.toBeInTheDocument();
  });

  it('sends a 401 to /session/end with the reason and draws no shell', async () => {
    fetchMock.mockResolvedValue(problem(401, 'SESSION_EXPIRED', 'Your session has ended.'));

    await expect(ConsoleFrame({ children: <p>Page content</p> })).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });

  it('shows the bare not-allowed view with "Back to sign-in" for a 403', async () => {
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', 'Your role, Loan officer, cannot open this console.'));

    await renderFrame();

    expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
    expect(screen.getByText('Your role, Loan officer, cannot open this console.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to sign-in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByRole('link', { name: 'Back to cases' })).not.toBeInTheDocument();
    expectNoShell();
  });

  it('says the service is not reachable with a reload control, keeps the cookie and draws no shell', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });

    await renderFrame();

    expect(screen.getByRole('alert').textContent).toBe('The service is not reachable. Try again shortly.');
    expectNoShell();
    expect(nav.redirect).not.toHaveBeenCalled();
    expect(jar.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows the API message, the request id and "Try again" only for a 500', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', 'Something went wrong on our side.', 'req-500'));

    await renderFrame();

    expect(screen.getByText('Something went wrong on our side.')).toBeVisible();
    expect(screen.getByText('req-500')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Back to cases' })).not.toBeInTheDocument();
    expectNoShell();
  });

  it('rethrows an error that is not an API answer, for the root error page', async () => {
    jar.broken = true;

    await expect(ConsoleFrame({ children: <p>Page content</p> })).rejects.toThrow();
  });
});
