import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import { GET } from './route';

async function endSession(query: string): Promise<string> {
  const error: unknown = await GET(new Request(`http://localhost:3001/session/end${query}`)).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(nav.RedirectSignal);
  return (error as InstanceType<typeof nav.RedirectSignal>).url;
}

beforeEach(() => {
  cookieStore.set.mockReset();
  cookieStore.delete.mockReset();
  nav.redirect.mockClear();
});

describe('GET /session/end', () => {
  it.each([
    ['expired', '/sign-in?reason=expired'],
    ['ended', '/sign-in?reason=ended'],
  ])('deletes the wb_backoffice_session cookie and redirects with the known reason "%s"', async (reason, target) => {
    expect(await endSession(`?reason=${reason}`)).toBe(target);

    expect(cookieStore.delete).toHaveBeenCalledTimes(1);
    expect(cookieStore.delete).toHaveBeenCalledWith('wb_backoffice_session');
  });

  it('deletes the cookie before it redirects', async () => {
    const order: string[] = [];
    cookieStore.delete.mockImplementation(() => {
      order.push('delete');
    });
    nav.redirect.mockImplementationOnce((url: string) => {
      order.push('redirect');
      throw new nav.RedirectSignal(url);
    });

    await endSession('?reason=expired');

    expect(order).toEqual(['delete', 'redirect']);
  });

  it('deletes the cookie and goes to plain /sign-in when there is no reason', async () => {
    expect(await endSession('')).toBe('/sign-in');
    expect(cookieStore.delete).toHaveBeenCalledWith('wb_backoffice_session');
  });

  it.each([
    ['an unknown word', '?reason=anything-else'],
    ['markup', `?reason=${encodeURIComponent('<script>alert(1)</script>')}`],
    ['an inherited object key', '?reason=constructor'],
    ['the prototype key', '?reason=__proto__'],
    ['toString', '?reason=toString'],
    ['different letter case', '?reason=Expired'],
    ['an empty reason', '?reason='],
    ['a reason with a trailing space', '?reason=expired%20'],
    ['a reason that smuggles a second parameter', `?reason=${encodeURIComponent('expired&next=https://evil.test')}`],
    ['a reason that smuggles a header break', '?reason=expired%0d%0aSet-Cookie:%20x=1'],
    ['an open-redirect attempt', `?reason=${encodeURIComponent('//evil.test')}&next=//evil.test`],
    ['an unrelated parameter only', '?next=https://evil.test'],
  ])('passes no reason on for %s but still deletes the cookie', async (_name, query) => {
    const target = await endSession(query);

    expect(target).toBe('/sign-in');
    expect(cookieStore.delete).toHaveBeenCalledWith('wb_backoffice_session');
  });

  it('always redirects to a path on this console, never to another origin', async () => {
    for (const query of ['?reason=expired', '?reason=ended', '?reason=//evil.test', '?next=https://evil.test']) {
      const target = await endSession(query);
      expect(target.startsWith('/sign-in')).toBe(true);
      expect(target).not.toContain('//');
      expect(target).not.toContain('evil');
    }
  });

  it('does not delete the other console\'s cookie', async () => {
    await endSession('?reason=ended');

    expect(cookieStore.delete).not.toHaveBeenCalledWith('wb_admin_session');
  });

  it('replaces the history entry, so Back does not return to the page that ended the session', async () => {
    await endSession('?reason=expired');
    await endSession('');

    expect(nav.redirect).toHaveBeenNthCalledWith(1, '/sign-in?reason=expired', 'replace');
    expect(nav.redirect).toHaveBeenNthCalledWith(2, '/sign-in', 'replace');
  });

  it('sets no cookie', async () => {
    await endSession('?reason=expired');

    expect(cookieStore.set).not.toHaveBeenCalled();
  });
});
