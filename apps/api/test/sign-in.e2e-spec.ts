import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { Role } from '@whitebank-lending-mvp/core';
import { v1 } from './support/api-paths';
import { expectProblem, invalidFields } from './support/problem';
import { setUserActive, setUserRole } from './support/tokens';
import { createTestApp, DEMO_PASSWORD, resetAndSeed, STAFF, type TestApp } from './support/test-app';

const SIGN_IN = v1('/auth/sign-in');
const WRONG_PASSWORD = 'Not-The-Password-1';

let testApp: TestApp;

function signInRequest(body: Record<string, unknown>) {
  return testApp.http().post(SIGN_IN).send(body);
}

function attempt(email: string, password: string = DEMO_PASSWORD(), console: string = 'backoffice') {
  return signInRequest({ email, password, console });
}

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
});

beforeEach(() => {
  // The throttle window is per app, so each test starts in a fresh window.
  testApp.clock.advanceSeconds(61);
});

afterAll(async () => {
  await testApp.app.close();
});

describe('staff-sign-in: signing in', () => {
  it('Loan officer signs in to the staff console', async () => {
    const response = await attempt(STAFF.paolo.email);

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({ id: SEED_IDS.staff.paoloTan, displayName: 'Paolo Tan', role: 'loan_officer' });
    const expiresAt = new Date(response.body.expiresAt as string).getTime();
    const now = testApp.clock.now().getTime();
    expect(expiresAt).toBeGreaterThan(now);
    expect(expiresAt - now).toBeLessThanOrEqual(60 * 60 * 1000);
  });

  it('expiry time is exactly the configured lifetime (default 30 minutes) after sign-in', async () => {
    const response = await attempt(STAFF.paolo.email);

    const lifetimeSeconds = (new Date(response.body.expiresAt as string).getTime() - testApp.clock.now().getTime()) / 1000;
    expect(testApp.config.auth.sessionTtlMinutes).toBe(30);
    expect(Math.abs(lifetimeSeconds - 30 * 60)).toBeLessThanOrEqual(1);
  });

  it.each(Object.values(STAFF))(
    'Every seeded staff role can sign in to its console: $name as $role on $console',
    async ({ email, console, role, name }) => {
      const response = await attempt(email, DEMO_PASSWORD(), console);

      expect(response.status).toBe(200);
      expect(response.body.user.role).toBe(role);
      expect(response.body.user.displayName).toBe(name);
      expect(typeof response.body.accessToken).toBe('string');
    },
  );

  it.each(['Paolo.Tan@WhiteBank.test', 'PAOLO.TAN@WHITEBANK.TEST', 'paolo.tan@whitebank.TEST'])(
    'Email is matched without regard to letter case: %s',
    async (email) => {
      const response = await attempt(email);

      expect(response.status).toBe(200);
      expect(response.body.user.displayName).toBe('Paolo Tan');
    },
  );

  it('two different users never receive the same token', async () => {
    const paolo = await attempt(STAFF.paolo.email);
    const rina = await attempt(STAFF.rina.email);

    expect(paolo.body.accessToken).not.toEqual(rina.body.accessToken);
  });
});

