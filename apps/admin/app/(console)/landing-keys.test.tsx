import type * as ApiClient from '@/lib/api-client';
import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// role-access "Not-yet-built features are labelled" (no ticket key in the page), through the admin console's first page
// with the API's own upcoming items, which carry a ticket key in `item`.

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('./actions', () => ({ signOutAction: vi.fn() }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
}));

import { getConsoleHome } from '@/lib/api-client';
import LandingPage from './page';

const getHome = vi.mocked(getConsoleHome);

function home(overrides: Partial<ConsoleHome>): ConsoleHome {
  return {
    user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' },
    console: 'admin',
    available: [],
    upcoming: [
      { key: 'users', label: 'Users and roles', item: 'AIM-9' },
      { key: 'settings', label: 'Settings', item: 'AIM-10' },
    ],
    ...overrides,
  };
}

beforeEach(() => getHome.mockReset());
afterEach(cleanup);

describe('Admin console Simulated services page', () => {
  it('shows no ticket key such as "AIM-9" anywhere in the document, even when the API lists planned features', async () => {
    getHome.mockResolvedValue(home({}));

    const { container } = render(await LandingPage());

    expect(container.innerHTML).not.toMatch(/aim-\d/i);
  });
});
