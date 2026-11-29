import { API_DOCS_PATH, API_HEALTH_PATH, API_V1_BASE_PATH } from '@whitebank-lending-mvp/core';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, DEMO_PASSWORD, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

const PRODUCTION_SECRET = 'qa-production-test-secret-not-the-placeholder-0123456789';
const WRONG_PASSWORD = 'Not-The-Password-1';
const JWT_SHAPE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./;
/** The landing fields of the console home body (ConsoleHome in packages/core). */
const LANDING_FIELDS = ['user', 'console', 'available', 'upcoming'] as const;

const STAFF_HOME = v1('/backoffice/home');
const ADMIN_HOME = v1('/admin/home');
const SIGN_IN = v1('/auth/sign-in');
const DOCS_UPPER = API_DOCS_PATH.replace('/docs', '/DOCS');
const DOCS_TITLE = API_DOCS_PATH.replace('/docs', '/Docs');
const DOCS_JSON_UPPER = `${API_DOCS_PATH}-JSON`;
const DOCS_UPPER_JSON = `${DOCS_UPPER}-json`;
const DOCS_TITLE_JSON = `${DOCS_TITLE}-json`;
const HEALTH_UPPER = API_HEALTH_PATH.replace('/health', '/HEALTH');
const HEALTH_TITLE = API_HEALTH_PATH.replace('/health', '/Health');
/** The mixed-case sign-in paths of the scenario: the version in capitals, and the last segment in capitals. */
const SIGN_IN_UPPER_VERSION = `${API_V1_BASE_PATH.replace('/v1', '/V1')}/auth/sign-in`;
const SIGN_IN_TITLE_SEGMENT = `${API_V1_BASE_PATH}/auth/Sign-In`;
const STAFF_HOME_UPPER_VERSION = `${API_V1_BASE_PATH.replace('/v1', '/V1')}/backoffice/home`;

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
});

beforeEach(() => {
  // Sessions are minted inside each test; this keeps the sign-in throttle window clear.
  testApp.clock.advanceSeconds(61);
});

afterAll(async () => {
  await testApp.app.close();
});

async function tokenFor(user: { email: string; console: string }): Promise<string> {
  return (await signIn(testApp, user.email, user.console as 'backoffice' | 'admin')).accessToken;
}

function expectNoLandingData(body: Record<string, unknown>): void {
  for (const field of LANDING_FIELDS) {
    expect(body[field]).toBeUndefined();
  }
}

/** The same path with one or more segments changed in letter case, as the scenarios name them. */
const MIXED_CASE_STAFF_HOME = [
  STAFF_HOME_UPPER_VERSION,
  `${API_V1_BASE_PATH}/Backoffice/home`,
  `${API_V1_BASE_PATH.replace('/api', '/API')}/backoffice/home`,
];

