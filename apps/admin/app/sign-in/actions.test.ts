import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { INVALID_INPUT_MESSAGE } from '@whitebank-lending-mvp/ui';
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
const cookieStore = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: nav.redirect, RedirectType: { push: 'push', replace: 'replace' } }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(cookieStore) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  signIn: vi.fn(),
}));

import { ApiProblem, signIn } from '@/lib/api-client';
import { signInAction } from './actions';

const signInMock = vi.mocked(signIn);

const VALID = { email: 'leo.santiago@whitebank.test', password: 'synthetic-demo-password' };
const SESSION = {
  accessToken: 'synthetic.jwt.token',
  expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' as const },
};

beforeEach(() => {
  signInMock.mockReset();
  cookieStore.set.mockReset();
  cookieStore.delete.mockReset();
  nav.redirect.mockClear();
});

describe('signInAction on success', () => {
  it('sets the wb_admin_session cookie, httpOnly, with the token and redirects to /', async () => {
    signInMock.mockResolvedValue(SESSION);

    await expect(signInAction(VALID)).rejects.toMatchObject({ url: '/' });

    expect(cookieStore.set).toHaveBeenCalledTimes(1);
    const [name, value, options] = cookieStore.set.mock.calls[0] as [string, string, Record<string, unknown>];
    expect(name).toBe('wb_admin_session');
    expect(value).toBe('synthetic.jwt.token');
    expect(options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });

  it('sets a cookie that lives no longer than the session', async () => {
    signInMock.mockResolvedValue(SESSION);

    await signInAction(VALID).catch(() => undefined);

    const options = cookieStore.set.mock.calls[0]?.[2] as { maxAge: number };
    expect(options.maxAge).toBeGreaterThan(0);
    expect(options.maxAge).toBeLessThanOrEqual(30 * 60);
  });

  it('never sets the other console\'s cookie name', async () => {
    signInMock.mockResolvedValue(SESSION);

    await signInAction(VALID).catch(() => undefined);

    expect((cookieStore.set.mock.calls as [string, ...unknown[]][]).map((call) => call[0])).not.toContain('wb_backoffice_session');
  });

  it('replaces the sign-in history entry when it redirects, so Back does not return to the form (staff-sign-in: Back after sign-in)', async () => {
    signInMock.mockResolvedValue(SESSION);
    await expect(signInAction(VALID)).rejects.toMatchObject({ url: '/' });

    expect(nav.redirect).toHaveBeenCalledWith('/', 'replace');
  });

  it('sets the cookie before it redirects', async () => {
    signInMock.mockResolvedValue(SESSION);
    const order: string[] = [];
    cookieStore.set.mockImplementation(() => {
      order.push('set');
    });
    nav.redirect.mockImplementationOnce((url: string) => {
      order.push('redirect');
      throw new nav.RedirectSignal(url);
    });

    await signInAction(VALID).catch(() => undefined);

    expect(order).toEqual(['set', 'redirect']);
  });

  it('trims the email before sending it to the API', async () => {
    signInMock.mockResolvedValue(SESSION);

    await signInAction({ ...VALID, email: '  leo.santiago@whitebank.test  ' }).catch(() => undefined);

    expect(signInMock).toHaveBeenCalledWith({ email: 'leo.santiago@whitebank.test', password: VALID.password });
  });

  it('passes only the email and password on, so a caller cannot choose the console or add fields', async () => {
    signInMock.mockResolvedValue(SESSION);

    await signInAction({ ...VALID, console: 'backoffice', role: 'tenant_admin' }).catch(() => undefined);

    expect(signInMock).toHaveBeenCalledTimes(1);
    expect(signInMock.mock.calls[0]?.[0]).toEqual(VALID);
  });
});

describe('signInAction failures never set a cookie', () => {
  it.each([
    [401, ProblemCode.InvalidCredentials, 'The email or password is incorrect.'],
    [403, ProblemCode.ConsoleNotAllowed, 'This account cannot use the admin console. Use the staff console instead.'],
    [429, ProblemCode.TooManySignInAttempts, 'Too many sign-in attempts. Try again in 60 seconds.'],
    [503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'],
    [500, ProblemCode.InternalError, 'The service sent an unexpected response. Try again shortly.'],
  ])('returns the API detail for a %i %s and sets no cookie', async (status, code, detail) => {
    signInMock.mockRejectedValue(new ApiProblem(status, code, detail));

    const result = await signInAction(VALID);

    expect(result).toEqual({ ok: false, message: detail, code, fieldErrors: [] });
    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('returns each field of a 422 errors[] list and sets no cookie', async () => {
    const fieldErrors = [
      { field: 'email', message: 'email must be an email address' },
      { field: 'password', message: 'password must not be empty' },
    ];
    signInMock.mockRejectedValue(new ApiProblem(422, ProblemCode.ValidationFailed, 'The request has invalid input', { fieldErrors }));

    const result = await signInAction(VALID);

    expect(result).toEqual({ ok: false, message: 'The request has invalid input', code: ProblemCode.ValidationFailed, fieldErrors });
    expect(cookieStore.set).not.toHaveBeenCalled();
  });

  it('rethrows an unexpected error, sets no cookie and does not redirect', async () => {
    signInMock.mockRejectedValue(new Error('socket hang up'));

    await expect(signInAction(VALID)).rejects.toThrow('socket hang up');
    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(nav.redirect).not.toHaveBeenCalled();
  });
});

describe('signInAction validates input again on the server', () => {
  it.each([
    ['a malformed email and no password', { email: 'paolo' }, ['email', 'password']],
    ['a missing email', { password: 'x' }, ['email']],
    ['a blank email', { email: '   ', password: 'x' }, ['email']],
    ['an empty password', { email: 'leo.santiago@whitebank.test', password: '' }, ['password']],
    ['a password of 73 bytes', { email: 'leo.santiago@whitebank.test', password: 'a'.repeat(73) }, ['password']],
    ['a password of 37 two-byte characters (74 bytes)', { email: 'leo.santiago@whitebank.test', password: 'é'.repeat(37) }, ['password']],
    ['an email longer than 254 characters', { email: `${'a'.repeat(250)}@x.test`, password: 'x' }, ['email']],
    ['a non-string email', { email: ['leo.santiago@whitebank.test'], password: 'x' }, ['email']],
    ['a non-string password', { email: 'leo.santiago@whitebank.test', password: 12345678 }, ['password']],
  ])('refuses %s, lists the fields, never calls the API and sets no cookie', async (_name, input, fields) => {
    const result = await signInAction(input);

    expect(result).toMatchObject({ ok: false, message: INVALID_INPUT_MESSAGE });
    expect(result?.fieldErrors.map((error) => error.field).sort()).toEqual([...fields].sort());
    expect(signInMock).not.toHaveBeenCalled();
    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it.each([['null', null], ['undefined', undefined], ['a string', 'paolo'], ['an array', []], ['a number', 7]])(
    'refuses %s as the whole input without throwing',
    async (_name, input) => {
      const result = await signInAction(input);

      expect(result).toMatchObject({ ok: false, message: INVALID_INPUT_MESSAGE });
      expect(signInMock).not.toHaveBeenCalled();
      expect(cookieStore.set).not.toHaveBeenCalled();
    },
  );

  it('accepts a password of exactly 72 bytes', async () => {
    signInMock.mockResolvedValue(SESSION);

    await expect(signInAction({ email: 'leo.santiago@whitebank.test', password: 'a'.repeat(72) })).rejects.toMatchObject({ url: '/' });
  });

  it('does not echo the submitted password in the failure it returns', async () => {
    const result = await signInAction({ email: 'not-an-email', password: 'hunter2-synthetic' });

    expect(JSON.stringify(result)).not.toContain('hunter2-synthetic');
  });
});
