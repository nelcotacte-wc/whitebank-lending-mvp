import type * as ApiClient from '@/lib/api-client';
import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// role-access "Not-yet-built features are labelled" and "Nothing planned", through the admin console landing page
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

describe('Admin console landing page', () => {
  it('shows no ticket key such as "AIM-9" anywhere in the document, while a feature is planned', async () => {
    getHome.mockResolvedValue(home({}));

    const { container } = render(await LandingPage());

    expect(screen.getAllByText('Not in this release')).toHaveLength(2);
    expect(container.innerHTML).not.toMatch(/aim-\d/i);
  });

  it('shows no planned-features section when the API plans nothing', async () => {
    getHome.mockResolvedValue(home({ upcoming: [] }));

    render(await LandingPage());

    expect(screen.queryByText('Planned features')).not.toBeInTheDocument();
    expect(screen.queryByText('Not in this release')).not.toBeInTheDocument();
    expect(screen.getByText('Leo Santiago')).toBeVisible();
  });

  it('shows the simulated-services sentence', async () => {
    getHome.mockResolvedValue(home({}));

    render(await LandingPage());

    expect(screen.getByText(/services are simulated; nothing here connects to a real provider\./)).toBeVisible();
  });
});
