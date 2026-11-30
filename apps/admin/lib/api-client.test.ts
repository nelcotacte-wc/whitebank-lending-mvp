import {
  API_V1_BASE_PATH,
  ProblemCode,
  SIMULATED_SERVICE_MODE_MESSAGES,
  type SimulatedServiceModeServiceName,
  problemType,
} from '@whitebank-lending-mvp/core/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cookieStore = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(cookieStore) }));

import {
  ApiProblem,
  getConsoleHome,
  getCreditPolicy,
  getSimulatedServiceModeChanges,
  getSimulatedServices,
  getUsers,
  setSimulatedServiceMode,
  signIn,
} from './api-client';

const fetchMock = vi.fn<typeof fetch>();

/** A service name the type does not allow, to check what the client does when a caller or the API gets one wrong. */
function notAServiceName(value: string): SimulatedServiceModeServiceName {
  return value as SimulatedServiceModeServiceName;
}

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
  upcoming: [{ key: 'case-list', label: 'Case list', item: 'AIM-2' }],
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

describe('the simulated service modes (simulated-service-modes: the admin console shows and switches a mode)', () => {
  const SERVICES_PATH = `http://api.test:3000${API_V1_BASE_PATH}/admin/simulated-services`;
  const CHANGE = {
    id: 'c-1',
    service: 'credit_bureau',
    fromMode: 'normal',
    toMode: 'outage',
    source: 'tenant_admin',
    changedAt: '2026-11-28T06:00:00.000Z',
    changedBy: { userId: 'u1', displayName: 'Leo Santiago', role: 'tenant_admin' },
  };
  const BUREAU = {
    service: 'credit_bureau',
    name: 'Simulated Credit Bureau',
    simulated: true,
    mode: 'outage',
    startUpMode: 'normal',
    allowedModes: ['normal', 'outage', 'timeout'],
    lastChange: CHANGE,
  };

  describe('getSimulatedServices', () => {
    it('sends a GET with the cookie token as a bearer header and returns the services', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { services: [BUREAU] }));

      await expect(getSimulatedServices()).resolves.toEqual({ services: [BUREAU] });

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe(SERVICES_PATH);
      expect(init?.method).toBe('GET');
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
      expect(init?.body).toBeUndefined();
    });

    it('refuses without calling the API when the browser has no session cookie', async () => {
      cookieStore.get.mockReturnValue(undefined);

      const result = await failureOf(getSimulatedServices());

      expect(result).toMatchObject({ status: 401, code: ProblemCode.AuthenticationRequired });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('maps a 403 ROLE_NOT_ALLOWED body, keeping the API detail', async () => {
      const detail = 'Your role (Loan officer) cannot use this. Sign in with an account that has access.';
      fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', detail));

      expect(await failureOf(getSimulatedServices())).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed, detail });
    });

    it('rejects a 200 whose service or mode is not one of the known names', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { services: [{ ...BUREAU, mode: 'melting' }] }));

      expect((await failureOf(getSimulatedServices())).code).toBe(ProblemCode.InternalError);
    });

    it('rejects a service that is not labelled simulated', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { services: [{ ...BUREAU, simulated: false }] }));

      expect((await failureOf(getSimulatedServices())).code).toBe(ProblemCode.InternalError);
    });
  });

  describe('setSimulatedServiceMode', () => {
    it('sends a PUT to the service\'s mode path with the mode as the JSON body and the bearer token', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, BUREAU));

      await expect(setSimulatedServiceMode('credit_bureau', 'outage')).resolves.toEqual(BUREAU);

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe(`${SERVICES_PATH}/credit_bureau/mode`);
      expect(init?.method).toBe('PUT');
      expect(JSON.parse(init?.body as string)).toEqual({ mode: 'outage' });
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token', 'Content-Type': 'application/json' });
    });

    it('encodes the service name so it cannot add path segments', async () => {
      fetchMock.mockResolvedValue(problem(404, 'NOT_FOUND', 'Not found.'));

      await failureOf(setSimulatedServiceMode(notAServiceName('../admin/home'), 'outage'));

      expect(fetchMock.mock.calls[0]?.[0]).toBe(`${SERVICES_PATH}/..%2Fadmin%2Fhome/mode`);
    });

    it('refuses without calling the API when the browser has no session cookie', async () => {
      cookieStore.get.mockReturnValue(undefined);

      expect(await failureOf(setSimulatedServiceMode('credit_bureau', 'outage'))).toMatchObject({ status: 401 });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('maps a 401 SESSION_INVALID body', async () => {
      fetchMock.mockResolvedValue(problem(401, 'SESSION_INVALID', 'Your session is no longer valid.'));

      expect(await failureOf(setSimulatedServiceMode('credit_bureau', 'outage'))).toMatchObject({
        status: 401,
        code: ProblemCode.SessionInvalid,
      });
    });

    it('maps a 422 body, keeping the field error', async () => {
      fetchMock.mockResolvedValue(
        problem(422, 'VALIDATION_FAILED', 'Some fields are invalid. Correct them and try again.', {
          errors: [{ field: 'mode', message: 'mode must be one of: normal, outage, timeout' }],
        }),
      );

      const result = await failureOf(setSimulatedServiceMode('credit_bureau', 'timeout_after_commit'));

      expect(result).toMatchObject({ status: 422, code: ProblemCode.ValidationFailed });
      expect(result.fieldErrors).toEqual([{ field: 'mode', message: 'mode must be one of: normal, outage, timeout' }]);
    });

    it('maps a 429 TOO_MANY_MODE_CHANGES body, with its sentence and request id (Retry-After is not needed)', async () => {
      fetchMock.mockResolvedValue(
        new Response(
          JSON.stringify({
            type: problemType(ProblemCode.TooManyModeChanges),
            title: 'Too many mode changes',
            status: 429,
            detail: SIMULATED_SERVICE_MODE_MESSAGES.tooManyChanges(42),
            instance: '/x',
            code: ProblemCode.TooManyModeChanges,
            requestId: 'req-429',
          }),
          { status: 429, headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '42' } },
        ),
      );

      const result = await failureOf(setSimulatedServiceMode('credit_bureau', 'outage'));

      expect(result).toMatchObject({
        status: 429,
        code: ProblemCode.TooManyModeChanges,
        detail: 'Too many mode changes. Wait 42 seconds before trying again.',
        requestId: 'req-429',
      });
    });

    it('maps a 404 body for an unknown service', async () => {
      fetchMock.mockResolvedValue(problem(404, 'NOT_FOUND', 'Not found.'));

      expect(await failureOf(setSimulatedServiceMode(notAServiceName('nothing'), 'outage'))).toMatchObject({ status: 404, code: ProblemCode.NotFound });
    });

    it('turns a failure to reach the API into DEPENDENCY_UNAVAILABLE', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));

      expect(await failureOf(setSimulatedServiceMode('core_banking', 'outage'))).toMatchObject({
        status: 503,
        code: ProblemCode.DependencyUnavailable,
      });
    });
  });

  describe('getSimulatedServiceModeChanges', () => {
    it('sends a GET to the mode-changes path and returns the changes from { changes } (design D4)', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { changes: [CHANGE] }));

      await expect(getSimulatedServiceModeChanges()).resolves.toEqual([CHANGE]);

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe(`${SERVICES_PATH}/mode-changes`);
      expect(init?.method).toBe('GET');
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
    });

    it('rejects a bare array, which is not the designed shape', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, [CHANGE]));

      expect((await failureOf(getSimulatedServiceModeChanges())).code).toBe(ProblemCode.InternalError);
    });

    it('accepts a start-up change that has no user', async () => {
      const startUp = { ...CHANGE, source: 'start_up', changedBy: null };
      fetchMock.mockResolvedValue(jsonResponse(200, { changes: [startUp] }));

      await expect(getSimulatedServiceModeChanges()).resolves.toEqual([startUp]);
    });

    it('rejects a change whose role is not a known role', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(200, { changes: [{ ...CHANGE, changedBy: { userId: 'u1', displayName: 'X', role: 'superuser' } }] }),
      );

      expect((await failureOf(getSimulatedServiceModeChanges())).code).toBe(ProblemCode.InternalError);
    });

    it('maps a 403 body', async () => {
      fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', 'Your role cannot use this.'));

      expect(await failureOf(getSimulatedServiceModeChanges())).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed });
    });
  });
});

