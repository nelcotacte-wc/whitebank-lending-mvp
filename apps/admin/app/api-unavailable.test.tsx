import { API_V1_BASE_PATH } from '@whitebank-lending-mvp/core/api';
import { render, screen } from '@testing-library/react';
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
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(jar) }));

import LandingPage from '@/app/(console)/page';

const fetchMock = vi.fn<typeof fetch>();

const MESSAGE = 'The service is not reachable. Try again shortly.';
const TOKEN = 'synthetic.jwt.token';

const HOME_BODY = {
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' },
  console: 'admin',
  available: [],
  upcoming: [{ key: 'case-list', label: 'Case list', item: 'AIM-2' }],
};

function expectUnavailableAndStillSignedIn(): void {
  // Exactly the message, nothing else.
  expect(screen.getByRole('alert').textContent).toBe(MESSAGE);
  // None of the page's data.
  expect(screen.queryByText('Leo Santiago')).not.toBeInTheDocument();
  expect(screen.queryByText('Tenant administrator')).not.toBeInTheDocument();
  expect(screen.queryByText('Case list')).not.toBeInTheDocument();
  expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  // The only heading is the error view's own; no console or role heading.
  expect(screen.getAllByRole('heading')).toHaveLength(1);
  expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Try again' })).toBeVisible();
  // Not sent to sign-in; session kept.
  expect(nav.redirect).not.toHaveBeenCalled();
  expect(jar.delete).not.toHaveBeenCalled();
  expect(jar.values.get('wb_admin_session')).toBe(TOKEN);
}

beforeEach(() => {
  jar.values.clear();
  jar.values.set('wb_admin_session', TOKEN);
  jar.set.mockClear();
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

describe('API unavailable while opening a console page (role-access) when the API cannot be reached', () => {
  it.each([
    ['a failed fetch', () => new TypeError('fetch failed')],
    ['a refused connection', () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })],
    ['a DNS failure', () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })],
    ['a reset connection', () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })],
  ])('shows the message, no page data, no redirect and keeps the cookie after %s', async (_name, makeError) => {
    fetchMock.mockRejectedValue(makeError());

    render(await LandingPage());

    expectUnavailableAndStillSignedIn();
  });

  it('does not show the technical cause of the failure', async () => {
    fetchMock.mockRejectedValue(Object.assign(new TypeError('connect ECONNREFUSED 10.0.0.9:3000'), { cause: { code: 'ECONNREFUSED' } }));

    render(await LandingPage());

    expect(document.body.textContent).not.toContain('ECONNREFUSED');
    expect(document.body.textContent).not.toContain('10.0.0.9');
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('shows the same message when the API itself answers 503 DEPENDENCY_UNAVAILABLE, and keeps the cookie', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ type: '/p', title: 't', status: 503, detail: MESSAGE, instance: '/x', code: 'DEPENDENCY_UNAVAILABLE', requestId: 'r-1' }),
        { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    render(await LandingPage());

    expectUnavailableAndStillSignedIn();
  });

  it('still sends the session token as a bearer on the attempt that failed', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await LandingPage();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/admin/home`);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('shows the landing page again, signed in, once the API is back', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    render(await LandingPage());
    expectUnavailableAndStillSignedIn();

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(HOME_BODY), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    // The landing page also reads the simulated services and their recorded mode changes.
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ services: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ changes: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    document.body.innerHTML = '';
    render(await LandingPage());

    expect(screen.getByRole('heading', { level: 1, name: 'Simulated services' })).toBeVisible();
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });
});

describe('API unavailable while opening a console page (role-access) when the API does not answer within 10 seconds', () => {
  /** The console's timeout is an AbortSignal.timeout(10_000). Here the signal is one the test aborts, so nothing waits. */
  function hangUntilTimeout() {
    const controller = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            return;
          }
          const fail = () => reject(signal.reason as Error);
          if (signal.aborted) {
            fail();
          } else {
            signal.addEventListener('abort', fail);
          }
        }),
    );
    return { controller, timeoutSpy };
  }

  it('gives up after 10 seconds: the request carries a 10 000 ms timeout signal', async () => {
    const { controller, timeoutSpy } = hangUntilTimeout();

    const pending = LandingPage();
    controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    await pending;

    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBe(controller.signal);
  });

  it('shows the message, no page data, no redirect and keeps the cookie when the timeout fires', async () => {
    const { controller } = hangUntilTimeout();

    const pending = LandingPage();
    controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    render(await pending);

    expectUnavailableAndStillSignedIn();
  });

  it('treats an AbortError the same way as a TimeoutError', async () => {
    const { controller } = hangUntilTimeout();

    const pending = LandingPage();
    controller.abort(new DOMException('This operation was aborted', 'AbortError'));
    render(await pending);

    expectUnavailableAndStillSignedIn();
  });

  it('shows nothing, and does not redirect or delete the cookie, while the API has not yet answered', async () => {
    hangUntilTimeout();

    let settled = false;
    void LandingPage().then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(settled).toBe(false);
    expect(nav.redirect).not.toHaveBeenCalled();
    expect(jar.delete).not.toHaveBeenCalled();
  });

  it('shows the message when fetch rejects with a timeout error directly', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));

    render(await LandingPage());

    expectUnavailableAndStillSignedIn();
  });
});
