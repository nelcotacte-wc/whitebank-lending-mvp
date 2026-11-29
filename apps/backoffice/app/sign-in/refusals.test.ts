import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// staff-sign-in "A rate-limited sign-in says how long to wait" and "The wrong-console message links to the right
// console", at the Server Action: odd Retry-After values, other codes, and what the action passes through. Gaps
// beyond session-flow.test.tsx.

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
const cookieStore = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(cookieStore) }));

import { signInAction } from './actions';

const fetchMock = vi.fn<typeof fetch>();
const CREDENTIALS = { email: 'paolo.tan@whitebank.test', password: 'synthetic-demo-password' };
const MESSAGE = 'Too many sign-in attempts. Wait before trying again.';

function refusal(status: number, code: string, detail: string, headers: readonly (readonly [string, string])[] = []): Response {
  const response = new Response(JSON.stringify({ type: '/p', title: 't', status, detail, instance: '/x', code }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
  for (const [name, value] of headers) {
    response.headers.append(name, value);
  }
  return response;
}

function limited(...values: readonly string[]): Response {
  return refusal(429, ProblemCode.TooManySignInAttempts, MESSAGE, values.map((value) => ['Retry-After', value] as const));
}

beforeEach(() => {
  fetchMock.mockReset();
  cookieStore.set.mockReset();
  nav.redirect.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Retry-After on a TOO_MANY_SIGN_IN_ATTEMPTS refusal', () => {
  it.each([
    ['1', 1],
    ['2', 2],
    ['3599', 3599],
    ['3600', 3600],
    ['3601', 3600],
    ['007', 7],
    ['99999999999999999999', 3600],
    ['9'.repeat(400), 3600],
  ])('reads "%s" as %i seconds', async (header, seconds) => {
    fetchMock.mockResolvedValue(limited(header));

    expect(await signInAction(CREDENTIALS)).toMatchObject({ ok: false, message: MESSAGE, retryAfterSeconds: seconds });
  });

  it.each(['0', '00', '-1', '-0', '+5', '1.5', '1e3', '0x10', '4,2', '42 seconds', 'Wed, 21 Oct 2026 07:28:00 GMT', 'NaN', 'Infinity'])(
    'gives no wait time for "%s", and still shows the API message',
    async (header) => {
      fetchMock.mockResolvedValue(limited(header));

      const result = await signInAction(CREDENTIALS);

      expect(result).toMatchObject({ ok: false, message: MESSAGE, code: ProblemCode.TooManySignInAttempts });
      expect(result).not.toHaveProperty('retryAfterSeconds');
    },
  );

  it('gives no wait time when the header is sent twice, because the two values do not name one wait', async () => {
    fetchMock.mockResolvedValue(limited('42', '60'));

    const result = await signInAction(CREDENTIALS);

    expect(result).toMatchObject({ ok: false, message: MESSAGE });
    expect(result).not.toHaveProperty('retryAfterSeconds');
  });

  it('gives no wait time for an empty header', async () => {
    fetchMock.mockResolvedValue(refusal(429, ProblemCode.TooManySignInAttempts, MESSAGE, [['retry-after', '']]));

    expect(await signInAction(CREDENTIALS)).not.toHaveProperty('retryAfterSeconds');
  });

  it('reads the header whatever its letter case, and ignores surrounding spaces the transport trims', async () => {
    fetchMock.mockResolvedValue(refusal(429, ProblemCode.TooManySignInAttempts, MESSAGE, [['RETRY-AFTER', ' 12 ']]));

    expect(await signInAction(CREDENTIALS)).toMatchObject({ retryAfterSeconds: 12 });
  });

  it('keeps the API message exactly as sent, never adding the wait to it', async () => {
    fetchMock.mockResolvedValue(limited('42'));

    const result = await signInAction(CREDENTIALS);

    expect(result).toMatchObject({ message: MESSAGE });
    expect((result as { message: string }).message).not.toMatch(/Try again in/);
  });

  it('sets no cookie and does not redirect', async () => {
    fetchMock.mockResolvedValue(limited('42'));

    await signInAction(CREDENTIALS);

    expect(cookieStore.set).not.toHaveBeenCalled();
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('logs nothing, not the header, the message or the email', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
    fetchMock.mockResolvedValue(limited('42'));

    await signInAction(CREDENTIALS);

    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });
});

describe('Retry-After on any other refusal', () => {
  it.each([
    [429, ProblemCode.DependencyUnavailable],
    [429, ProblemCode.InternalError],
    [429, ProblemCode.InvalidCredentials],
    [503, ProblemCode.DependencyUnavailable],
    [403, ProblemCode.ConsoleNotAllowed],
    [401, ProblemCode.InvalidCredentials],
    [422, ProblemCode.ValidationFailed],
  ])('is ignored on a %i %s refusal', async (status, code) => {
    fetchMock.mockResolvedValue(refusal(status, code, 'The API says so.', [['Retry-After', '42']]));

    const result = await signInAction(CREDENTIALS);

    expect(result).toMatchObject({ ok: false, message: 'The API says so.', code });
    expect(result).not.toHaveProperty('retryAfterSeconds');
  });

  it('gives a 429 with no problem body the safe message and no wait time', async () => {
    fetchMock.mockResolvedValue(new Response('<html>slow down</html>', { status: 429, headers: { 'Retry-After': '42', 'Content-Type': 'text/html' } }));

    const result = await signInAction(CREDENTIALS);

    expect(result).toMatchObject({ ok: false });
    expect(result).not.toHaveProperty('retryAfterSeconds');
    expect(JSON.stringify(result)).not.toContain('slow down');
  });
});

describe('A wrong-console refusal at the Server Action', () => {
  const DETAIL = 'This account uses the admin console at http://localhost:3002.';

  it('returns the API message unchanged with its code, so the form can link the address', async () => {
    fetchMock.mockResolvedValue(refusal(403, ProblemCode.ConsoleNotAllowed, DETAIL));

    expect(await signInAction(CREDENTIALS)).toMatchObject({ ok: false, message: DETAIL, code: ProblemCode.ConsoleNotAllowed });
  });

  it('passes a hostile address through as plain text and adds no link markup of its own', async () => {
    const hostile = 'This account uses the admin console at javascript:alert(1)//<a href="https://evil.test">x</a>.';
    fetchMock.mockResolvedValue(refusal(403, ProblemCode.ConsoleNotAllowed, hostile));

    const result = await signInAction(CREDENTIALS);

    expect(result).toMatchObject({ message: hostile, code: ProblemCode.ConsoleNotAllowed });
  });
});