describe('the read-only admin views (admin-read-only-views)', () => {
  const USERS_URL = `http://api.test:3000${API_V1_BASE_PATH}/admin/users`;
  const POLICY_URL = `http://api.test:3000${API_V1_BASE_PATH}/admin/credit-policy`;
  const USER = {
    id: 'u-2',
    displayName: 'Rina Aquino',
    email: 'rina.aquino@whitebank.test',
    role: 'approver',
    console: 'backoffice',
    isActive: true,
    authority: { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] },
  };
  const POLICY = {
    product: {
      code: 'PL', name: 'Personal loan v1', version: 1, minAmount: '20000.00', maxAmount: '500000.00', autoApprovalLimit: '300000.00',
      minTenorMonths: 6, maxTenorMonths: 36, processingFeeRate: '2.0000', gradeRates: [{ grade: 'A', monthlyRate: '1.2000' }],
    },
    ruleSet: {
      name: 'Rule set v1', version: 'v1', knockouts: [{ description: 'Age' }],
      referralTriggers: [{ description: 'DTI', threshold: '0.40' }, { description: 'Thin', threshold: null }],
      bands: { approveFromScore: 700, referFromScore: 600 }, gradeMinimumScores: [{ grade: 'A', minScore: 740 }],
    },
    scorecard: {
      name: 'Scorecard v1', version: 'v1', basePoints: 552,
      factors: [{ label: 'Income', points: [{ label: 'High', bound: null, points: 20 }, { label: 'Ratio below 0.25', bound: { kind: 'below', value: '0.25' }, points: 10 }] }],
      recommendedAmount: { incomeMultiple: '3', roundDownTo: '1000' },
    },
  };

  describe('getUsers', () => {
    it('sends a GET with the bearer token and returns the users', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [USER] }));

      await expect(getUsers()).resolves.toEqual({ users: [USER] });

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe(USERS_URL);
      expect(init?.method).toBe('GET');
      expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
    });

    it('rejects a user with a missing field', async () => {
      const missing: Record<string, unknown> = { ...USER };
      delete missing.email;
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [missing] }));

      expect((await failureOf(getUsers())).code).toBe(ProblemCode.InternalError);
    });

    it('rejects a user with an unexpected field, such as a password hash', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [{ ...USER, passwordHash: '$2b$10$abc' }] }));

      expect((await failureOf(getUsers())).code).toBe(ProblemCode.InternalError);
    });

    it('maps a 403 ROLE_NOT_ALLOWED body, keeping the API detail', async () => {
      const detail = 'Your role (Loan officer) cannot use this. Sign in with an account that has access.';
      fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', detail));

      expect(await failureOf(getUsers())).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed, detail });
    });
  });

  describe('getCreditPolicy', () => {
    it('sends a GET with the bearer token and returns the policy', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, POLICY));

      await expect(getCreditPolicy()).resolves.toEqual(POLICY);

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe(POLICY_URL);
      expect(init?.method).toBe('GET');
    });

    it('rejects a body with a missing section', async () => {
      const missing: Record<string, unknown> = { ...POLICY };
      delete missing.scorecard;
      fetchMock.mockResolvedValue(jsonResponse(200, missing));

      expect((await failureOf(getCreditPolicy())).code).toBe(ProblemCode.InternalError);
    });

    it('rejects an unexpected field and an amount that is not a decimal string', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { ...POLICY, extra: 1 }));
      expect((await failureOf(getCreditPolicy())).code).toBe(ProblemCode.InternalError);

      fetchMock.mockResolvedValueOnce(jsonResponse(200, { ...POLICY, product: { ...POLICY.product, maxAmount: 500000 } }));
      expect((await failureOf(getCreditPolicy())).code).toBe(ProblemCode.InternalError);
    });

    it('maps a 403 ROLE_NOT_ALLOWED body', async () => {
      fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', 'Not for you.'));

      expect(await failureOf(getCreditPolicy())).toMatchObject({ status: 403, detail: 'Not for you.' });
    });
  });
});
