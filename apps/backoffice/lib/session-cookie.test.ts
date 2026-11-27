import { afterEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(store) }));

import { clearSessionCookie, readSessionToken, SESSION_COOKIE_NAME, sessionCookieOptions, writeSessionCookie } from './session-cookie';

const NOW = new Date('2026-11-27T10:00:00.000Z');
const IN_THIRTY_MINUTES = '2026-11-27T10:30:00.000Z';

afterEach(() => {
  vi.clearAllMocks();
});

describe('session cookie', () => {
  it('is named for the staff console so it never collides with the admin console', () => {
    expect(SESSION_COOKIE_NAME).toBe('wb_backoffice_session');
  });
});

describe('sessionCookieOptions', () => {
  it('is HttpOnly, SameSite=Lax and site-wide', () => {
    expect(sessionCookieOptions(IN_THIRTY_MINUTES, NOW, {})).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });

  it('lives until the session expires', () => {
    expect(sessionCookieOptions(IN_THIRTY_MINUTES, NOW, {}).maxAge).toBe(1800);
  });

  it('rounds a part second down and never goes negative for an expired session', () => {
    expect(sessionCookieOptions('2026-11-27T10:00:01.900Z', NOW, {}).maxAge).toBe(1);
    expect(sessionCookieOptions('2026-11-27T09:00:00.000Z', NOW, {}).maxAge).toBe(0);
  });

  it.each([
    ['true', true],
    ['false', false],
    ['TRUE', false],
    ['1', false],
    [undefined, false],
  ])('sets Secure to %s -> %s only for COOKIE_SECURE=true', (value, secure) => {
    expect(sessionCookieOptions(IN_THIRTY_MINUTES, NOW, { COOKIE_SECURE: value }).secure).toBe(secure);
  });
});

describe('cookie store helpers', () => {
  it('reads the token from the console cookie', async () => {
    store.get.mockReturnValue({ name: SESSION_COOKIE_NAME, value: 'token-1' });
    await expect(readSessionToken()).resolves.toBe('token-1');
    expect(store.get).toHaveBeenCalledWith(SESSION_COOKIE_NAME);
  });

  it('returns undefined when the browser has no cookie', async () => {
    store.get.mockReturnValue(undefined);
    await expect(readSessionToken()).resolves.toBeUndefined();
  });

  it('writes the token with HttpOnly options', async () => {
    vi.useFakeTimers({ now: NOW });
    await writeSessionCookie({ accessToken: 'token-2', expiresAt: IN_THIRTY_MINUTES });
    vi.useRealTimers();
    expect(store.set).toHaveBeenCalledWith(
      SESSION_COOKIE_NAME,
      'token-2',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 1800 }),
    );
  });

  it('deletes the console cookie', async () => {
    await clearSessionCookie();
    expect(store.delete).toHaveBeenCalledWith(SESSION_COOKIE_NAME);
  });
});
