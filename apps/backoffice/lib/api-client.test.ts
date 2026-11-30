import { API_V1_BASE_PATH, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cookieStore = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve(cookieStore) }));

import {
  acceptOffer,
  ApiProblem,
  getApplication,
  getApplicationFormOptions,
  getConsoleHome,
  decideApplication,
  getDecisionReplay,
  listApplications,
  listApplicationsPage,
  listBookingExceptions,
  prepareOffer,
  recheckApplication,
  recommendApplication,
  signIn,
  submitApplication,
} from './api-client';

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
  user: { id: 'u1', displayName: 'Paolo Tan', role: 'loan_officer' },
  console: 'backoffice',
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
  cookieStore.get.mockReturnValue({ name: 'wb_backoffice_session', value: 'jwt-token' });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('getConsoleHome', () => {
  it('sends the cookie token as a bearer header to the staff console endpoint', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, HOME));

    await expect(getConsoleHome()).resolves.toEqual(HOME);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/backoffice/home`);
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
      `http://localhost:3000${API_V1_BASE_PATH}/backoffice/home`,
      `http://api.test:3000${API_V1_BASE_PATH}/backoffice/home`,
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
    const detail = 'Your role (Tenant administrator) cannot use this. Sign in with an account that has access.';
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
    fetchMock.mockResolvedValue(jsonResponse(200, { ...HOME, user: { id: 'u1', displayName: 'Paolo Tan', role: 'superuser' } }));

    const result = await failureOf(getConsoleHome());

    expect(result.code).toBe(ProblemCode.InternalError);
  });
});

