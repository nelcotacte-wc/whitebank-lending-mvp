import { API_V1_BASE_PATH, ProblemCode } from '@whitebank-lending-mvp/core/api';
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
// A cookie jar that behaves like a browser: set, get and delete are remembered.
const jar = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    get: (name: string) => (values.has(name) ? { name, value: values.get(name) } : undefined),
    set: (name: string, value: string) => void values.set(name, value),
    delete: (name: string) => void values.delete(name),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect, RedirectType: { push: 'push', replace: 'replace' } }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(jar) }));

import LandingPage from '@/app/(console)/page';
import { signOutAction } from '@/app/(console)/actions';
import { GET as endSession } from '@/app/session/end/route';
import SignInPage from '@/app/sign-in/page';
import { signInAction } from '@/app/sign-in/actions';

const fetchMock = vi.fn<typeof fetch>();

const HOME_BODY = {
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' },
  console: 'admin',
  available: [],
  upcoming: [{ key: 'case-list', label: 'Case list', item: 'AIM-2' }],
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function problem(status: number, code: string, detail: string): Response {
  return json(status, { type: '/p', title: 't', status, detail, instance: '/x', code, requestId: 'r-1' });
}

async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  const error: unknown = await run().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(nav.RedirectSignal);
  return (error as InstanceType<typeof nav.RedirectSignal>).url;
}

beforeEach(() => {
  jar.values.clear();
  fetchMock.mockReset();
  nav.redirect.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
});

describe('a session that the API reports as over', () => {
  it.each([
    [ProblemCode.SessionExpired, 'expired', 'Your session expired. Sign in again.'],
    [ProblemCode.SessionInvalid, 'ended', 'Your session ended. Sign in again.'],
  ])('with %s ends up at sign-in with the cookie gone and the fixed message', async (code, reason, message) => {
    jar.values.set('wb_admin_session', 'stale.jwt.token');
    fetchMock.mockResolvedValue(problem(401, code, 'API text that must not be shown'));

    const toEnd = await redirectOf(() => LandingPage());
    expect(toEnd).toBe(`/session/end?reason=${reason}`);

    const toSignIn = await redirectOf(() => endSession(new Request(`http://localhost:3002${toEnd}`)));
    expect(toSignIn).toBe(`/sign-in?reason=${reason}`);
    expect(jar.values.has('wb_admin_session')).toBe(false);

    const params = new URL(toSignIn, 'http://localhost').searchParams;
    const reasonParam = params.get('reason');
    render(await SignInPage({ searchParams: Promise.resolve(reasonParam === null ? {} : { reason: reasonParam }) }));
    expect(screen.getByRole('status')).toHaveTextContent(message);
    expect(screen.queryByText('API text that must not be shown')).not.toBeInTheDocument();
  });
});

describe('sign in, open the landing page, sign out (staff-sign-in: Sign out of the admin console)', () => {
  it('sends the token as a bearer, and after sign-out opening the page again goes back to sign-in without calling the API', async () => {
    fetchMock.mockResolvedValueOnce(
      json(200, { accessToken: 'synthetic.jwt.token', expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), user: HOME_BODY.user }),
    );
    expect(await redirectOf(() => signInAction({ email: 'leo.santiago@whitebank.test', password: 'synthetic-demo-password' }))).toBe('/');
    expect(jar.values.get('wb_admin_session')).toBe('synthetic.jwt.token');

    fetchMock.mockResolvedValueOnce(json(200, HOME_BODY));
    // The landing page also reads the simulated services and their recorded mode changes.
    fetchMock.mockResolvedValueOnce(json(200, { services: [] }));
    fetchMock.mockResolvedValueOnce(json(200, { changes: [] }));
    render(await LandingPage());
    expect(screen.getByText('Tenant administrator · Leo Santiago')).toBeVisible();
    const [homeUrl, homeInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(homeUrl).toBe(`http://api.test:3000${API_V1_BASE_PATH}/admin/home`);
    expect((homeInit.headers as Record<string, string>).Authorization).toBe('Bearer synthetic.jwt.token');

    expect(await redirectOf(() => signOutAction())).toBe('/sign-in');
    expect(jar.values.size).toBe(0);

    fetchMock.mockClear();
    const afterSignOut = await redirectOf(() => LandingPage());
    expect(afterSignOut).toBe('/session/end?reason=ended');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the sign-in request for this console only', async () => {
    fetchMock.mockResolvedValueOnce(problem(401, ProblemCode.InvalidCredentials, 'The email or password is incorrect.'));

    await signInAction({ email: 'leo.santiago@whitebank.test', password: 'wrong', console: 'backoffice' });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ email: 'leo.santiago@whitebank.test', password: 'wrong', console: 'admin' });
    expect(jar.values.size).toBe(0);
  });
});

