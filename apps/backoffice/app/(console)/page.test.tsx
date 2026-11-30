import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

// role-access "The console's root address opens the first page". The session read, and the 401, 403, unreachable
// and 5xx answers to it, belong to the console frame (design D10) and are tested in app/console-frame.test.tsx.

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
}));

import { getConsoleHome } from '@/lib/api-client';
import ConsoleRootPage from './page';

beforeEach(() => {
  nav.redirect.mockClear();
  vi.mocked(getConsoleHome).mockReset();
});

describe("The console's root address opens the first page", () => {
  it('redirects "/" to the case list', () => {
    expect(() => ConsoleRootPage()).toThrow(nav.RedirectSignal);
    expect(nav.redirect).toHaveBeenCalledExactlyOnceWith('/cases');
  });

  it('makes no data call of its own, so the page holds no landing data', () => {
    expect(() => ConsoleRootPage()).toThrow();

    expect(getConsoleHome).not.toHaveBeenCalled();
  });
});