describe('signIn', () => {
  const SESSION = {
    accessToken: 'jwt-token',
    expiresAt: '2026-11-27T10:30:00.000Z',
    user: { id: 'u1', displayName: 'Paolo Tan', role: 'loan_officer' },
  };

  it('posts the credentials for the staff console and sends no bearer header', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, SESSION));

    await expect(signIn({ email: 'paolo.tan@whitebank.test', password: 'pw' })).resolves.toEqual(SESSION);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/auth/sign-in`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ email: 'paolo.tan@whitebank.test', password: 'pw', console: 'backoffice' });
    expect(init?.headers).not.toHaveProperty('Authorization');
  });

  it('maps a 401 INVALID_CREDENTIALS body', async () => {
    fetchMock.mockResolvedValue(problem(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.'));

    const result = await failureOf(signIn({ email: 'a@b.test', password: 'x' }));

    expect(result).toMatchObject({ status: 401, code: ProblemCode.InvalidCredentials, detail: 'The email or password is incorrect.' });
  });

  it('maps a 403 CONSOLE_NOT_ALLOWED body', async () => {
    const detail = 'This account uses the admin console at http://localhost:3002.';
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

// ---------------------------------------------------------------------------
// Applications (loan-applications, role-access)
// ---------------------------------------------------------------------------

const KEY = '7d4f6f0e-8c0b-4a5d-9a53-0d2f4f6a1b11'; // gitleaks:allow

const CASE_ID = '9f000000-0000-4000-8000-000000001001';
const CASE_ID_2 = '9f000000-0000-4000-8000-000000001002';
const APPLICANT_ID = '0a1b2c3d-0001-4000-8000-000000000001';

const REQUEST = {
  applicantId: APPLICANT_ID,
  amount: '189119.88',
  tenorMonths: 24,
  declaredMonthlyIncome: '60000.00',
  verifiedMonthlyIncome: '58000.00',
  consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'],
} as const;

const VERSIONS = { product: 'Personal loan v1', ruleSet: 'rules-v1', scorecard: 'scorecard-v1', engine: 'engine-v1' };

const DETAIL_BASE = {
  id: CASE_ID,
  reference: 'APP-0001',
  status: 'AUTO_APPROVED',
  version: 1,
  applicant: { id: APPLICANT_ID, displayName: 'Ana Reyes', customerReference: 'SYN-0001', ageYears: 34 },
  productLabel: 'Personal loan v1',
  amount: '189119.88',
  tenorMonths: 24,
  declaredMonthlyIncome: '60000.00',
  verifiedMonthlyIncome: '58000.00',
  consents: [
    {
      type: 'data_processing',
      textVersion: 'v1',
      channel: 'branch_assisted',
      givenAt: '2026-11-27T02:00:00.000Z',
      recordedBy: 'Paolo Tan',
    },
  ],
  decision: {
    outcome: 'AUTO_APPROVED',
    score: 712,
    grade: 'B',
    reasons: [],
    recommendedTerms: { amount: '189119.88', tenorMonths: 24, note: null },
    inputs: {
      amount: '189119.88',
      tenorMonths: 24,
      declaredMonthlyIncome: '60000.00',
      verifiedMonthlyIncome: '58000.00',
      employmentType: 'employed',
      ageYears: 34,
      decisionDate: '2026-11-27',
    },
    services: [
      {
        service: 'credit_bureau',
        serviceName: 'Credit bureau',
        simulated: true,
        provider: 'Simulated bureau',
        availability: 'available',
        cause: null,
        reference: 'SIM-1',
        details: { fileDepth: 'thick', tradeLines: 6 },
        at: '2026-11-27T02:00:01.000Z',
      },
    ],
    derived: { debtToIncome: '0.21', incomeVariance: '0.03' },
    rules: [{ id: 'age', kind: 'knockout', result: 'pass', value: '34', threshold: '21-65' }],
    scoreBreakdown: { lines: [{ key: 'history', label: 'Credit history', detail: '7 years', points: 80 }], total: 712 },
    versions: VERSIONS,
    recordedAt: '2026-11-27T02:00:02.000Z',
  },
  history: [
    {
      sequence: 1,
      occurredAt: '2026-11-27T02:00:02.000Z',
      actor: { kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' },
      fromStatus: null,
      toStatus: 'AUTO_APPROVED',
      reason: 'Automated decision',
      changes: { before: {}, after: { status: 'AUTO_APPROVED' } },
    },
  ],
  createdAt: '2026-11-27T02:00:00.000Z',
  recommendations: [],
  approverDecisions: [],
  viewerAuthority: null,
  pricing: null,
  offer: null,
  acceptance: null,
  booking: null,
  loanAccount: null,
  disbursement: null,
  recordsAgree: null,
  actions: { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] },
};

/** The case's only decision record is the automated one, so its current decision is that record (AIM-27). */
const DETAIL = {
  ...DETAIL_BASE,
  currentDecision: {
    ...DETAIL_BASE.decision,
    id: '7e000000-0000-4000-8000-000000002001',
    kind: 'automated',
    sequence: 1,
    supersedesId: null,
    recheckedService: null,
    requestedBy: null,
  },
  decisionRecords: [],
};

const SUMMARY = {
  id: CASE_ID,
  reference: 'APP-0001',
  applicantName: 'Ana Reyes',
  customerReference: 'SYN-0001',
  amount: '189119.88',
  tenorMonths: 24,
  status: 'REFERRED',
  grade: null,
  firstReason: 'Thin credit bureau file: 1 trade line.',
  createdAt: '2026-11-27T02:00:00.000Z',
};

const SNAPSHOT = {
  outcome: 'AUTO_APPROVED',
  score: 712,
  grade: 'B',
  reasonCodes: [],
  recommendedAmount: '189119.88',
  recommendedTenorMonths: 24,
};

describe('submitApplication', () => {
  it('sends the key and body with the bearer token, and reports a new case on 201', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, DETAIL));

    const result = await submitApplication({ ...REQUEST }, KEY);

    expect(result).toEqual({ detail: DETAIL, replayed: false });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token', 'Idempotency-Key': KEY });
    expect(JSON.parse(init?.body as string)).toEqual(REQUEST);
  });

  it('keeps the amount as the exact decimal string the API sent', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, DETAIL));

    const { detail } = await submitApplication({ ...REQUEST }, KEY);

    expect(detail.amount).toBe('189119.88');
    expect(detail.decision.inputs.verifiedMonthlyIncome).toBe('58000.00');
  });

  it('reports a replay on a 200 with Idempotent-Replayed: true', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(DETAIL), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Idempotent-Replayed': 'true' },
      }),
    );

    await expect(submitApplication({ ...REQUEST }, KEY)).resolves.toEqual({ detail: DETAIL, replayed: true });
  });

  it('maps a 422 body, keeping each field error', async () => {
    fetchMock.mockResolvedValue(
      problem(422, 'VALIDATION_FAILED', 'Some fields are invalid. Correct them and try again.', {
        errors: [
          { field: 'amount', message: 'Amount must be between 10000.00 and 500000.00.' },
          { field: 'consents', message: 'All three consents are required.' },
        ],
      }),
    );

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result).toMatchObject({ status: 422, code: ProblemCode.ValidationFailed });
    expect(result.fieldErrors).toEqual([
      { field: 'amount', message: 'Amount must be between 10000.00 and 500000.00.' },
      { field: 'consents', message: 'All three consents are required.' },
    ]);
    expect(result.openApplicationId).toBeUndefined();
  });

  it('carries openApplicationId from a 409 duplicate problem', async () => {
    const detail = 'Ana Reyes already has an open application (APP-0007). Open it instead.';
    fetchMock.mockResolvedValue(problem(409, 'DUPLICATE_OPEN_APPLICATION', detail, { openApplicationId: CASE_ID_2 }));

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result).toMatchObject({
      status: 409,
      code: ProblemCode.DuplicateOpenApplication,
      detail,
      openApplicationId: CASE_ID_2,
    });
  });

  it('maps a 403 ROLE_NOT_ALLOWED body', async () => {
    const detail = 'Your role (Approver) cannot use this. Sign in with an account that has access.';
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', detail));

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed, detail });
  });

  it('refuses without calling the API when there is no session cookie', async () => {
    cookieStore.get.mockReturnValue(undefined);

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result).toMatchObject({ status: 401, code: ProblemCode.AuthenticationRequired });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a 201 whose body does not match the contract', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { ...DETAIL, status: 'SOMETHING_ELSE' }));

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result.code).toBe(ProblemCode.InternalError);
  });

  it.each([
    ['case id', { ...DETAIL, id: 'c1' }],
    ['applicant id', { ...DETAIL, applicant: { ...DETAIL.applicant, id: 'a1' } }],
  ])('rejects a 201 whose %s is not a UUID', async (_name, body) => {
    fetchMock.mockResolvedValue(jsonResponse(201, body));

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('rejects a 409 whose openApplicationId is not a UUID rather than linking to it', async () => {
    const detail = 'Ana Reyes already has an open application (APP-0007). Open it instead.';
    fetchMock.mockResolvedValue(problem(409, 'DUPLICATE_OPEN_APPLICATION', detail, { openApplicationId: '../admin' }));

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result.code).toBe(ProblemCode.InternalError);
    expect(result.openApplicationId).toBeUndefined();
  });

  it('turns a failure to reach the API into DEPENDENCY_UNAVAILABLE', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    const result = await failureOf(submitApplication({ ...REQUEST }, KEY));

    expect(result).toMatchObject({ status: 503, code: ProblemCode.DependencyUnavailable });
  });
});

describe('getApplicationFormOptions', () => {
  const OPTIONS = {
    applicants: [{ id: APPLICANT_ID, displayName: 'Ana Reyes', customerReference: 'SYN-0001' }],
    product: {
      code: 'personal_loan',
      name: 'Personal loan',
      version: 1,
      label: 'Personal loan v1',
      minAmount: '10000.00',
      maxAmount: '500000.00',
      minTenorMonths: 6,
      maxTenorMonths: 36,
    },
  };

  it('gets the options with the bearer token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, OPTIONS));

    await expect(getApplicationFormOptions()).resolves.toEqual(OPTIONS);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/form-options`);
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
  });

  it('rejects an applicant id that is not a UUID', async () => {
    const applicants = [{ ...OPTIONS.applicants[0], id: 'a1' }];
    fetchMock.mockResolvedValue(jsonResponse(200, { ...OPTIONS, applicants }));

    const result = await failureOf(getApplicationFormOptions());

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('maps a 403 for a role that cannot capture applications', async () => {
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', 'Your role (Approver) cannot use this.'));

    const result = await failureOf(getApplicationFormOptions());

    expect(result).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed });
  });
});

