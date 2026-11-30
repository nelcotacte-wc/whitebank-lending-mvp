import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
const jar = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    get: (name: string) => (values.has(name) ? { name, value: values.get(name) } : undefined),
    set: vi.fn((name: string, value: string) => void values.set(name, value)),
    delete: vi.fn((name: string) => void values.delete(name)),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect, usePathname: () => '/cases' }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(jar) }));

import { ConsoleFrame } from '@/app/console-frame';
import ConsoleError from '@/app/(console)/error';

const fetchMock = vi.fn<typeof fetch>();
const Frame = () => ConsoleFrame({ children: <p>Page content</p> });

const TOKEN = 'synthetic.jwt.token';
const UNREACHABLE = 'The service is not reachable. Try again shortly.';

function problem(status: number, code: string, detail: string, requestId?: string): Response {
  return new Response(
    JSON.stringify({ type: '/p', title: 't', status, detail, instance: '/x', code, ...(requestId === undefined ? {} : { requestId }) }),
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

function expectNoPageData(): void {
  expect(screen.queryByText('Paolo Tan')).not.toBeInTheDocument();
  expect(screen.queryByText('Loan officer')).not.toBeInTheDocument();
  expect(screen.queryByText('Case list')).not.toBeInTheDocument();
  expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
}

beforeEach(() => {
  jar.values.clear();
  jar.values.set('wb_backoffice_session', TOKEN);
  jar.delete.mockClear();
  nav.redirect.mockClear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Unexpected error on a console page (role-access)', () => {
  it('shows the API message, the request id labelled "Request id", a "Try again" control and none of the page data', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', 'Something went wrong. Try again shortly.', 'req-synthetic-4242'));

    render(await Frame());

    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again shortly.');
    expect(screen.getByText(/Request id/)).toBeVisible();
    expect(screen.getByText('req-synthetic-4242')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expectNoPageData();
  });

  it('has exactly one heading, the h1 "Something went wrong"', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', 'Something went wrong. Try again shortly.', 'req-1'));

    render(await Frame());

    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
  });

  it('keeps the user signed in: no redirect and the cookie is kept', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', 'Something went wrong. Try again shortly.', 'req-1'));

    render(await Frame());

    expect(nav.redirect).not.toHaveBeenCalled();
    expect(jar.delete).not.toHaveBeenCalled();
    expect(jar.values.get('wb_backoffice_session')).toBe(TOKEN);
  });

  it('"Try again" is a button that reloads the opened address, so the same request is made again', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', 'Something went wrong. Try again shortly.', 'req-1'));

    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload });

    render(await Frame());

    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows no "Request id" when the API sent none', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', 'Something went wrong. Try again shortly.'));

    render(await Frame());

    expect(screen.queryByText(/Request id/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('shows a safe message and a "Try again" control when the API answers 500 with a body that is not a problem', async () => {
    fetchMock.mockResolvedValue(new Response('<html>stack trace at /srv/api/main.js:1</html>', { status: 500 }));

    render(await Frame());

    expect(screen.getByRole('alert').textContent).toBe('The service sent an unexpected response. Try again shortly.');
    expect(document.body.textContent).not.toContain('stack trace');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expectNoPageData();
  });

  it('renders a hostile message and request id as text', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL_ERROR', '<script>alert(1)</script>', '<img src=x onerror=alert(1)>'));

    render(await Frame());

    expect(screen.getByRole('alert')).toHaveTextContent('<script>alert(1)</script>');
    expect(document.querySelector('script, img')).toBeNull();
  });

  it('shows the API message for any other 5xx with a request id', async () => {
    fetchMock.mockResolvedValue(problem(502, 'INTERNAL_ERROR', 'Bad gateway text from the API.', 'req-502'));

    render(await Frame());

    expect(screen.getByRole('alert').textContent).toBe('Bad gateway text from the API.');
    expect(screen.getByText('req-502')).toBeVisible();
  });
});

describe('API unavailable while opening a console page (role-access): the "Try again" control', () => {
  it('is offered, as a reload button, when the API cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    render(await Frame());

    expect(screen.getByRole('alert').textContent).toBe(UNREACHABLE);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expectNoPageData();
  });

  it('is offered when the API does not answer within the timeout', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));

    render(await Frame());

    expect(screen.getByRole('alert').textContent).toBe(UNREACHABLE);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(screen.queryByText(/Request id/)).not.toBeInTheDocument();
  });

  it('offers only "Try again" and "Back to cases", and no sign-in or sign-out control appears', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    render(await Frame());

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

describe('Unexpected error on a console page (role-access): the error boundary', () => {
  it('offers a "Try again" button that asks Next.js to retry once, and shows no technical detail', () => {
    const retry = vi.fn();
    render(<ConsoleError error={new Error('db password=synthetic stack at x.js:1')} retry={retry} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
    expect(document.body.textContent).not.toContain('password');
    expect(document.body.textContent).not.toContain('x.js');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(retry).toHaveBeenCalledTimes(1);
  });
});