describe('the API cannot be reached', () => {
  it('shows an error on the landing page and keeps the cookie, because the session is not known to be over', async () => {
    jar.values.set('wb_admin_session', 'synthetic.jwt.token');
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    render(await LandingPage());

    expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
    expect(jar.values.has('wb_admin_session')).toBe(true);
  });

  it('returns the unreachable message from sign-in and sets no cookie', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

    const result = await signInAction({ email: 'leo.santiago@whitebank.test', password: 'synthetic-demo-password' });

    expect(result).toMatchObject({ ok: false, message: 'The service is not reachable. Try again shortly.' });
    expect(jar.values.size).toBe(0);
  });

  it('returns a safe message when the API sends a non-problem body, and sets no cookie', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));

    const result = await signInAction({ email: 'leo.santiago@whitebank.test', password: 'synthetic-demo-password' });

    expect(result).toMatchObject({ ok: false, message: 'The service sent an unexpected response. Try again shortly.' });
    expect(JSON.stringify(result)).not.toContain('Bad gateway');
    expect(jar.values.size).toBe(0);
  });

  it('sets no cookie when a 200 sign-in response is missing its token', async () => {
    fetchMock.mockResolvedValue(json(200, { user: HOME_BODY.user }));

    const result = await signInAction({ email: 'leo.santiago@whitebank.test', password: 'synthetic-demo-password' });

    expect(result).toMatchObject({ ok: false });
    expect(jar.values.size).toBe(0);
  });
});

describe('a rate-limited sign-in (staff-sign-in: A rate-limited sign-in says how long to wait)', () => {
  const MESSAGE = 'Too many sign-in attempts. Wait before trying again.';
  const credentials = { email: 'paolo.tan@whitebank.test', password: 'synthetic-demo-password' };

  function refusal(status: number, code: string, detail: string, retryAfter?: string): Response {
    return new Response(JSON.stringify({ type: '/p', title: 't', status, detail, instance: '/x', code }), {
      status,
      headers: { 'Content-Type': 'application/json', ...(retryAfter === undefined ? {} : { 'Retry-After': retryAfter }) },
    });
  }

  it('returns the wait time from Retry-After: 42 (Wait time given)', async () => {
    fetchMock.mockResolvedValue(refusal(429, ProblemCode.TooManySignInAttempts, MESSAGE, '42'));

    const result = await signInAction(credentials);

    expect(result).toMatchObject({ ok: false, message: MESSAGE, code: ProblemCode.TooManySignInAttempts, retryAfterSeconds: 42 });
    expect(jar.values.size).toBe(0);
  });

  it('caps the wait time at 3600 seconds', async () => {
    fetchMock.mockResolvedValue(refusal(429, ProblemCode.TooManySignInAttempts, MESSAGE, '86400'));

    expect(await signInAction(credentials)).toMatchObject({ retryAfterSeconds: 3600 });
  });

  it.each([undefined, '', 'soon', '4.5', '-3', 'Wed, 21 Oct 2026 07:28:00 GMT'])(
    'returns the message alone for Retry-After %j (No usable wait time)',
    async (header) => {
      fetchMock.mockResolvedValue(refusal(429, ProblemCode.TooManySignInAttempts, MESSAGE, header));

      const result = await signInAction(credentials);

      expect(result).toMatchObject({ ok: false, message: MESSAGE });
      expect(result).not.toHaveProperty('retryAfterSeconds');
    },
  );

  it('ignores Retry-After on a refusal that is not a rate limit', async () => {
    fetchMock.mockResolvedValue(refusal(401, ProblemCode.InvalidCredentials, 'The email or password is incorrect.', '42'));

    expect(await signInAction(credentials)).not.toHaveProperty('retryAfterSeconds');
  });
});
