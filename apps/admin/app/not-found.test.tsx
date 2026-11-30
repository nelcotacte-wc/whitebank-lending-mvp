import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: vi.fn(), usePathname: () => '/no-such-page' }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: (name: string) => ({ name, value: 'synthetic.jwt.token' }), set: vi.fn(), delete: vi.fn() }),
}));

import NotFound from '@/app/not-found';
import { ConsoleFrame } from '@/app/console-frame';

const HOME = {
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' },
  console: 'admin',
  available: [],
  upcoming: [],
};

async function renderNotFound() {
  const element = NotFound();
  // The frame is an async server component: call it as the router would.
  expect(element.type).toBe(ConsoleFrame);
  render(await ConsoleFrame(element.props));
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(HOME), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  );
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('console-shell: Administrator opens an unknown address', () => {
  it('shows the shell, "Page not found" and one way back to the simulated services, in exactly one main', async () => {
    await renderNotFound();

    expect(screen.getByRole('navigation', { name: 'Main' })).toBeVisible();
    expect(screen.getByText('Leo Santiago')).toBeVisible();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('heading', { name: 'Page not found' }));
    expect(screen.getByRole('link', { name: 'Back to simulated services' })).toHaveAttribute('href', '/');
  });
});

describe('console-shell: the navigation marks only the page that is open', () => {
  it('marks no link as the current page on an unknown address', async () => {
    await renderNotFound();

    expect(screen.getByRole('link', { name: 'Simulated services' })).not.toHaveAttribute('aria-current');
  });
});

describe('console-shell: Not found is not an alert', () => {
  it('has no alert, no "Try again" and no request id', async () => {
    await renderNotFound();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();
    expect(screen.queryByText(/request id/i)).not.toBeInTheDocument();
  });
});

describe('console-ux: Back links show an arrow', () => {
  it('shows an aria-hidden arrow before "Back to simulated services" without changing its name', async () => {
    await renderNotFound();

    const link = screen.getAllByRole('link', { name: 'Back to simulated services' }).find((item) => item.querySelector('span[aria-hidden="true"]'));
    expect(link?.querySelector('span[aria-hidden="true"]')?.textContent).toBe('←');
  });
});
