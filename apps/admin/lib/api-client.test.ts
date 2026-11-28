import { API_V1_BASE_PATH, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cookieStore = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(cookieStore) }));

import { ApiProblem, getConsoleHome, signIn } from './api-client';

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(status: number, body: unknown, contentType = 'application/json'): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': contentType } });
}

function problem(status: number, code: string, detail: string, extra: Record<string, unknown> = {}) {
  return jsonResponse(
    status,
    { type: `/problems/${code.toLowerCase()}`, title: 'Title', status, detail, instance: '/x', code, requestId: 'req-1', ...extra },
    'application/problem+json',
  );
}

const HOME = {
  user: { id: 'u1', displayName: 'Leo Santiago', role: 'tenant_admin' },
  console: 'admin',
  available: [],
  upcoming: [{ key: 'simulated-service-controls', label: 'Simulated service controls', item: 'AIM-9' }],
};

async function failureOf(call: Promise<unknown>): Promise<ApiProblem> {
  const error: unknown = await call.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiProblem);
  return error as ApiProblem;
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000');
  cookieStore.get.mockReturnValue({ name: 'wb_admin_session', value: 'jwt-token' });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('getConsoleHome', () => {
  it('sends the cookie token as a bearer header to the admin console endpoint', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, HOME));

    await expect(getConsoleHome()).resolves.toEqual(HOME);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/admin/home`);
    expect(init?.method).toBe('GET');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
  });

  it('falls back to the local API address and ignores a trailing slash in API_INTERNAL_URL', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, HOME)));

    vi.stubEnv('API_INTERNAL_URL', '');
    await getConsoleHome();
    vi.stubEnv('API_INTERNAL_URL', 'http://api.test:3000/');
    await getConsoleHome();

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `http://localhost:3000${API_V1_BASE_PATH}/admin/home`,
      `http://api.test:3000${API_V1_BASE_PATH}/admin/home`,
    ]);
  });

  it('refuses without calling the API when the browser has no session cookie', async () => {
    cookieStore.get.mockReturnValue(undefined);

    const problemResult = await failureOf(getConsoleHome());

    expect(problemResult).toMatchObject({ status: 401, code: ProblemCode.AuthenticationRequired });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps a 401 SESSION_EXPIRED body to a typed ApiProblem', async () => {
    fetchMock.mockResolvedValue(problem(401, 'SESSION_EXPIRED', 'Your session expired. Sign in again.'));

    const result = await failureOf(getConsoleHome());

    expect(result).toMatchObject({
      status: 401,
      code: ProblemCode.SessionExpired,
      detail: 'Your session expired. Sign in again.',
      requestId: 'req-1',
      fieldErrors: [],
    });
  });

  it('maps a 403 ROLE_NOT_ALLOWED body, keeping the detail that names the role', async () => {
    const detail = 'Your role (Loan officer) cannot use this. Sign in with an account that has access.';
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', detail));

    const result = await failureOf(getConsoleHome());

    expect(result).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed, detail });
  });

  it('turns a failure to reach the API into DEPENDENCY_UNAVAILABLE', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    const result = await failureOf(getConsoleHome());

    expect(result).toMatchObject({ status: 503, code: ProblemCode.DependencyUnavailable });
    expect(result.cause).toBeInstanceOf(TypeError);
  });

  it('does not trust an error body that is not problem details', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));

    const result = await failureOf(getConsoleHome());

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
    expect(result.detail).not.toContain('html');
  });

  it('rejects a 200 whose body does not match the contract', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...HOME, user: { id: 'u1', displayName: 'Leo Santiago', role: 'superuser' } }));

    const result = await failureOf(getConsoleHome());

    expect(result.code).toBe(ProblemCode.InternalError);
  });
});

describe('signIn', () => {
  const SESSION = {
    accessToken: 'jwt-token',
    expiresAt: '2026-11-27T10:30:00.000Z',
    user: { id: 'u1', displayName: 'Leo Santiago', role: 'tenant_admin' },
  };

  it('posts the credentials for the admin console and sends no bearer header', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, SESSION));

    await expect(signIn({ email: 'leo.santiago@whitebank.test', password: 'pw' })).resolves.toEqual(SESSION);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/auth/sign-in`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ email: 'leo.santiago@whitebank.test', password: 'pw', console: 'admin' });
    expect(init?.headers).not.toHaveProperty('Authorization');
  });

  it('maps a 401 INVALID_CREDENTIALS body', async () => {
    fetchMock.mockResolvedValue(problem(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.'));

    const result = await failureOf(signIn({ email: 'a@b.test', password: 'x' }));

    expect(result).toMatchObject({ status: 401, code: ProblemCode.InvalidCredentials, detail: 'The email or password is incorrect.' });
  });

  it('maps a 403 CONSOLE_NOT_ALLOWED body', async () => {
    const detail = 'This account uses the staff console at http://localhost:3001.';
    fetchMock.mockResolvedValue(problem(403, 'CONSOLE_NOT_ALLOWED', detail));

    const result = await failureOf(signIn({ email: 'a@b.test', password: 'x' }));

    expect(result).toMatchObject({ status: 403, code: ProblemCode.ConsoleNotAllowed, detail });
  });

  it('maps a 422 body, keeping each field error', async () => {
    fetchMock.mockResolvedValue(
      problem(422, 'VALIDATION_FAILED', 'Some fields are invalid. Correct them and try again.', {
        errors: [
          { field: 'email', message: 'email must be an email' },
          { field: 'password', message: 'password should not be empty' },
        ],
      }),
    );

    const result = await failureOf(signIn({ email: 'paolo', password: 'x' }));

    expect(result).toMatchObject({ status: 422, code: ProblemCode.ValidationFailed });
    expect(result.fieldErrors).toEqual([
      { field: 'email', message: 'email must be an email' },
      { field: 'password', message: 'password should not be empty' },
    ]);
  });

  it('maps a 429 body', async () => {
    fetchMock.mockResolvedValue(problem(429, 'TOO_MANY_SIGN_IN_ATTEMPTS', 'Too many sign-in attempts. Wait a minute and try again.'));

    const result = await failureOf(signIn({ email: 'a@b.test', password: 'x' }));

    expect(result).toMatchObject({ status: 429, code: ProblemCode.TooManySignInAttempts });
  });
});
