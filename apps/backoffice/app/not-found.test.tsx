import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: vi.fn(), usePathname: () => '/nowhere' }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: (name: string) => ({ name, value: 'synthetic.jwt.token' }), set: vi.fn(), delete: vi.fn() }),
}));

import NotFound from '@/app/not-found';
import { ConsoleFrame } from '@/app/console-frame';

const HOME = {
  user: { id: 'u-1', displayName: 'Maria Reyes', role: 'loan_officer' },
  console: 'backoffice',
  available: [{ key: 'case-list', label: 'Case list', href: '/cases' }],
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

describe('console-shell: Signed-in user opens an unknown address', () => {
  it('shows the shell, "Page not found" and one way back to the cases, in exactly one main', async () => {
    await renderNotFound();

    expect(screen.getByRole('navigation', { name: 'Main' })).toBeVisible();
    expect(screen.getByText('Maria Reyes')).toBeVisible();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('heading', { name: 'Page not found' }));
    expect(screen.getAllByRole('link', { name: 'Back to cases' }).some((link) => link.getAttribute('href') === '/cases')).toBe(true);
  });
});

describe('console-shell: Not found is not an alert', () => {
  it('has no alert, no "Try again" and no request id', async () => {
    await renderNotFound();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();
    expect(screen.queryByText(/request id/i)).not.toBeInTheDocument();
  });
});

describe('console-ux: Back links show an arrow', () => {
  it('shows an aria-hidden arrow before "Back to cases" without changing its name', async () => {
    await renderNotFound();

    const link = screen.getAllByRole('link', { name: 'Back to cases' }).find((item) => item.querySelector('span[aria-hidden="true"]'));
    expect(link?.querySelector('span[aria-hidden="true"]')?.textContent).toBe('←');
  });
});