describe('listApplications', () => {
  it('returns the summaries in the order the API sent them', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [SUMMARY, { ...SUMMARY, id: CASE_ID_2, grade: 'C', firstReason: null }]));

    const result = await listApplications();

    expect(result.map((row) => row.id)).toEqual([CASE_ID, CASE_ID_2]);
    expect(result[0]?.amount).toBe('189119.88');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications`);
  });

  it('rejects a list holding a case id that is not a UUID', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [SUMMARY, { ...SUMMARY, id: 'c2' }]));

    const result = await failureOf(listApplications());

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('returns an empty list for a role with no cases yet', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, []));

    await expect(listApplications()).resolves.toEqual([]);
  });

  it('maps a 403 body', async () => {
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', 'Your role (Tenant administrator) cannot use this.'));

    const result = await failureOf(listApplications());

    expect(result).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed });
  });
});

describe('getApplication', () => {
  it('gets the case by id and returns the decision with its simulated service results', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, DETAIL));

    const result = await getApplication(CASE_ID);

    expect(result.decision.services[0]).toMatchObject({ simulated: true, serviceName: 'Credit bureau' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/${CASE_ID}`);
  });

  it('accepts a decision that was not scored', async () => {
    const decision = { ...DETAIL.decision, score: null, grade: null, scoreBreakdown: null, recommendedTerms: null };
    fetchMock.mockResolvedValue(jsonResponse(200, { ...DETAIL, decision }));

    const result = await getApplication(CASE_ID);

    expect(result.decision.score).toBeNull();
    expect(result.decision.scoreBreakdown).toBeNull();
  });

  it.each([
    ['case id', { ...DETAIL, id: 'c1' }],
    ['applicant id', { ...DETAIL, applicant: { ...DETAIL.applicant, id: 'a1' } }],
  ])('rejects a case whose %s is not a UUID', async (_name, body) => {
    fetchMock.mockResolvedValue(jsonResponse(200, body));

    const result = await failureOf(getApplication(CASE_ID));

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('encodes the id so it cannot change the path', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, DETAIL));

    await getApplication('../admin/home');

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/..%2Fadmin%2Fhome`);
  });

  it('maps a 403 for a case outside the role view, keeping the detail', async () => {
    const detail = "Your role (Approver) can't open this case at its current stage.";
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', detail));

    const result = await failureOf(getApplication(CASE_ID));

    expect(result).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed, detail });
  });

  it('maps a 404 body', async () => {
    fetchMock.mockResolvedValue(problem(404, 'NOT_FOUND', 'That case does not exist.'));

    const result = await failureOf(getApplication('missing'));

    expect(result).toMatchObject({ status: 404, code: ProblemCode.NotFound });
  });
});

describe('getDecisionReplay', () => {
  const MATCH = {
    matches: true,
    engineVersion: 'engine-v1',
    versions: VERSIONS,
    stored: SNAPSHOT,
    replayed: SNAPSHOT,
    cannotReplayReason: null,
    differences: [],
  };

  it('gets the replay result for the case', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, MATCH));

    await expect(getDecisionReplay(CASE_ID)).resolves.toEqual(MATCH);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/${CASE_ID}/decision-record/replay`);
  });

  it('accepts a record that cannot be replayed, with no replayed snapshot', async () => {
    const body = {
      ...MATCH,
      matches: false,
      replayed: null,
      cannotReplayReason: 'Engine version engine-v0 is not one this build can replay.',
    };
    fetchMock.mockResolvedValue(jsonResponse(200, body));

    const result = await getDecisionReplay(CASE_ID);

    expect(result.matches).toBe(false);
    expect(result.replayed).toBeNull();
  });

  it('keeps each difference between the stored and replayed record', async () => {
    const body = {
      ...MATCH,
      matches: false,
      replayed: { ...SNAPSHOT, outcome: 'REFERRED' },
      differences: [{ field: 'outcome', stored: 'AUTO_APPROVED', replayed: 'REFERRED' }],
    };
    fetchMock.mockResolvedValue(jsonResponse(200, body));

    const result = await getDecisionReplay(CASE_ID);

    expect(result.differences).toEqual([{ field: 'outcome', stored: 'AUTO_APPROVED', replayed: 'REFERRED' }]);
  });

  it('maps a 403 body', async () => {
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', "Your role (Approver) can't open this case at its current stage."));

    const result = await failureOf(getDecisionReplay(CASE_ID));

    expect(result).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed });
  });
});

const REVIEWED = {
  ...DETAIL,
  status: 'RECOMMENDED',
  version: 4,
  recommendations: [
    {
      id: '7e000000-0000-4000-8000-000000003001',
      sequence: 1,
      decision: 'counter_offer',
      amount: '120000.00',
      tenorMonths: 36,
      matchesAutomated: false,
      reasonCode: 'RVW_AFFORDABILITY',
      reasonText: "Affordability: a lower instalment fits the applicant's income.",
      note: 'Lower instalment fits his take-home pay.',
      recommender: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      createdAt: '2026-11-27T03:00:00.000Z',
    },
  ],
  viewerAuthority: { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null },
  actions: { recommend: false, decide: true, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] },
};

describe('getApplication with the review fields', () => {
  it('keeps the recommendations, the viewer authority and the actions', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, REVIEWED));

    const result = await getApplication(CASE_ID);

    expect(result.recommendations?.[0]).toMatchObject({ decision: 'counter_offer', amount: '120000.00', tenorMonths: 36 });
    expect(result.viewerAuthority).toEqual({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null });
    expect(result.actions).toEqual({ recommend: false, decide: true, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] });
  });

  it('rejects a recommendation with an unknown reason code', async () => {
    const [first] = REVIEWED.recommendations;
    fetchMock.mockResolvedValue(
      jsonResponse(200, { ...REVIEWED, recommendations: [{ ...first, reasonCode: 'RVW_GUT_FEEL' }] }),
    );

    const result = await failureOf(getApplication(CASE_ID));

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });
});

