import { ProblemCode } from '@whitebank-lending-mvp/core/api';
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
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  getSimulatedServices: vi.fn(),
  getSimulatedServiceModeChanges: vi.fn(),
}));

import { ApiProblem, getConsoleHome, getSimulatedServiceModeChanges, getSimulatedServices } from '@/lib/api-client';
import LandingPage from './page';

const getHome = vi.mocked(getConsoleHome);

const HOME = {
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' as const },
  console: 'admin' as const,
  available: [],
  upcoming: [
    { key: 'case-list', label: 'Case list', item: 'AIM-2' },
    { key: 'approvals', label: 'Approvals', item: 'AIM-3' },
  ],
};

async function redirectTargetOf(): Promise<string> {
  const error: unknown = await LandingPage().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(nav.RedirectSignal);
  return (error as InstanceType<typeof nav.RedirectSignal>).url;
}

function expectNoLandingData(): void {
  expect(screen.queryByText('Leo Santiago')).not.toBeInTheDocument();
  expect(screen.queryByText('Case list')).not.toBeInTheDocument();
  expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
}

beforeEach(() => {
  getHome.mockReset();
  // These tests are about the landing view; the simulated services section has its own scenario tests.
  vi.mocked(getSimulatedServices).mockReset().mockResolvedValue({ services: [] });
  vi.mocked(getSimulatedServiceModeChanges).mockReset().mockResolvedValue([]);
  nav.redirect.mockClear();
});

describe('Tenant administrator lands on Simulated services (role-access) and the page opens with the shared header (console-shell)', () => {
  it('opens with the context line "Tenant administrator · Leo Santiago" and the heading "Simulated services"', async () => {
    getHome.mockResolvedValue(HOME);

    render(await LandingPage());

    const main = screen.getByRole('main');
    expect(within(main).getByText('Tenant administrator · Leo Santiago')).toBeVisible();
    expect(within(main).getByRole('heading', { level: 1, name: 'Simulated services' })).toBeVisible();
    expect(main.firstElementChild?.tagName).toBe('HEADER');
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('shows at most one primary action on the header row: none here', async () => {
    getHome.mockResolvedValue(HOME);

    render(await LandingPage());

    const header = screen.getByRole('main').querySelector('header');
    expect(header?.querySelectorAll('a, button')).toHaveLength(0);
  });

  it('leaves identity and "Sign out" to the shell and shows no landing cards', async () => {
    getHome.mockResolvedValue(HOME);

    render(await LandingPage());

    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument();
    expect(screen.queryByText('Planned features')).not.toBeInTheDocument();
    expect(screen.queryByText('Not in this release')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Admin console' })).not.toBeInTheDocument();
  });

  it('puts the Simulated services section under the header, in the page\'s single main landmark', async () => {
    getHome.mockResolvedValue(HOME);

    render(await LandingPage());

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(within(screen.getByRole('main')).getByRole('region', { name: 'Simulated services' })).toBeVisible();
  });
});

describe('Admin console landing page when the session is over (staff-sign-in: Console asks the user to sign in again)', () => {
  it('sends a 401 SESSION_EXPIRED to /session/end?reason=expired', async () => {
    getHome.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session has expired.'));

    expect(await redirectTargetOf()).toBe('/session/end?reason=expired');
  });

  it('sends a 401 SESSION_INVALID to /session/end?reason=ended (role-access: Console says the session ended)', async () => {
    getHome.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionInvalid, 'Your session is no longer valid.'));

    expect(await redirectTargetOf()).toBe('/session/end?reason=ended');
  });

  it.each([ProblemCode.AuthenticationRequired, ProblemCode.InvalidCredentials])(
    'sends any other 401 (%s) to /session/end?reason=ended',
    async (code) => {
      getHome.mockRejectedValue(new ApiProblem(401, code, 'Sign in to continue.'));

      expect(await redirectTargetOf()).toBe('/session/end?reason=ended');
    },
  );

  it('puts only the fixed reason in the redirect, never the API text', async () => {
    getHome.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, '<script>alert(1)</script>&reason=x'));

    const target = await redirectTargetOf();

    expect(target).not.toContain('script');
    expect(target).not.toContain('alert');
    expect(target).toBe('/session/end?reason=expired');
  });
});

describe('Admin console landing page when the API refuses the role (role-access: Page whose data the API refuses)', () => {
  const DETAIL = 'Your role (Loan officer) cannot use this. Sign in with an account that has access.';

  it.each([ProblemCode.RoleNotAllowed, ProblemCode.ConsoleNotAllowed])(
    'shows the "not allowed" view naming the role for a 403 %s',
    async (code) => {
      getHome.mockRejectedValue(new ApiProblem(403, code, DETAIL));

      render(await LandingPage());

      expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent('Loan officer');
      expect(screen.getByRole('link', { name: 'Back to sign-in' })).toHaveAttribute('href', '/sign-in');
    },
  );

  it('shows none of the landing data and does not redirect', async () => {
    getHome.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, DETAIL));

    render(await LandingPage());

    expectNoLandingData();
    expect(nav.redirect).not.toHaveBeenCalled();
  });
});

describe('Admin console landing page when the API cannot answer', () => {
  it.each([
    [503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'],
    [500, ProblemCode.InternalError, 'Something went wrong. Try again shortly.'],
    [404, ProblemCode.NotFound, 'Not found.'],
    [422, ProblemCode.ValidationFailed, 'The request has invalid input.'],
  ])('shows the error text for a %i %s, keeps the user on the page and shows no landing data', async (status, code, detail) => {
    getHome.mockRejectedValue(new ApiProblem(status, code, detail));

    render(await LandingPage());

    expect(screen.getByRole('alert')).toHaveTextContent(detail);
    expectNoLandingData();
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('lets an unexpected, non-API error reach the error boundary instead of hiding it', async () => {
    getHome.mockRejectedValue(new TypeError('boom'));

    await expect(LandingPage()).rejects.toThrow('boom');
    expect(nav.redirect).not.toHaveBeenCalled();
  });
});
