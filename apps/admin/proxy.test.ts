// @vitest-environment node
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { config, proxy } from './proxy';

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost:3002${path}`, cookie === undefined ? {} : { headers: { cookie } });
}

function isRedirectToSignIn(response: Response): boolean {
  const location = response.headers.get('location');
  return response.status >= 300 && response.status < 400 && location !== null && new URL(location).pathname === '/sign-in';
}

function passesThrough(response: Response): boolean {
  return response.headers.get('x-middleware-next') === '1' && response.headers.get('location') === null;
}

describe('proxy (role-access: Signed-out user opens a console page)', () => {
  it.each(['/', '/cases', '/cases/123', '/some/deep/page'])('sends %s to /sign-in when there is no cookie', (path) => {
    expect(isRedirectToSignIn(proxy(request(path)))).toBe(true);
  });

  it('lets a request with the wb_admin_session cookie through to the page, which asks the API', () => {
    expect(passesThrough(proxy(request('/', 'wb_admin_session=synthetic.jwt.token')))).toBe(true);
  });

  it('does not accept the other console\'s cookie as a session for this console', () => {
    expect(isRedirectToSignIn(proxy(request('/', 'wb_backoffice_session=synthetic.jwt.token')))).toBe(true);
  });

  it('does not accept a cookie whose name only contains this console\'s cookie name', () => {
    expect(isRedirectToSignIn(proxy(request('/', 'x_wb_admin_session=synthetic.jwt.token')))).toBe(true);
    expect(isRedirectToSignIn(proxy(request('/', 'wb_admin_session_old=synthetic.jwt.token')))).toBe(true);
  });

  it('does not accept the cookie name smuggled in the query string', () => {
    expect(isRedirectToSignIn(proxy(request('/?wb_admin_session=1')))).toBe(true);
  });

  it('does not accept a session passed as a bearer header instead of the cookie', () => {
    const asked = new NextRequest('http://localhost:3002/', { headers: { authorization: 'Bearer synthetic.jwt.token' } });

    expect(isRedirectToSignIn(proxy(asked))).toBe(true);
  });

  it('redirects to the same console\'s /sign-in on the same origin and drops the query', () => {
    const response = proxy(request('/cases?reason=expired&next=//evil.test'));

    const location = new URL(response.headers.get('location') ?? '');
    expect(location.origin).toBe('http://localhost:3002');
    expect(location.pathname).toBe('/sign-in');
    expect(location.search).toBe('');
  });
});

describe('proxy (console-shell: Signed-out browser opens an unknown address)', () => {
  it.each(['/no/such/page', '/cases/abc/nope'])('sends the unknown address %s to /sign-in when there is no cookie', (path) => {
    expect(isRedirectToSignIn(proxy(request(path)))).toBe(true);
  });
});

describe('proxy matcher', () => {
  const [pattern] = config.matcher;
  const matches = (path: string) => new RegExp(`^${pattern}$`).test(path);

  it.each(['/', '/cases', '/cases/123', '/sessions'])('runs on the console page %s', (path) => {
    expect(matches(path)).toBe(true);
  });

  it.each(['/sign-in', '/session/end', '/_next/static/chunks/app.js', '/_next/image', '/favicon.ico'])(
    'does not run on %s, so signed-out users can reach sign-in and a stale session can be ended',
    (path) => {
      expect(matches(path)).toBe(false);
    },
  );
});