describe('getApplication with the pricing', () => {
  const PRICING = { monthlyAddOnRatePercent: '1.6000', processingFeeRatePercent: '2.0000' };

  it('keeps the rates of the grade as the decimal strings the API sent', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...REVIEWED, pricing: PRICING }));

    const result = await getApplication(CASE_ID);

    expect(result.pricing).toEqual(PRICING);
  });

  it('reads a null pricing as null', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...REVIEWED, pricing: null }));

    expect((await getApplication(CASE_ID)).pricing).toBeNull();
  });

  it('treats an absent pricing as null', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, REVIEWED));

    expect((await getApplication(CASE_ID)).pricing).toBeNull();
  });

  it('rejects a rate that is not a decimal string', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { ...REVIEWED, pricing: { monthlyAddOnRatePercent: 1.6, processingFeeRatePercent: '2.0000' } }),
    );

    const result = await failureOf(getApplication(CASE_ID));

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });
});

describe('recommendApplication', () => {
  const BODY = { version: 3, decision: 'counter_offer', amount: '120000.00', tenorMonths: 36, reasonCode: 'RVW_AFFORDABILITY', note: 'Lower instalment.' } as const;
  const KEY = '33333333-3333-4333-8333-333333333333';

  it('posts the body with the bearer token and the idempotency key, and returns the case', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { case: REVIEWED }));

    const result = await recommendApplication(CASE_ID, BODY, KEY);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/${CASE_ID}/recommendation`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token', 'Idempotency-Key': KEY });
    expect(JSON.parse(init?.body as string)).toEqual(BODY);
    expect(result.status).toBe('RECOMMENDED');
  });

  it('maps a 422 with its field errors', async () => {
    fetchMock.mockResolvedValue(
      problem(422, 'VALIDATION_FAILED', 'The request has invalid input', {
        errors: [{ field: 'reasonCode', message: 'Choose a reason.' }],
      }),
    );

    const result = await failureOf(recommendApplication(CASE_ID, BODY, KEY));

    expect(result).toMatchObject({ status: 422, code: ProblemCode.ValidationFailed });
    expect(result.fieldErrors).toEqual([{ field: 'reasonCode', message: 'Choose a reason.' }]);
  });

  it('maps a 409 NOT_APPROVABLE keeping the detail', async () => {
    fetchMock.mockResolvedValue(problem(409, 'NOT_APPROVABLE', "This case can't be approved."));

    const result = await failureOf(recommendApplication(CASE_ID, BODY, KEY));

    expect(result).toMatchObject({ status: 409, code: ProblemCode.NotApprovable, detail: "This case can't be approved." });
  });
});

describe('recheckApplication', () => {
  const BODY = { service: 'credit_bureau', version: 3 } as const;
  const KEY = '55555555-5555-4555-8555-555555555555';

  it('posts the service and version with the bearer token and the idempotency key, and returns the case', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { case: { ...DETAIL, status: 'REFERRED' } }));

    const result = await recheckApplication(CASE_ID, BODY, KEY);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/${CASE_ID}/recheck`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token', 'Idempotency-Key': KEY });
    expect(JSON.parse(init?.body as string)).toEqual(BODY);
    expect(result.status).toBe('REFERRED');
    expect(result.currentDecision.kind).toBe('automated');
  });

  it.each([
    [409, 'RECHECK_NOT_AVAILABLE', ProblemCode.RecheckNotAvailable],
    [409, 'CONCURRENT_UPDATE', ProblemCode.ConcurrentUpdate],
    [409, 'IDEMPOTENCY_KEY_REUSED', ProblemCode.IdempotencyKeyReused],
  ])('maps a %i %s refusal keeping its detail', async (status, code, expected) => {
    fetchMock.mockResolvedValue(problem(status, code, 'Refused.'));

    const result = await failureOf(recheckApplication(CASE_ID, BODY, KEY));

    expect(result).toMatchObject({ status, code: expected, detail: 'Refused.' });
  });

  it('maps a 503 with the API detail and the request id', async () => {
    const detail = 'Credit bureau (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back.';
    fetchMock.mockResolvedValue(problem(503, 'DEPENDENCY_UNAVAILABLE', detail));

    const result = await failureOf(recheckApplication(CASE_ID, BODY, KEY));

    expect(result).toMatchObject({ status: 503, code: ProblemCode.DependencyUnavailable, detail, requestId: 'req-1' });
  });

  it('maps a 422 with its field errors', async () => {
    fetchMock.mockResolvedValue(
      problem(422, 'VALIDATION_FAILED', 'The request has invalid input', {
        errors: [{ field: 'service', message: 'Choose the credit bureau or KYC/AML.' }],
      }),
    );

    const result = await failureOf(recheckApplication(CASE_ID, BODY, KEY));

    expect(result).toMatchObject({ status: 422, code: ProblemCode.ValidationFailed });
    expect(result.fieldErrors).toEqual([{ field: 'service', message: 'Choose the credit bureau or KYC/AML.' }]);
  });
});

