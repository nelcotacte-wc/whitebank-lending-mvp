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

import { signOutAction } from './actions';

beforeEach(() => {
  cookieStore.get.mockReset();
  cookieStore.set.mockReset();
  cookieStore.delete.mockReset();
  nav.redirect.mockClear();
});

describe('signOutAction (staff-sign-in: Sign out of the staff console)', () => {
  it('deletes the wb_backoffice_session cookie and redirects to /sign-in', async () => {
    await expect(signOutAction()).rejects.toMatchObject({ url: '/sign-in' });

    expect(cookieStore.delete).toHaveBeenCalledTimes(1);
    expect(cookieStore.delete).toHaveBeenCalledWith('wb_backoffice_session');
    expect(nav.redirect).toHaveBeenCalledWith('/sign-in', 'replace');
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

    await signOutAction().catch(() => undefined);

    expect(order).toEqual(['delete', 'redirect']);
  });

  it('never touches the other console\'s cookie', async () => {
    await signOutAction().catch(() => undefined);

    expect(cookieStore.delete).not.toHaveBeenCalledWith('wb_admin_session');
  });

  it('still signs out when there was no cookie to delete', async () => {
    cookieStore.get.mockReturnValue(undefined);

    await expect(signOutAction()).rejects.toMatchObject({ url: '/sign-in' });
  });

  it('does not set any cookie', async () => {
    await signOutAction().catch(() => undefined);

    expect(cookieStore.set).not.toHaveBeenCalled();
  });
});