describe('staff-sign-in: failed sign-in does not reveal which part was wrong', () => {
  it('Wrong password', async () => {
    const response = await attempt(STAFF.paolo.email, WRONG_PASSWORD);

    const body = expectProblem(response, 401, 'INVALID_CREDENTIALS');
    expect(body.detail).toMatch(/email or password is incorrect/i);
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('Unknown email gets the same answer as a wrong password', async () => {
    const wrong = expectProblem(await attempt(STAFF.paolo.email, WRONG_PASSWORD), 401, 'INVALID_CREDENTIALS');
    const unknown = expectProblem(await attempt('nobody@whitebank.test', WRONG_PASSWORD), 401, 'INVALID_CREDENTIALS');

    expect(unknown.title).toBe(wrong.title);
    expect(unknown.detail).toBe(wrong.detail);
    expect(unknown.type).toBe(wrong.type);
    expect(unknown.status).toBe(wrong.status);
    expect(unknown.instance).toBe(wrong.instance);
  });

  it('unknown email with the demo password is still a 401 identical to a wrong password', async () => {
    const wrong = expectProblem(await attempt(STAFF.paolo.email, WRONG_PASSWORD), 401, 'INVALID_CREDENTIALS');
    const unknown = expectProblem(await attempt('nobody@whitebank.test'), 401, 'INVALID_CREDENTIALS');

    expect({ ...unknown, requestId: undefined }).toEqual({ ...wrong, requestId: undefined });
  });

  it('unknown email and wrong password answer byte-for-byte alike apart from the request id', async () => {
    const wrong = await attempt(STAFF.paolo.email, WRONG_PASSWORD);
    const unknown = await attempt('nobody@whitebank.test', WRONG_PASSWORD);

    const strip = (text: string): string => text.replace(/"requestId":"[^"]*"/, '"requestId":""');
    expect(strip(unknown.text)).toBe(strip(wrong.text));
  });

  it('Inactive user cannot sign in', async () => {
    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    try {
      const response = await attempt(STAFF.paolo.email);

      expectProblem(response, 401, 'INVALID_CREDENTIALS');
      expect(response.body.accessToken).toBeUndefined();
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);
    }
  });

  it('an inactive user looks the same as a wrong password', async () => {
    const wrong = expectProblem(await attempt(STAFF.paolo.email, WRONG_PASSWORD), 401, 'INVALID_CREDENTIALS');
    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    try {
      testApp.clock.advanceSeconds(61);
      const inactive = expectProblem(await attempt(STAFF.paolo.email), 401, 'INVALID_CREDENTIALS');

      expect({ ...inactive, requestId: undefined }).toEqual({ ...wrong, requestId: undefined });
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);
    }
  });

  it('an inactive user asking for the wrong console still gets 401, not a console hint', async () => {
    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    try {
      expectProblem(await attempt(STAFF.paolo.email, DEMO_PASSWORD(), 'admin'), 401, 'INVALID_CREDENTIALS');
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);
    }
  });

  it('a wrong password for the wrong console is 401, so the console is not revealed without valid credentials', async () => {
    expectProblem(await attempt(STAFF.paolo.email, WRONG_PASSWORD, 'admin'), 401, 'INVALID_CREDENTIALS');
  });

  it('an unknown email for the admin console is the same 401', async () => {
    expectProblem(await attempt('nobody@whitebank.test', DEMO_PASSWORD(), 'admin'), 401, 'INVALID_CREDENTIALS');
  });

  it('a password differing only in letter case is refused', async () => {
    expectProblem(await attempt(STAFF.paolo.email, DEMO_PASSWORD().toUpperCase()), 401, 'INVALID_CREDENTIALS');
  });

  it('a password with the right 72-byte prefix but extra characters is refused as too long, not accepted', async () => {
    const response = await attempt(STAFF.paolo.email, `${DEMO_PASSWORD()}${'x'.repeat(80)}`);

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });
});