describe('decideApplication', () => {
  const KEY = '44444444-4444-4444-8444-444444444444';

  it('posts the decision to the approval-decision endpoint and returns the case', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { case: { ...REVIEWED, status: 'APPROVED' } }));

    const result = await decideApplication(CASE_ID, { version: 4, decision: 'approve' }, KEY);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/${CASE_ID}/approval-decision`);
    expect(init?.headers).toMatchObject({ 'Idempotency-Key': KEY });
    expect(JSON.parse(init?.body as string)).toEqual({ version: 4, decision: 'approve' });
    expect(result.status).toBe('APPROVED');
  });

  it.each([
    [409, 'CONCURRENT_UPDATE', ProblemCode.ConcurrentUpdate],
    [403, 'AUTHORITY_EXCEEDED', ProblemCode.AuthorityExceeded],
    [403, 'SELF_APPROVAL_NOT_ALLOWED', ProblemCode.SelfApprovalNotAllowed],
  ])('maps a %i %s refusal', async (status, code, expected) => {
    fetchMock.mockResolvedValue(problem(status, code, 'Refused.'));

    const result = await failureOf(decideApplication(CASE_ID, { version: 4, decision: 'approve' }, KEY));

    expect(result).toMatchObject({ status, code: expected, detail: 'Refused.' });
  });
});

const OFFER = {
  id: '5e000000-0000-4000-8000-000000004002',
  basis: 'approved_terms',
  amount: '120000.00',
  tenorMonths: 36,
  grade: 'C',
  monthlyAddOnRatePercent: '1.6000',
  processingFeeRatePercent: '2.0000',
  interest: '69120.00',
  totalOfPayments: '189120.00',
  processingFee: '2400.00',
  netProceeds: '117600.00',
  regularInstalment: '5253.33',
  finalInstalment: '5253.45',
  instalmentCount: 36,
  valueDate: '2026-11-28',
  maturityDate: '2029-11-28',
  schedule: [
    { instalmentNumber: 1, dueDate: '2026-12-28', instalment: '5253.33', principalPart: '3333.33', interestPart: '1920.00' },
  ],
  quoteProvider: 'Simulated core banking',
  quoteReference: 'SIM-QT-fedcba9876543210',
  simulated: true,
  preparedBy: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
  preparedAt: '2026-11-28T03:05:00.000Z',
  differenceFromRequest: null,
};

const ACCEPTANCE = {
  id: '5e000000-0000-4000-8000-000000005002',
  offerId: OFFER.id,
  acceptedByName: 'Joel Reyes',
  recordedBy: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
  signatureReference: 'SIM-ES-0123456789AB',
  signatureProvider: 'Simulated e-signature',
  simulated: true,
  signedAt: '2026-11-28T04:00:00.000Z',
};

const OFFERED = {
  ...DETAIL,
  status: 'APPROVED',
  offer: OFFER,
  actions: { recommend: false, decide: false, prepareOffer: false, acceptOffer: true, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] },
};

describe('getApplication with the offer and acceptance', () => {
  it('keeps every figure of the offer as the decimal string the API sent', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, OFFERED));

    const { offer, actions } = await getApplication(CASE_ID);

    expect(offer).toMatchObject({
      amount: '120000.00',
      interest: '69120.00',
      totalOfPayments: '189120.00',
      processingFee: '2400.00',
      netProceeds: '117600.00',
      regularInstalment: '5253.33',
      finalInstalment: '5253.45',
      monthlyAddOnRatePercent: '1.6000',
      quoteReference: 'SIM-QT-fedcba9876543210',
    });
    expect(actions.acceptOffer).toBe(true);
  });

  it('keeps the acceptance with its signature reference', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...OFFERED, status: 'OFFER_ACCEPTED', acceptance: ACCEPTANCE }));

    const { acceptance } = await getApplication(CASE_ID);

    expect(acceptance).toMatchObject({ acceptedByName: 'Joel Reyes', signatureReference: 'SIM-ES-0123456789AB', simulated: true });
  });

  it('reads an absent offer and acceptance as null', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, DETAIL));

    const result = await getApplication(CASE_ID);

    expect(result.offer).toBeNull();
    expect(result.acceptance).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['a missing net proceeds', { netProceeds: undefined }],
    ['a net proceeds that is a number', { netProceeds: 117600 }],
    ['a net proceeds that is not a decimal', { netProceeds: '117,600.00' }],
  ])('rejects an offer with %s', async (_name, change) => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...OFFERED, offer: { ...OFFER, ...change } }));

    expect(await failureOf(getApplication(CASE_ID))).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('rejects an offer whose amount is a number', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...OFFERED, offer: { ...OFFER, totalOfPayments: 189120 } }));

    const result = await failureOf(getApplication(CASE_ID));

    expect(result).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });
});

describe('prepareOffer', () => {
  it('posts with the bearer token and no body, and reports a new offer on 201', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, OFFER));

    const result = await prepareOffer(CASE_ID);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/${CASE_ID}/offer`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
    expect(init?.body).toBeUndefined();
    expect(result.existing).toBe(false);
    expect(result.offer.totalOfPayments).toBe('189120.00');
  });

  it('reports the stored offer on 200', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, OFFER));

    expect((await prepareOffer(CASE_ID)).existing).toBe(true);
  });

  it('keeps the detail of a 503 core banking outage', async () => {
    const detail = 'Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly.';
    fetchMock.mockResolvedValue(problem(503, 'DEPENDENCY_UNAVAILABLE', detail));

    const result = await failureOf(prepareOffer(CASE_ID));

    expect(result).toMatchObject({ status: 503, code: ProblemCode.DependencyUnavailable, detail, requestId: 'req-1' });
  });

  it('maps a 409 OFFER_NOT_AVAILABLE', async () => {
    fetchMock.mockResolvedValue(problem(409, 'OFFER_NOT_AVAILABLE', 'An offer can be prepared only for an approved or auto-approved case.'));

    const result = await failureOf(prepareOffer(CASE_ID));

    expect(result).toMatchObject({ status: 409, code: ProblemCode.OfferNotAvailable });
  });
});