describe('api-versioning: paths match only in their exact letter case', () => {
  it('the variants derived from the shared constants are the literal paths the scenarios name', () => {
    expect(MIXED_CASE_STAFF_HOME).toEqual(['/api/V1/backoffice/home', '/api/v1/Backoffice/home', '/API/v1/backoffice/home']);
    expect([DOCS_UPPER, DOCS_TITLE, HEALTH_UPPER, HEALTH_TITLE]).toEqual(['/api/DOCS', '/api/Docs', '/api/HEALTH', '/api/Health']);
    expect([DOCS_UPPER_JSON, DOCS_TITLE_JSON, DOCS_JSON_UPPER]).toEqual(['/api/DOCS-json', '/api/Docs-json', '/api/docs-JSON']);
    expect([SIGN_IN_UPPER_VERSION, SIGN_IN_TITLE_SEGMENT]).toEqual(['/api/V1/auth/sign-in', '/api/v1/auth/Sign-In']);
    expect(`${API_V1_BASE_PATH}/Applications`).toBe('/api/v1/Applications');
    expect([`${API_V1_BASE_PATH}/ADMIN/home`, `${API_V1_BASE_PATH}/Admin/home`]).toEqual(['/api/v1/ADMIN/home', '/api/v1/Admin/home']);
  });

  it.each(MIXED_CASE_STAFF_HOME)('api-versioning › A mixed-case business path is not served: %s', async (path) => {
    const token = await tokenFor(STAFF.paolo);

    const response = await testApp.http().get(path).set(bearer(token));

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe(path);
    expectNoLandingData(response.body);
  });

  it('api-versioning › A mixed-case business path is not served: the exact path still answers 200 with his name and role', async () => {
    const token = await tokenFor(STAFF.paolo);

    for (const path of MIXED_CASE_STAFF_HOME) {
      expect((await testApp.http().get(path).set(bearer(token))).status).toBe(404);
    }
    const exact = await testApp.http().get(STAFF_HOME).set(bearer(token));

    expect(exact.status).toBe(200);
    expect(exact.body.user.displayName).toBe(STAFF.paolo.name);
    expect(exact.body.user.role).toBe(STAFF.paolo.role);
  });

  it('a mixed-case business path is 404, not 401, without a session', async () => {
    for (const path of MIXED_CASE_STAFF_HOME) {
      const body = expectProblem(await testApp.http().get(path), 404, 'NOT_FOUND');
      expect(body.instance).toBe(path);
    }
  });

  it('a mixed-case business path with an invalid session is 404, not 401', async () => {
    for (const path of MIXED_CASE_STAFF_HOME) {
      expectProblem(await testApp.http().get(path).set(bearer('not-a-real-token')), 404, 'NOT_FOUND');
    }
  });

  it('a mixed-case business path of another endpoint is 404 too', async () => {
    const token = await tokenFor(STAFF.paolo);

    expectProblem(await testApp.http().get(`${API_V1_BASE_PATH}/Applications`).set(bearer(token)), 404, 'NOT_FOUND');
  });

  it('api-versioning › A mixed-case sign-in never reaches the password check or the rate limit', async () => {
    testApp.clock.advanceSeconds(61);
    const mixedCasePaths = [SIGN_IN_UPPER_VERSION, SIGN_IN_TITLE_SEGMENT];
    const passwords = [DEMO_PASSWORD(), WRONG_PASSWORD, DEMO_PASSWORD(), WRONG_PASSWORD, DEMO_PASSWORD(), WRONG_PASSWORD];

    for (const [index, password] of passwords.entries()) {
      const path = mixedCasePaths[index % mixedCasePaths.length] as string;

      const response = await testApp.http().post(path).send({ email: STAFF.paolo.email, password, console: STAFF.paolo.console });

      const body = expectProblem(response, 404, 'NOT_FOUND');
      expect(body.instance).toBe(path);
      expect(response.status).not.toBe(401);
      expect(response.status).not.toBe(429);
      expect(response.body.accessToken).toBeUndefined();
      expect(response.text).not.toMatch(JWT_SHAPE);
    }

    const after = await testApp
      .http()
      .post(SIGN_IN)
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    expect(after.status).toBe(200);
    expect(after.body.accessToken).toMatch(JWT_SHAPE);
  });

  it('a mixed-case sign-in with the correct password starts no session', async () => {
    const response = await testApp
      .http()
      .post(SIGN_IN_UPPER_VERSION)
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    expectProblem(response, 404, 'NOT_FOUND');
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it.each([`${API_V1_BASE_PATH}/ADMIN/home`, `${API_V1_BASE_PATH}/Admin/home`])(
    'api-versioning › A mixed-case admin path cannot reach admin data with a staff console session: %s',
    async (path) => {
      const token = await tokenFor(STAFF.paolo);

      const response = await testApp.http().get(path).set(bearer(token));

      const body = expectProblem(response, 404, 'NOT_FOUND');
      expect(body.instance).toBe(path);
      expectNoLandingData(response.body);
      expect(response.text).not.toContain(STAFF.paolo.name);
    },
  );

  it('api-versioning › A mixed-case admin path is not served to an administrator either', async () => {
    const token = await tokenFor(STAFF.leo);

    const mixed = await testApp.http().get(`${API_V1_BASE_PATH}/Admin/home`).set(bearer(token));
    const exact = await testApp.http().get(ADMIN_HOME).set(bearer(token));

    expectProblem(mixed, 404, 'NOT_FOUND');
    expectNoLandingData(mixed.body);
    expect(exact.status).toBe(200);
    expect(exact.body.user.displayName).toBe(STAFF.leo.name);
    expect(exact.body.user.role).toBe(STAFF.leo.role);
  });

  it('api-versioning › A mixed-case documentation path is not served outside production', async () => {
    for (const path of [DOCS_UPPER, DOCS_TITLE_JSON]) {
      const body = expectProblem(await testApp.http().get(path), 404, 'NOT_FOUND');
      expect(body.instance).toBe(path);
    }
  });

  it('api-versioning › A mixed-case documentation path is not served outside production: /api/docs is still shown', async () => {
    const response = await testApp.http().get(API_DOCS_PATH);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
  });

  it('api-versioning › A mixed-case health path is not served', async () => {
    const path = HEALTH_UPPER;

    const response = await testApp.http().get(path);

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe(path);
    expect((await testApp.http().get(API_HEALTH_PATH)).status).toBe(200);
  });

  it('a mixed-case health path is not served with a session header either', async () => {
    const token = await tokenFor(STAFF.paolo);

    expectProblem(await testApp.http().get(HEALTH_TITLE).set(bearer(token)), 404, 'NOT_FOUND');
  });

  describe('in production', () => {
    let production: TestApp;

    beforeAll(async () => {
      production = await createTestApp({ env: { NODE_ENV: 'production', JWT_SECRET: PRODUCTION_SECRET } });
    });

    afterAll(async () => {
      await production.app.close();
    });

    it.each([DOCS_UPPER, DOCS_TITLE, DOCS_UPPER_JSON, DOCS_JSON_UPPER])(
      'api-versioning › Mixed-case documentation paths are not served in production: %s',
      async (path) => {
        const body = expectProblem(await production.http().get(path), 404, 'NOT_FOUND');

        expect(body.instance).toBe(path);
      },
    );

    it('api-versioning › Documentation with a trailing slash in production', async () => {
      const body = expectProblem(await production.http().get(`${API_DOCS_PATH}/`), 404, 'NOT_FOUND');

      expect(body.instance).toBe(`${API_DOCS_PATH}/`);
    });

    it('a mixed-case business path in production is 404, not 401, without a session', async () => {
      expectProblem(await production.http().get(STAFF_HOME_UPPER_VERSION), 404, 'NOT_FOUND');
      expect(expectProblem(await production.http().get(STAFF_HOME), 401, 'AUTHENTICATION_REQUIRED').status).toBe(401);
    });
  });
});

describe('api-versioning: a trailing slash makes a different path', () => {
  it('api-versioning › A business path with a trailing slash is not served', async () => {
    const token = await tokenFor(STAFF.paolo);
    const path = `${STAFF_HOME}/`;

    const response = await testApp.http().get(path).set(bearer(token));

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe(path);
    expectNoLandingData(response.body);
    expect((await testApp.http().get(STAFF_HOME).set(bearer(token))).status).toBe(200);
  });

  it('a business path with a trailing slash is 404, not 401, without a session', async () => {
    expectProblem(await testApp.http().get(`${STAFF_HOME}/`), 404, 'NOT_FOUND');
  });

  it('an admin path with a trailing slash is not served to an administrator', async () => {
    const token = await tokenFor(STAFF.leo);

    const response = await testApp.http().get(`${ADMIN_HOME}/`).set(bearer(token));

    expectProblem(response, 404, 'NOT_FOUND');
    expectNoLandingData(response.body);
  });

  it('a business path with two trailing slashes is not served', async () => {
    const token = await tokenFor(STAFF.paolo);

    expectProblem(await testApp.http().get(`${STAFF_HOME}//`).set(bearer(token)), 404, 'NOT_FOUND');
  });

  it('api-versioning › Sign-in with a trailing slash starts no session', async () => {
    const response = await testApp
      .http()
      .post(`${SIGN_IN}/`)
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe(`${SIGN_IN}/`);
    expect(response.body.accessToken).toBeUndefined();
    expect(response.text).not.toMatch(JWT_SHAPE);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('a sign-in with a trailing slash and a wrong password is 404, not 401, and leaves the attempt allowance untouched', async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await testApp
        .http()
        .post(`${SIGN_IN}/`)
        .send({ email: STAFF.paolo.email, password: WRONG_PASSWORD, console: STAFF.paolo.console });
      expectProblem(response, 404, 'NOT_FOUND');
    }

    const after = await testApp
      .http()
      .post(SIGN_IN)
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    expect(after.status).toBe(200);
  });

  it('api-versioning › Health with a trailing slash is not served', async () => {
    const response = await testApp.http().get(`${API_HEALTH_PATH}/`);

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe(`${API_HEALTH_PATH}/`);
    expect((await testApp.http().get(API_HEALTH_PATH)).status).toBe(200);
  });

  it('api-versioning › Documentation with a trailing slash outside production: the documentation is shown', async () => {
    const response = await testApp.http().get(`${API_DOCS_PATH}/`);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
  });

  it('api-versioning › Documentation with a trailing slash outside production: docs-json with a trailing slash is 404', async () => {
    const path = `${API_DOCS_PATH}-json/`;

    const body = expectProblem(await testApp.http().get(path), 404, 'NOT_FOUND');

    expect(body.instance).toBe(path);
    expect((await testApp.http().get(`${API_DOCS_PATH}-json`)).status).toBe(200);
  });
});