describe('staff-sign-in: a user can sign in only to the console their role uses', () => {
  it('Loan officer tries the admin console', async () => {
    const response = await attempt(STAFF.paolo.email, DEMO_PASSWORD(), 'admin');

    const body = expectProblem(response, 403, 'CONSOLE_NOT_ALLOWED');
    expect(body.detail).toMatch(/staff console/i);
    expect(body.detail).toContain(testApp.config.auth.consoleUrls.backoffice);
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('Tenant administrator tries the staff console', async () => {
    const response = await attempt(STAFF.leo.email, DEMO_PASSWORD(), 'backoffice');

    const body = expectProblem(response, 403, 'CONSOLE_NOT_ALLOWED');
    expect(body.detail).toMatch(/admin console/i);
    expect(body.detail).toContain(testApp.config.auth.consoleUrls.admin);
    expect(response.body.accessToken).toBeUndefined();
  });

  it.each(Object.values(STAFF).filter((user) => user.console === 'backoffice'))(
    'every staff-console role is refused the admin console: $role ($name)',
    async ({ email }) => {
      expectProblem(await attempt(email, DEMO_PASSWORD(), 'admin'), 403, 'CONSOLE_NOT_ALLOWED');
    },
  );

  it('a staff user whose role changes to tenant administrator is refused the staff console at sign-in', async () => {
    await setUserRole(testApp, SEED_IDS.staff.benCastro, Role.TenantAdmin);
    try {
      expectProblem(await attempt(STAFF.ben.email), 403, 'CONSOLE_NOT_ALLOWED');
      testApp.clock.advanceSeconds(61);
      expect((await attempt(STAFF.ben.email, DEMO_PASSWORD(), 'admin')).status).toBe(200);
    } finally {
      await setUserRole(testApp, SEED_IDS.staff.benCastro, Role.Approver);
    }
  });
});

describe('staff-sign-in: sign-in input is validated', () => {
  it('Missing password and malformed email', async () => {
    const response = await signInRequest({ email: 'paolo', console: 'backoffice' });

    const body = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(body)).toEqual(expect.arrayContaining(['email', 'password']));
    for (const entry of body.errors ?? []) {
      expect(typeof entry.message).toBe('string');
      expect(entry.message.length).toBeGreaterThan(0);
    }
    expect(invalidFields(body)).not.toContain('console');
  });

  it('Password too long: 73 ASCII bytes', async () => {
    const body = expectProblem(await attempt(STAFF.paolo.email, 'a'.repeat(73)), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(['password']);
  });

  it('Password too long: 37 two-byte characters are 74 bytes although only 37 characters', async () => {
    const body = expectProblem(await attempt(STAFF.paolo.email, 'é'.repeat(37)), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(['password']);
  });

  it('Password too long: 19 four-byte emoji are 76 bytes although only 19 characters', async () => {
    const body = expectProblem(await attempt(STAFF.paolo.email, '😀'.repeat(19)), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(['password']);
  });

  it('Password too long: 72 bytes plus one two-byte character', async () => {
    const body = expectProblem(await attempt(STAFF.paolo.email, `${'a'.repeat(71)}é`), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(['password']);
  });

  it.each([
    ['72 ASCII bytes', 'a'.repeat(72)],
    ['36 two-byte characters (72 bytes)', 'é'.repeat(36)],
    ['18 four-byte emoji (72 bytes)', '😀'.repeat(18)],
    ['1 byte', 'a'],
  ])('a password of exactly the allowed size is read, then refused only as wrong credentials: %s', async (_name, password) => {
    expectProblem(await attempt(STAFF.paolo.email, password), 401, 'INVALID_CREDENTIALS');
  });

  it('Unknown console', async () => {
    const body = expectProblem(await attempt(STAFF.paolo.email, DEMO_PASSWORD(), 'superuser'), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(['console']);
  });

  it.each(['Backoffice', 'ADMIN', '', ' admin', 'staff'])('console value %j is not accepted', async (console) => {
    expectProblem(await attempt(STAFF.paolo.email, DEMO_PASSWORD(), console), 422, 'VALIDATION_FAILED');
  });

  it.each([
    ['null', null],
    ['a number', 7],
    ['an object', { name: 'admin' }],
    ['an array', ['admin']],
  ])('console that is %s is not accepted', async (_name, console) => {
    const body = expectProblem(
      await signInRequest({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console }),
      422,
      'VALIDATION_FAILED',
    );

    expect(invalidFields(body)).toContain('console');
  });

  it('missing console is invalid', async () => {
    const body = expectProblem(
      await signInRequest({ email: STAFF.paolo.email, password: DEMO_PASSWORD() }),
      422,
      'VALIDATION_FAILED',
    );

    expect(invalidFields(body)).toEqual(['console']);
  });

  it('empty password is invalid', async () => {
    const body = expectProblem(await attempt(STAFF.paolo.email, ''), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(['password']);
  });

  it.each([
    ['a number', 12345678],
    ['an array', ['a', 'b']],
    ['an object', { $ne: '' }],
    ['null', null],
    ['a boolean', true],
  ])('password that is %s is invalid, not coerced', async (_name, password) => {
    const body = expectProblem(
      await signInRequest({ email: STAFF.paolo.email, password, console: 'backoffice' }),
      422,
      'VALIDATION_FAILED',
    );

    expect(invalidFields(body)).toContain('password');
  });

  it.each([
    ['a number', 42],
    ['an array', [STAFF.paolo.email]],
    ['an object', { $ne: null }],
    ['null', null],
  ])('email that is %s is invalid', async (_name, email) => {
    const body = expectProblem(
      await signInRequest({ email, password: DEMO_PASSWORD(), console: 'backoffice' }),
      422,
      'VALIDATION_FAILED',
    );

    expect(invalidFields(body)).toContain('email');
  });

  it.each(['', 'paolo', 'paolo@', '@whitebank.test', 'paolo tan@whitebank.test', 'paolo@@whitebank.test'])(
    'malformed email %j is invalid',
    async (email) => {
      const body = expectProblem(await attempt(email), 422, 'VALIDATION_FAILED');

      expect(invalidFields(body)).toContain('email');
    },
  );

  it('an email longer than 254 characters is invalid', async () => {
    const email = `${'a'.repeat(250)}@whitebank.test`;

    const body = expectProblem(await attempt(email), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toContain('email');
  });

  it('every invalid field is listed together, not just the first', async () => {
    const body = expectProblem(await signInRequest({ email: 'nope', password: '', console: 'nowhere' }), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(expect.arrayContaining(['email', 'password', 'console']));
  });

  it('an empty JSON object lists email, password and console', async () => {
    const body = expectProblem(await signInRequest({}), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(expect.arrayContaining(['email', 'password', 'console']));
  });

  it('a validation error does not echo the submitted password', async () => {
    const probe = `${'Probe-Pw-'.repeat(9)}`; // 81 bytes

    const response = await attempt(STAFF.paolo.email, probe);

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.text).not.toContain(probe);
  });
});

describe('staff-sign-in: sign-in attempts are rate limited per account', () => {
  async function useUpAttempts(email: string, count = 5): Promise<void> {
    for (let i = 0; i < count; i += 1) {
      expect((await attempt(email, WRONG_PASSWORD)).status).toBe(401);
    }
  }

  it('Sixth attempt in a minute is refused', async () => {
    await useUpAttempts(STAFF.paolo.email);

    const response = await attempt(STAFF.paolo.email);

    expectProblem(response, 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
    const retryAfter = Number(response.headers['retry-after']);
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('the fifth attempt is still allowed and can succeed', async () => {
    await useUpAttempts(STAFF.paolo.email, 4);

    expect((await attempt(STAFF.paolo.email)).status).toBe(200);
  });

  it('the refusal is a problem body with the same shape as every other error', async () => {
    await useUpAttempts(STAFF.paolo.email);

    const body = expectProblem(await attempt(STAFF.paolo.email), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');

    expect(body.instance).toBe(SIGN_IN);
    expect(body.type).toMatch(/too-many-sign-in-attempts$/);
  });

  it('counts a differently-cased spelling of the same email as the same account', async () => {
    await attempt('paolo.tan@whitebank.test', WRONG_PASSWORD);
    await attempt('PAOLO.TAN@WHITEBANK.TEST', WRONG_PASSWORD);
    await attempt('Paolo.Tan@WhiteBank.test', WRONG_PASSWORD);
    await attempt('pAoLo.tAn@whitebank.test', WRONG_PASSWORD);
    await attempt('paolo.tan@WHITEBANK.test', WRONG_PASSWORD);

    expectProblem(await attempt('paolo.tan@whitebank.test'), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('counts attempts for either console together', async () => {
    for (let i = 0; i < 3; i += 1) {
      await attempt(STAFF.paolo.email, WRONG_PASSWORD, 'backoffice');
    }
    for (let i = 0; i < 2; i += 1) {
      await attempt(STAFF.paolo.email, WRONG_PASSWORD, 'admin');
    }

    expectProblem(await attempt(STAFF.paolo.email), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('counts attempts for an email that does not exist, so guessing accounts is limited too', async () => {
    for (let i = 0; i < 5; i += 1) {
      await attempt('nobody@whitebank.test', WRONG_PASSWORD);
    }

    expectProblem(await attempt('nobody@whitebank.test'), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('Another account is not blocked', async () => {
    await useUpAttempts(STAFF.paolo.email);
    expectProblem(await attempt(STAFF.paolo.email), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');

    const response = await attempt(STAFF.rina.email);

    expect(response.status).toBe(200);
    expect(response.body.user.displayName).toBe('Rina Aquino');
  });

  it('a different email in the same domain does not share the count', async () => {
    await useUpAttempts('nobody@whitebank.test');

    expect((await attempt(STAFF.ben.email)).status).toBe(200);
  });

  it('The limit lifts after the window', async () => {
    await useUpAttempts(STAFF.paolo.email);
    expectProblem(await attempt(STAFF.paolo.email), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');

    testApp.clock.advanceSeconds(60);

    expect((await attempt(STAFF.paolo.email)).status).toBe(200);
  });

  it('the limit still holds one second before the window ends', async () => {
    await useUpAttempts(STAFF.paolo.email);

    testApp.clock.advanceSeconds(59);

    expectProblem(await attempt(STAFF.paolo.email), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('Retry-After shrinks as the window runs down', async () => {
    await useUpAttempts(STAFF.paolo.email);
    const early = Number((await attempt(STAFF.paolo.email)).headers['retry-after']);

    testApp.clock.advanceSeconds(30);
    const later = Number((await attempt(STAFF.paolo.email)).headers['retry-after']);

    expect(later).toBeLessThan(early);
  });

  it('after the window lifts the account gets a full allowance of five attempts again', async () => {
    await useUpAttempts(STAFF.paolo.email);
    testApp.clock.advanceSeconds(61);

    await useUpAttempts(STAFF.paolo.email, 5);

    expectProblem(await attempt(STAFF.paolo.email), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('a successful sign-in also counts as an attempt', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await attempt(STAFF.paolo.email)).status).toBe(200);
    }

    expectProblem(await attempt(STAFF.paolo.email), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('a refused attempt does not reveal whether the console would have been allowed', async () => {
    await useUpAttempts(STAFF.paolo.email);

    expectProblem(await attempt(STAFF.paolo.email, DEMO_PASSWORD(), 'admin'), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });
});

describe('staff-sign-in: Sign-in responses do not publish the limit', () => {
  const RATE_LIMIT_HEADERS = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'];

  function expectNoLimitHeaders(headers: Record<string, unknown>): void {
    const names = Object.keys(headers).map((name) => name.toLowerCase());
    for (const header of RATE_LIMIT_HEADERS) {
      expect(names).not.toContain(header);
    }
    expect(names.filter((name) => name.startsWith('x-ratelimit') || name.startsWith('ratelimit'))).toEqual([]);
    expect(names).not.toContain('x-retry-after');
  }

  function expectNoRetryAfter(headers: Record<string, unknown>): void {
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('retry-after');
  }

  it('Sign-in responses do not publish the limit: 200 success', async () => {
    const response = await attempt(STAFF.paolo.email);

    expect(response.status).toBe(200);
    expectNoLimitHeaders(response.headers);
    expectNoRetryAfter(response.headers);
  });

  it('Sign-in responses do not publish the limit: 401 wrong password', async () => {
    const response = await attempt(STAFF.paolo.email, WRONG_PASSWORD);

    expect(response.status).toBe(401);
    expectNoLimitHeaders(response.headers);
    expectNoRetryAfter(response.headers);
  });

  it('Sign-in responses do not publish the limit: 401 unknown email', async () => {
    const response = await attempt('nobody@whitebank.test', WRONG_PASSWORD);

    expect(response.status).toBe(401);
    expectNoLimitHeaders(response.headers);
    expectNoRetryAfter(response.headers);
  });

  it('Sign-in responses do not publish the limit: 403 console not allowed', async () => {
    const response = await attempt(STAFF.paolo.email, DEMO_PASSWORD(), 'admin');

    expect(response.status).toBe(403);
    expectNoLimitHeaders(response.headers);
    expectNoRetryAfter(response.headers);
  });

  it('Sign-in responses do not publish the limit: 422 invalid input', async () => {
    const response = await signInRequest({ email: 'paolo', console: 'backoffice' });

    expect(response.status).toBe(422);
    expectNoLimitHeaders(response.headers);
    expectNoRetryAfter(response.headers);
  });

  it('Sign-in responses do not publish the limit: 422 for a 73-byte password sent for an existing account', async () => {
    const response = await attempt(STAFF.paolo.email, 'a'.repeat(73));

    expect(response.status).toBe(422);
    expectNoLimitHeaders(response.headers);
    expectNoRetryAfter(response.headers);
  });

  it('Sign-in responses do not publish the limit: 429 refused carries Retry-After only', async () => {
    for (let i = 0; i < 5; i += 1) {
      await attempt(STAFF.paolo.email, WRONG_PASSWORD);
    }

    const response = await attempt(STAFF.paolo.email);

    expect(response.status).toBe(429);
    expectNoLimitHeaders(response.headers);
    expect(response.headers['retry-after']).toMatch(/^\d+$/);
  });

  it('Sign-in responses do not publish the limit: the count never shows on any of the six allowed attempts', async () => {
    const seen: Record<string, unknown>[] = [];
    for (let i = 0; i < 6; i += 1) {
      seen.push((await attempt(STAFF.rina.email, WRONG_PASSWORD)).headers);
    }

    for (const headers of seen) {
      expectNoLimitHeaders(headers);
    }
    expect(seen.slice(0, 5).every((headers) => !('retry-after' in headers))).toBe(true);
    expect('retry-after' in (seen[5] ?? {})).toBe(true);
  });

  it('Sign-in responses do not publish the limit: a refused attempt for an unknown email behaves the same', async () => {
    for (let i = 0; i < 5; i += 1) {
      await attempt('nobody@whitebank.test', WRONG_PASSWORD);
    }

    const response = await attempt('nobody@whitebank.test', WRONG_PASSWORD);

    expect(response.status).toBe(429);
    expectNoLimitHeaders(response.headers);
    expect(response.headers['retry-after']).toBeDefined();
  });

  it('Sign-in responses do not publish the limit: other endpoints carry no rate-limit headers either', async () => {
    const health = await testApp.http().get('/api/health');
    const unknown = await testApp.http().get('/api/does-not-exist');

    expectNoLimitHeaders(health.headers);
    expectNoLimitHeaders(unknown.headers);
  });
});

describe('staff-sign-in: credentials and tokens are never exposed', () => {
  it.each(Object.values(STAFF))('No password material in responses: $name', async ({ email, console }) => {
    const response = await attempt(email, DEMO_PASSWORD(), console);

    expect(response.status).toBe(200);
    expect(Object.keys(response.body as object).sort()).toEqual(['accessToken', 'expiresAt', 'user']);
    expect(Object.keys(response.body.user as object).sort()).toEqual(['displayName', 'id', 'role']);
    expect(response.text).not.toContain(DEMO_PASSWORD());
    expect(response.text).not.toMatch(/\$2[abxy]?\$\d\d\$/);
    expect(response.text).not.toMatch(/"[^"]*(password|hash)[^"]*"\s*:/i);
    expect(JSON.stringify(response.headers)).not.toContain(DEMO_PASSWORD());
  });

  it('the issued token carries no name, email or password', async () => {
    const response = await attempt(STAFF.paolo.email);
    const payload = Buffer.from((response.body.accessToken as string).split('.')[1] ?? '', 'base64url').toString('utf8');

    expect(payload).not.toMatch(/Paolo|Tan|whitebank\.test|password|hash/i);
    expect(payload).not.toContain(DEMO_PASSWORD());
  });

  it('failure responses carry no password material either', async () => {
    const probe = 'Probe-Wrong-Password-77';

    const response = await attempt(STAFF.paolo.email, probe);

    expect(response.text).not.toContain(probe);
    expect(response.text).not.toMatch(/\$2[abxy]?\$/);
  });
});

describe('staff-sign-in: configurable lifetime', () => {
  it.each([
    [1, 60],
    [60, 3600],
  ])('a session lifetime of %i minute(s) gives an expiry %i seconds ahead', async (minutes, seconds) => {
    const custom = await createTestApp({ env: { SESSION_TTL_MINUTES: String(minutes) } });
    try {
      await resetAndSeed(custom.app);

      const response = await custom.http().post(SIGN_IN).send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'backoffice' });

      expect(response.status).toBe(200);
      const ahead = (new Date(response.body.expiresAt as string).getTime() - custom.clock.now().getTime()) / 1000;
      expect(Math.abs(ahead - seconds)).toBeLessThanOrEqual(1);
    } finally {
      await custom.app.close();
    }
  });
});