describe('acceptOffer', () => {
  const BODY = { version: 5, borrowerAccepted: true } as const;
  const KEY = '33333333-3333-4333-8333-333333333333';

  it('posts the version and the statement with the key, and returns the case', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { case: { ...OFFERED, status: 'OFFER_ACCEPTED', acceptance: ACCEPTANCE } }),
    );

    const result = await acceptOffer(CASE_ID, BODY, KEY);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications/${CASE_ID}/offer-acceptance`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token', 'Idempotency-Key': KEY });
    expect(JSON.parse(init?.body as string)).toEqual(BODY);
    expect(result.status).toBe('OFFER_ACCEPTED');
    expect(result.acceptance?.signatureReference).toBe('SIM-ES-0123456789AB');
  });

  it('keeps the detail of a 503 e-signature outage', async () => {
    const detail = 'E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly.';
    fetchMock.mockResolvedValue(problem(503, 'DEPENDENCY_UNAVAILABLE', detail));

    const result = await failureOf(acceptOffer(CASE_ID, BODY, KEY));

    expect(result).toMatchObject({ status: 503, code: ProblemCode.DependencyUnavailable, detail });
  });

  it('maps a 422 with the field error for the statement', async () => {
    fetchMock.mockResolvedValue(
      problem(422, 'VALIDATION_FAILED', 'The request has invalid input', {
        errors: [{ field: 'borrowerAccepted', message: 'Confirm that the borrower accepted the offer.' }],
      }),
    );

    const result = await failureOf(acceptOffer(CASE_ID, BODY, KEY));

    expect(result.fieldErrors).toEqual([{ field: 'borrowerAccepted', message: 'Confirm that the borrower accepted the offer.' }]);
  });
});

// ---------------------------------------------------------------------------
// Booking, loan account, disbursement, records agree and the booking exceptions list (AIM-7, AIM-8)
// ---------------------------------------------------------------------------

const MAKER = { displayName: 'Marco Bautista', roleLabel: 'Loan operations' };
const CHECKER = { displayName: 'Ella Reyes', roleLabel: 'Loan operations supervisor' };

const ATTEMPT = {
  sequence: 1,
  kind: 'book',
  requestKind: 'check',
  outcome: 'unavailable',
  unavailableCause: 'timeout',
  rejectionCode: null,
  mismatchFields: [],
  accountNumber: null,
  netAmount: null,
  processingFee: null,
  disbursementReference: null,
  disbursedAmount: null,
  resultingStatus: 'BOOKING_FAILED',
  resultingVersion: 7,
  triggeredBy: CHECKER,
  createdAt: '2026-11-28T03:00:00.000Z',
};

const BOOKING = {
  id: '5b000000-0000-4000-8000-000000000001',
  maker: MAKER,
  checker: CHECKER,
  destinationAccount: '100200300401',
  createdAt: '2026-11-28T02:00:00.000Z',
  checkedAt: '2026-11-28T03:00:00.000Z',
  attempts: [ATTEMPT],
  viewerIsMaker: false,
  netProceeds: '147000.00',
  processingFee: '3000.00',
};

const SCHEDULE_LINE = {
  instalmentNumber: 1,
  dueDate: '2026-12-28',
  instalment: '8050.00',
  principalPart: '6250.00',
  interestPart: '1800.00',
};

const LOAN_ACCOUNT_AVAILABLE = {
  status: 'available',
  account: {
    accountNumber: 'SIM-LA-000123',
    principal: '150000.00',
    tenorMonths: 24,
    monthlyAddOnRatePercent: '1.2000',
    processingFeeRatePercent: '2.0000',
    interest: '43200.00',
    totalOfPayments: '193200.00',
    processingFee: '3000.00',
    valueDate: '2026-11-28',
    maturityDate: '2028-11-28',
    schedule: [SCHEDULE_LINE],
    provider: 'Simulated core banking',
    simulated: true,
  },
};

const LOAN_ACCOUNT_UNAVAILABLE = { status: 'unavailable', cause: 'outage', accountNumber: 'SIM-LA-000123' };

const DISBURSEMENT = {
  reference: 'SIM-DB-000456',
  accountNumber: 'SIM-LA-000123',
  netAmount: '147000.00',
  processingFeeDeducted: '3000.00',
  destinationAccount: '100200300401',
  disbursedAt: '2026-11-28T03:00:05.000Z',
  provider: 'Simulated disbursement',
  simulated: true,
};

const AGREES = { agrees: true, differingFields: [], text: 'Agrees' };
const RECORDS_AGREE = { decisionAndOffer: AGREES, offerAndLoanAccount: AGREES, payoutAndLoanAccount: AGREES };

const BOOKED = {
  ...DETAIL,
  status: 'DISBURSED',
  booking: BOOKING,
  loanAccount: LOAN_ACCOUNT_AVAILABLE,
  disbursement: DISBURSEMENT,
  recordsAgree: RECORDS_AGREE,
};

describe('getApplication with the booking, loan account, disbursement and records agree', () => {
  it('keeps each of them with its amounts as the decimal strings the API sent', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, BOOKED));

    const result = await getApplication(CASE_ID);

    expect(result.booking?.attempts[0]).toMatchObject({ kind: 'book', outcome: 'unavailable', unavailableCause: 'timeout' });
    expect(result.loanAccount).toEqual(LOAN_ACCOUNT_AVAILABLE);
    expect(result.disbursement?.netAmount).toBe('147000.00');
    expect(result.recordsAgree).toEqual(RECORDS_AGREE);
  });

  it('accepts a loan account that could not be read, with its cause and the booked account number', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { ...BOOKED, loanAccount: LOAN_ACCOUNT_UNAVAILABLE, recordsAgree: { ...RECORDS_AGREE, offerAndLoanAccount: null } }),
    );

    const result = await getApplication(CASE_ID);

    expect(result.loanAccount).toEqual(LOAN_ACCOUNT_UNAVAILABLE);
    expect(result.recordsAgree?.offerAndLoanAccount).toBeNull();
  });

  it('accepts a loan account the core holds no record of (not_found), with the booked account number', async () => {
    const notFound = { status: 'unavailable', cause: 'not_found', accountNumber: 'SIM-LA-100001' };
    fetchMock.mockResolvedValue(jsonResponse(200, { ...BOOKED, loanAccount: notFound, recordsAgree: { ...RECORDS_AGREE, offerAndLoanAccount: null } }));

    expect((await getApplication(CASE_ID)).loanAccount).toEqual(notFound);
  });

  it('accepts a rejected attempt with no unavailable cause', async () => {
    const rejected = { ...ATTEMPT, outcome: 'rejected', unavailableCause: null, rejectionCode: 'ALREADY_BOOKED' };
    fetchMock.mockResolvedValue(jsonResponse(200, { ...BOOKED, booking: { ...BOOKING, attempts: [rejected] } }));

    expect((await getApplication(CASE_ID)).booking?.attempts[0]).toMatchObject({ outcome: 'rejected', unavailableCause: null });
  });

  it('accepts a comparison that differs in a figure and in one schedule line part', async () => {
    const differs = {
      agrees: false,
      differingFields: ['interest', 'schedule.36.principalPart'],
      text: 'Differs: interest, instalment 36, principal part',
    };
    fetchMock.mockResolvedValue(jsonResponse(200, { ...BOOKED, recordsAgree: { ...RECORDS_AGREE, offerAndLoanAccount: differs } }));

    expect((await getApplication(CASE_ID)).recordsAgree?.offerAndLoanAccount).toEqual(differs);
  });

  it.each<[string, Record<string, unknown>]>([
    ['a booking id that is not a UUID', { booking: { ...BOOKING, id: 'b1' } }],
    ['a booking maker with no role label', { booking: { ...BOOKING, maker: { displayName: 'Marco Bautista' } } }],
    ['a booking created time that is not an instant', { booking: { ...BOOKING, createdAt: 'yesterday' } }],
    ['a booking attempts list that is not a list', { booking: { ...BOOKING, attempts: 'none' } }],
    ['a booking with no viewerIsMaker', { booking: { ...BOOKING, viewerIsMaker: undefined } }],
    ['a booking viewerIsMaker that is a string', { booking: { ...BOOKING, viewerIsMaker: 'true' } }],
    ['a booking with no net proceeds', { booking: { ...BOOKING, netProceeds: undefined } }],
    ['a booking net proceeds that is a number', { booking: { ...BOOKING, netProceeds: 147000 } }],
    ['a booking net proceeds that is not a decimal', { booking: { ...BOOKING, netProceeds: '147,000.00' } }],
    ['a booking with no processing fee', { booking: { ...BOOKING, processingFee: undefined } }],
    ['a booking processing fee that is a number', { booking: { ...BOOKING, processingFee: 3000 } }],
    ['a booking processing fee that is not a decimal', { booking: { ...BOOKING, processingFee: 'free' } }],
    ['an attempt kind that is not book or disburse', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, kind: 'void' }] } }],
    ['an attempt outcome that is unknown', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, outcome: 'maybe' }] } }],
    ['an attempt unavailable cause that is unknown', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, unavailableCause: 'slow' }] } }],
    ['an unavailable attempt with no cause', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, outcome: 'unavailable', unavailableCause: null }] } }],
    ['an attempt net amount that is a number', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, netAmount: 147000 }] } }],
    ['an attempt mismatch field that is not a known figure', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, mismatchFields: ['colour'] }] } }],
    ['an attempt mismatch field on schedule line 0', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, mismatchFields: ['schedule.0.instalment'] }] } }],
    ['an attempt resulting status that is unknown', { booking: { ...BOOKING, attempts: [{ ...ATTEMPT, resultingStatus: 'LOST' }] } }],
  ])('rejects %s', async (_name, change) => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...BOOKED, ...change }));

    expect(await failureOf(getApplication(CASE_ID))).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it.each<[string, unknown]>([
    ['a status that is neither available nor unavailable', { ...LOAN_ACCOUNT_UNAVAILABLE, status: 'pending' }],
    ['an unavailable account with an unknown cause', { ...LOAN_ACCOUNT_UNAVAILABLE, cause: 'slow' }],
    ['an unavailable account with no account number', { status: 'unavailable', cause: 'outage' }],
    ['an available account with no account', { status: 'available' }],
    ['an account principal that is a number', { ...LOAN_ACCOUNT_AVAILABLE, account: { ...LOAN_ACCOUNT_AVAILABLE.account, principal: 150000 } }],
    ['an account rate that is not a decimal string', { ...LOAN_ACCOUNT_AVAILABLE, account: { ...LOAN_ACCOUNT_AVAILABLE.account, monthlyAddOnRatePercent: '1.2%' } }],
    ['an account value date that is not a date', { ...LOAN_ACCOUNT_AVAILABLE, account: { ...LOAN_ACCOUNT_AVAILABLE.account, valueDate: '28/11/2026' } }],
    ['an account tenor that is not a whole number', { ...LOAN_ACCOUNT_AVAILABLE, account: { ...LOAN_ACCOUNT_AVAILABLE.account, tenorMonths: 24.5 } }],
    ['a schedule line whose instalment is a number', { ...LOAN_ACCOUNT_AVAILABLE, account: { ...LOAN_ACCOUNT_AVAILABLE.account, schedule: [{ ...SCHEDULE_LINE, instalment: 8050 }] } }],
    ['a schedule line with no due date', { ...LOAN_ACCOUNT_AVAILABLE, account: { ...LOAN_ACCOUNT_AVAILABLE.account, schedule: [{ ...SCHEDULE_LINE, dueDate: undefined }] } }],
    ['an account that is not marked simulated', { ...LOAN_ACCOUNT_AVAILABLE, account: { ...LOAN_ACCOUNT_AVAILABLE.account, simulated: false } }],
  ])('rejects a loan account with %s', async (_name, loanAccount) => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...BOOKED, loanAccount }));

    expect(await failureOf(getApplication(CASE_ID))).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it.each<[string, Record<string, unknown>]>([
    ['a net amount that is a number', { netAmount: 147000 }],
    ['a fee deducted that is not a decimal string', { processingFeeDeducted: 'three thousand' }],
    ['a missing reference', { reference: undefined }],
    ['a destination that is a number', { destinationAccount: 100200300401 }],
    ['a time that is not an instant', { disbursedAt: 'noon' }],
    ['a payout that is not marked simulated', { simulated: false }],
  ])('rejects a disbursement with %s', async (_name, change) => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...BOOKED, disbursement: { ...DISBURSEMENT, ...change } }));

    expect(await failureOf(getApplication(CASE_ID))).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it.each<[string, unknown]>([
    ['a missing decision comparison', { offerAndLoanAccount: AGREES, payoutAndLoanAccount: AGREES }],
    ['a comparison whose agrees is a string', { ...RECORDS_AGREE, decisionAndOffer: { ...AGREES, agrees: 'yes' } }],
    ['a comparison with an unknown differing field', { ...RECORDS_AGREE, payoutAndLoanAccount: { agrees: false, differingFields: ['mood'], text: 'Differs: mood' } }],
    ['a comparison with no text', { ...RECORDS_AGREE, offerAndLoanAccount: { agrees: true, differingFields: [] } }],
    ['a comparison that is a string', { ...RECORDS_AGREE, offerAndLoanAccount: 'Agrees' }],
  ])('rejects records agree with %s', async (_name, recordsAgree) => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ...BOOKED, recordsAgree }));

    expect(await failureOf(getApplication(CASE_ID))).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });
});

describe('listBookingExceptions', () => {
  const FAILED_ROW = {
    ...SUMMARY,
    status: 'BOOKING_FAILED',
    bookingException: {
      kind: 'booking_failed',
      label: 'Booking failed',
      cause: { outcome: 'unavailable', unavailableCause: 'timeout', rejectionCode: null, mismatchFields: [], text: 'timeout' },
    },
  };
  const NOT_STARTED_ROW = {
    ...SUMMARY,
    id: CASE_ID_2,
    status: 'BOOKED',
    bookingException: { kind: 'payout_not_started', label: 'Booked, payout not started', cause: null },
  };

  it('asks for the booking-exceptions view with the bearer token and keeps each row in order', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [FAILED_ROW, NOT_STARTED_ROW]));

    const result = await listBookingExceptions();

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`http://api.test:3000${API_V1_BASE_PATH}/applications?view=booking-exceptions`);
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
    expect(result.map((row) => row.bookingException.label)).toEqual(['Booking failed', 'Booked, payout not started']);
    expect(result[0]?.bookingException.cause?.text).toBe('timeout');
    expect(result[1]?.bookingException.cause).toBeNull();
  });

  it('returns an empty list for a role with no exceptions', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, []));

    await expect(listBookingExceptions()).resolves.toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['an exception kind that is unknown', { kind: 'lost' }],
    ['no label', { label: undefined }],
    ['a cause outcome that is unknown', { cause: { outcome: 'maybe', unavailableCause: null, rejectionCode: null, mismatchFields: [], text: 'x' } }],
    ['a cause with no text', { cause: { outcome: 'unavailable', unavailableCause: 'outage', rejectionCode: null, mismatchFields: [] } }],
    ['a cause unavailable cause that is unknown', { cause: { outcome: 'unavailable', unavailableCause: 'slow', rejectionCode: null, mismatchFields: [], text: 'x' } }],
  ])('rejects a row with %s', async (_name, change) => {
    fetchMock.mockResolvedValue(jsonResponse(200, [{ ...FAILED_ROW, bookingException: { ...FAILED_ROW.bookingException, ...change } }]));

    expect(await failureOf(listBookingExceptions())).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('rejects a row with no booking exception', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [SUMMARY]));

    expect(await failureOf(listBookingExceptions())).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('rejects a row whose case id is not a UUID', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [{ ...FAILED_ROW, id: 'c1' }]));

    expect(await failureOf(listBookingExceptions())).toMatchObject({ status: 502, code: ProblemCode.InternalError });
  });

  it('maps a 403 body', async () => {
    fetchMock.mockResolvedValue(problem(403, 'ROLE_NOT_ALLOWED', 'Your role (Tenant administrator) cannot use this.'));

    expect(await failureOf(listBookingExceptions())).toMatchObject({ status: 403, code: ProblemCode.RoleNotAllowed });
  });

  it('refuses without calling the API when there is no session cookie', async () => {
    cookieStore.get.mockReturnValue(undefined);

    expect(await failureOf(listBookingExceptions())).toMatchObject({ status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('listApplicationsPage', () => {
  const NEXT_ID = '9f000000-0000-4000-8000-000000001099';

  function pageResponse(body: unknown, link?: string): Response {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...(link !== undefined ? { Link: link } : {}) },
    });
  }

  function requestedUrl(): URL {
    const [target] = fetchMock.mock.calls[0] ?? [];
    return new URL(typeof target === 'string' ? target : '');
  }

  it('asks for the limit and returns the cursor of the rel="next" link', async () => {
    fetchMock.mockResolvedValue(
      pageResponse([SUMMARY], `<${API_V1_BASE_PATH}/applications?limit=20&cursor=${NEXT_ID}>; rel="next"`),
    );

    const page = await listApplicationsPage({ limit: 20 });

    expect(page.items.map((row) => row.id)).toEqual([CASE_ID]);
    expect(page.next).toBe(NEXT_ID);
    const url = requestedUrl();
    expect(url.pathname).toBe(`${API_V1_BASE_PATH}/applications`);
    expect(url.searchParams.get('limit')).toBe('20');
    expect(url.searchParams.has('cursor')).toBe(false);
    expect(url.searchParams.has('view')).toBe(false);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
  });

  it('sends the cursor and the booking-exceptions view and still reads the cursor when the link names the view', async () => {
    fetchMock.mockResolvedValue(
      pageResponse([], `<${API_V1_BASE_PATH}/applications?limit=20&cursor=${NEXT_ID}&view=booking-exceptions>; rel="next"`),
    );

    const page = await listApplicationsPage({ view: 'booking-exceptions', cursor: CASE_ID, limit: 20 });

    expect(page).toEqual({ items: [], next: NEXT_ID });
    const url = requestedUrl();
    expect(url.searchParams.get('limit')).toBe('20');
    expect(url.searchParams.get('cursor')).toBe(CASE_ID);
    expect(url.searchParams.get('view')).toBe('booking-exceptions');
  });

  it('has no next page when the API sent no Link header', async () => {
    fetchMock.mockResolvedValue(pageResponse([SUMMARY]));

    await expect(listApplicationsPage({ limit: 20 })).resolves.toMatchObject({ next: null });
  });

  it.each([
    ['a header that is not a link', 'next page please'],
    ['a rel that is not next', `<${API_V1_BASE_PATH}/applications?limit=20&cursor=${NEXT_ID}>; rel="prev"`],
    ['a link with no cursor', `<${API_V1_BASE_PATH}/applications?limit=20>; rel="next"`],
    ['a cursor that is not a uuid', `<${API_V1_BASE_PATH}/applications?limit=20&cursor=not-an-id>; rel="next"`],
    ['a cursor that is only uuid-like text', `<${API_V1_BASE_PATH}/applications?cursor=${NEXT_ID}%2F..%2Fx>; rel="next"`],
  ])('has no next page for %s', async (_name, link) => {
    fetchMock.mockResolvedValue(pageResponse([SUMMARY], link));

    await expect(listApplicationsPage({ limit: 20 })).resolves.toMatchObject({ next: null });
  });

  it('maps the API refusal of a cursor to an ApiProblem', async () => {
    fetchMock.mockResolvedValue(problem(422, 'VALIDATION_FAILED', 'The cursor is not a case you can page from.'));

    const result = await failureOf(listApplicationsPage({ cursor: CASE_ID, limit: 20 }));

    expect(result).toMatchObject({ status: 422, code: ProblemCode.ValidationFailed });
  });
});
