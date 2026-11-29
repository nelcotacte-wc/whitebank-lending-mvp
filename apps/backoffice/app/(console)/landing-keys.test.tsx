import type * as ApiClient from '@/lib/api-client';
import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// role-access "Not-yet-built features are labelled" and "Nothing planned", through the staff console landing page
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
    user: { id: 'u-1', displayName: 'Paolo Tan', role: 'loan_officer' },
    console: 'backoffice',
    available: [{ key: 'case-list', label: 'Case list', href: '/cases' }],
    upcoming: [
      { key: 'approvals', label: 'Approvals', item: 'AIM-3' },
      { key: 'booking', label: 'Booking', item: 'AIM-4' },
    ],
    ...overrides,
  };
}

beforeEach(() => getHome.mockReset());
afterEach(cleanup);

describe('Staff console landing page', () => {
  it('shows no ticket key such as "AIM-9" anywhere in the document, while a feature is planned', async () => {
    getHome.mockResolvedValue(home({}));

    const { container } = render(await LandingPage());

    expect(screen.getAllByText('Not in this release')).toHaveLength(2);
    expect(container.innerHTML).not.toMatch(/aim-\d/i);
  });

  it('shows no planned-features section when the API plans nothing, and keeps the available links', async () => {
    getHome.mockResolvedValue(home({ upcoming: [] }));

    render(await LandingPage());

    expect(screen.queryByText('Planned features')).not.toBeInTheDocument();
    expect(screen.queryByText('Not in this release')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Case list' })).toHaveAttribute('href', '/cases');
  });

  it('shows the simulated-services sentence for every role the console serves', async () => {
    for (const role of ['loan_officer', 'approver', 'loan_operations', 'loan_operations_supervisor'] as const) {
      getHome.mockResolvedValue(home({ user: { id: 'u-1', displayName: 'Synthetic User', role } }));
      const view = render(await LandingPage());

      expect(screen.getByText(/services are simulated; nothing here connects to a real provider\./)).toBeVisible();
      view.unmount();
    }
  });
});
