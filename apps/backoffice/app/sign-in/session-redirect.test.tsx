import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
const cookieStore = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: nav.redirect, RedirectType: { push: 'push', replace: 'replace' } }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(cookieStore) }));
vi.mock('./actions', () => ({ signInAction: vi.fn() }));
vi.mock('@/lib/console-home', () => ({ loadConsoleHome: vi.fn() }));

import { ApiProblem } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';
import SignInPage from './page';

const homeMock = vi.mocked(loadConsoleHome);
const HOME = { user: { name: 'Someone' } } as unknown as Awaited<ReturnType<typeof loadConsoleHome>>;

async function openSignIn(reason?: string) {
  const searchParams = Promise.resolve(reason === undefined ? {} : { reason });
  render(await SignInPage({ searchParams }));
}

function withSession(): void {
  cookieStore.get.mockImplementation((name: string) => (name === 'wb_backoffice_session' ? { value: 'token' } : undefined));
}

beforeEach(() => {
  cookieStore.get.mockReset();
  homeMock.mockReset();
  nav.redirect.mockClear();
});

describe('Staff console sign-in page with a session (staff-sign-in: A signed-in user is sent away from the sign-in page)', () => {
  it('sends a signed-in user to the console\'s first page, with no form', async () => {
    withSession();
    homeMock.mockResolvedValue(HOME);

    await expect(openSignIn()).rejects.toMatchObject({ url: '/' });

    expect(nav.redirect).toHaveBeenCalledWith('/');
  });

  it('shows the form, with no redirect, when the session has expired or is invalid', async () => {
    withSession();
    homeMock.mockResolvedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session expired.'));

    await openSignIn('expired');

    expect(nav.redirect).not.toHaveBeenCalled();
    expect(screen.getByRole('form', { name: 'Staff console sign-in' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Your session expired. Sign in again.');
  });

  it.each([
    ['401 for the other console\'s session', 401, ProblemCode.AuthenticationRequired],
    ['403 for the other console\'s session', 403, ProblemCode.ConsoleNotAllowed],
    ['429', 429, ProblemCode.TooManySignInAttempts],
    ['a server error', 500, ProblemCode.InternalError],
    ['an unreachable API (An unreachable API shows the form)', 503, ProblemCode.DependencyUnavailable],
  ])('shows the form, with no redirect, on %s', async (_name, status, code) => {
    withSession();
    homeMock.mockResolvedValue(new ApiProblem(status, code, 'Refused.'));

    await openSignIn();

    expect(nav.redirect).not.toHaveBeenCalled();
    expect(screen.getByRole('form', { name: 'Staff console sign-in' })).toBeVisible();
  });

  it('No cookie, no check: makes no API call and shows the form when there is no session cookie', async () => {
    cookieStore.get.mockReturnValue(undefined);

    await openSignIn();

    expect(homeMock).not.toHaveBeenCalled();
    expect(nav.redirect).not.toHaveBeenCalled();
    expect(screen.getByRole('form', { name: 'Staff console sign-in' })).toBeVisible();
  });
});
