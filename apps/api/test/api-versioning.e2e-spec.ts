import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_DOCS_PATH, API_HEALTH_PATH, API_V1_BASE_PATH } from '@whitebank-lending-mvp/core';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, DEMO_PASSWORD, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

const PRODUCTION_SECRET = 'qa-production-test-secret-not-the-placeholder-0123456789';
const JWT_SHAPE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./;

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

async function paoloToken(): Promise<string> {
  return (await signIn(testApp, STAFF.paolo.email, STAFF.paolo.console)).accessToken;
}

describe('api-versioning: business endpoints are served under a version in the path', () => {
  it('A v1 path works: the signed-in user gets 200 with their name and role', async () => {
    const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(await paoloToken()));

    expect(response.status).toBe(200);
    expect(response.body.user.displayName).toBe(STAFF.paolo.name);
    expect(response.body.user.role).toBe(STAFF.paolo.role);
  });

  it('A v1 path works: the same session is not served at the unversioned path, so the version is what routes it', async () => {
    const token = await paoloToken();

    const versioned = await testApp.http().get(v1('/backoffice/home')).set(bearer(token));
    const unversioned = await testApp.http().get('/api/backoffice/home').set(bearer(token));

    expect(versioned.status).toBe(200);
    expect(unversioned.status).toBe(404);
  });

  it('Sign-in is under v1: correct credentials start a session and return a token', async () => {
    const response = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    expect(response.status).toBe(200);
    expect(typeof response.body.accessToken).toBe('string');
    expect(response.body.accessToken).toMatch(JWT_SHAPE);
  });

  it('Sign-in is under v1: the token it returns opens a v1 endpoint', async () => {
    const token = await paoloToken();

    expect((await testApp.http().get(v1('/backoffice/home')).set(bearer(token))).status).toBe(200);
  });

  it('Sign-in is under v1: a wrong password at the v1 path is still refused, not a 404', async () => {
    const response = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .send({ email: STAFF.paolo.email, password: 'Not-The-Password-1', console: STAFF.paolo.console });

    expect(response.status).toBe(401);
    expect(response.body.accessToken).toBeUndefined();
  });
});

describe('api-versioning: an unversioned business path is not served', () => {
  it('An unversioned business path is not served: a signed-in user gets 404 NOT_FOUND with the path as called', async () => {
    const response = await testApp.http().get('/api/backoffice/home').set(bearer(await paoloToken()));

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe('/api/backoffice/home');
    expect(response.body.user).toBeUndefined();
  });

  it('An unversioned business path is not served: without a session it is 404, not 401', async () => {
    const response = await testApp.http().get('/api/backoffice/home');

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe('/api/backoffice/home');
  });

  it.each(['/api/admin/home', '/api/applications', '/api/applications/form-options'])(
    'an unversioned %s is not served and does not fall back to v1',
    async (path) => {
      const body = expectProblem(await testApp.http().get(path).set(bearer(await paoloToken())), 404, 'NOT_FOUND');

      expect(body.instance).toBe(path);
    },
  );

  it('an unversioned POST of an application is not served', async () => {
    const response = await testApp.http().post('/api/applications').set(bearer(await paoloToken())).send({});

    expectProblem(response, 404, 'NOT_FOUND');
  });
});

describe('api-versioning: unversioned sign-in starts no session', () => {
  it('Unversioned sign-in starts no session: correct credentials get 404 NOT_FOUND and no token', async () => {
    const response = await testApp
      .http()
      .post('/api/auth/sign-in')
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe('/api/auth/sign-in');
    expect(response.body.accessToken).toBeUndefined();
    expect(response.text).not.toMatch(JWT_SHAPE);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('an unversioned sign-in attempt does not stop a later v1 sign-in', async () => {
    const attempt = await testApp
      .http()
      .post('/api/auth/sign-in')
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    expect(attempt.status).toBe(404);
    expect((await signIn(testApp, STAFF.paolo.email, STAFF.paolo.console)).accessToken).toMatch(JWT_SHAPE);
  });
});

describe('api-versioning: an unknown version is not served', () => {
  it.each(['/api/v2/backoffice/home', '/api/v0/backoffice/home'])(
    'An unknown version is not served: %s is 404 NOT_FOUND for a signed-in user',
    async (path) => {
      const response = await testApp.http().get(path).set(bearer(await paoloToken()));

      const body = expectProblem(response, 404, 'NOT_FOUND');
      expect(body.instance).toBe(path);
      expect(response.body.user).toBeUndefined();
    },
  );

  it.each(['/api/v2/backoffice/home', '/api/v0/backoffice/home', '/api/v99/backoffice/home'])(
    'an unknown version %s is 404 without a session, not 401',
    async (path) => {
      expectProblem(await testApp.http().get(path), 404, 'NOT_FOUND');
    },
  );

  it.each(['/api/v2/auth/sign-in', '/api/v0/auth/sign-in'])('sign-in at %s starts no session', async (path) => {
    const response = await testApp
      .http()
      .post(path)
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: STAFF.paolo.console });

    expectProblem(response, 404, 'NOT_FOUND');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('an unknown version of an endpoint that exists at v1 does not fall back to v1', async () => {
    const response = await testApp.http().get('/api/v2/applications').set(bearer(await paoloToken()));

    expectProblem(response, 404, 'NOT_FOUND');
  });
});

describe('api-versioning: health has no version', () => {
  it('Health has no version: /api/health answers 200 without a session', async () => {
    const response = await testApp.http().get(API_HEALTH_PATH);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ database: 'up' });
  });

  it('Health has no version: /api/v1/health answers 404 NOT_FOUND', async () => {
    const response = await testApp.http().get('/api/v1/health');

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe('/api/v1/health');
  });

  it('Health has no version: the versioned health path is 404 for a signed-in user as well', async () => {
    expectProblem(await testApp.http().get('/api/v1/health').set(bearer(await paoloToken())), 404, 'NOT_FOUND');
  });
});

describe('api-versioning: API documentation has no version', () => {
  it('API documentation has no version: /api/docs is shown without a session', async () => {
    const response = await testApp.http().get(API_DOCS_PATH);

    expect([200, 301, 302]).toContain(response.status);
    const page = response.status === 200 ? response : await testApp.http().get(`${API_DOCS_PATH}/`);
    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
  });

  it('API documentation has no version: /api/v1/docs answers 404 NOT_FOUND', async () => {
    const response = await testApp.http().get('/api/v1/docs');

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe('/api/v1/docs');
  });

  it.each(['/api/v1/docs/', '/api/v1/docs-json'])('the versioned documentation path %s answers 404 NOT_FOUND', async (path) => {
    expectProblem(await testApp.http().get(path), 404, 'NOT_FOUND');
  });

  it('the OpenAPI document lists the /api/v1/ business paths and /api/health, and no unversioned business path', async () => {
    const response = await testApp.http().get(`${API_DOCS_PATH}-json`);

    expect(response.status).toBe(200);
    const paths = Object.keys(response.body.paths as Record<string, unknown>);
    expect(paths).toEqual(
      expect.arrayContaining([
        v1('/auth/sign-in'),
        v1('/backoffice/home'),
        v1('/admin/home'),
        v1('/applications'),
        API_HEALTH_PATH,
      ]),
    );
    expect(paths).not.toContain('/api/auth/sign-in');
    expect(paths).not.toContain('/api/backoffice/home');
    expect(paths.filter((entry) => entry !== API_HEALTH_PATH && !entry.startsWith(`${API_V1_BASE_PATH}/`))).toEqual([]);
  });

  describe('in production', () => {
    let production: TestApp;

    beforeAll(async () => {
      production = await createTestApp({ env: { NODE_ENV: 'production', JWT_SECRET: PRODUCTION_SECRET } });
    });

    afterAll(async () => {
      await production.app.close();
    });

    it('/api/docs and /api/v1/docs both answer 404 NOT_FOUND', async () => {
      expectProblem(await production.http().get(API_DOCS_PATH), 404, 'NOT_FOUND');
      expectProblem(await production.http().get('/api/v1/docs'), 404, 'NOT_FOUND');
    });

    it('a v1 business path still works in production behind a session check', async () => {
      expectProblem(await production.http().get(v1('/backoffice/home')), 401, 'AUTHENTICATION_REQUIRED');
    });

    it('an unversioned business path is 404 in production too', async () => {
      expectProblem(await production.http().get('/api/backoffice/home'), 404, 'NOT_FOUND');
    });
  });
});

/**
 * The role-access delta's table, one entry per row. Written from the spec, not from the code, so a route
 * the API gains or loses without the spec changing fails here.
 */
const ROLE_ACCESS_TABLE = [
  { method: 'post', path: v1('/auth/sign-in') },
  { method: 'get', path: API_HEALTH_PATH },
  { method: 'get', path: v1('/backoffice/home') },
  { method: 'get', path: v1('/admin/home') },
  { method: 'get', path: v1('/admin/simulated-services') },
  { method: 'put', path: v1('/admin/simulated-services/:service/mode') },
  { method: 'get', path: v1('/admin/simulated-services/mode-changes') },
  { method: 'get', path: v1('/admin/users') },
  { method: 'get', path: v1('/admin/credit-policy') },
  { method: 'get', path: v1('/applications/form-options') },
  { method: 'post', path: v1('/applications') },
  { method: 'get', path: v1('/applications') },
  { method: 'get', path: v1('/applications/:id') },
  { method: 'get', path: v1('/applications/:id/decision-record/replay') },
  { method: 'post', path: v1('/applications/:id/recommendation') },
  { method: 'post', path: v1('/applications/:id/recheck') },
  { method: 'post', path: v1('/applications/:id/approval-decision') },
  { method: 'post', path: v1('/applications/:id/offer') },
  { method: 'post', path: v1('/applications/:id/offer-acceptance') },
  { method: 'post', path: v1('/applications/:id/booking') },
  { method: 'post', path: v1('/applications/:id/booking/check') },
  { method: 'post', path: v1('/applications/:id/booking/retry') },
  { method: 'post', path: v1('/applications/:id/disbursement/retry') },
] as const;

describe('role-access: the table matches the endpoints the API documents', () => {
  it('the table has 23 rows', () => {
    expect(ROLE_ACCESS_TABLE).toHaveLength(23);
  });

  it('the OpenAPI document lists exactly the table rows: no endpoint missing and none unlisted', async () => {
    const response = await testApp.http().get(`${API_DOCS_PATH}-json`);

    expect(response.status).toBe(200);
    const documented = Object.entries(response.body.paths as Record<string, Record<string, unknown>>).flatMap(([path, operations]) =>
      Object.keys(operations)
        .filter((method) => ['get', 'post', 'put', 'patch', 'delete'].includes(method))
        .map((method) => `${method.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')}`),
    );
    const expected = ROLE_ACCESS_TABLE.map((row) => `${row.method.toUpperCase()} ${row.path}`);

    expect([...documented].sort()).toEqual([...expected].sort());
  });
});

describe('api-versioning: the bare version prefix and versioned unknown paths', () => {
  it('the bare version prefix /api/v1 is 404 NOT_FOUND', async () => {
    expectProblem(await testApp.http().get('/api/v1'), 404, 'NOT_FOUND');
  });

  it('the 404 at a versioned unknown path does not echo the query string', async () => {
    const response = await testApp.http().get(`${v1('/does-not-exist')}?secret=ProbeValue123`);

    expectProblem(response, 404, 'NOT_FOUND');
    expect(response.text).not.toContain('ProbeValue123');
  });
});

describe('local-stack: Compose healthcheck uses the unversioned path', () => {
  const compose = readFileSync(join(__dirname, '..', '..', '..', 'compose.yaml'), 'utf8');

  /** The text of one top-level service: from `  <name>:` to the next two-space-indented key. */
  function serviceBlock(name: string): string {
    const lines = compose.split('\n');
    const start = lines.findIndex((line) => line === `  ${name}:`);
    if (start === -1) {
      throw new Error(`compose.yaml has no service named ${name}`);
    }
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
    return rest.slice(0, end === -1 ? rest.length : end).join('\n');
  }

  function healthcheckUrl(name: string): URL {
    const match = /healthcheck:\s*\n\s+test:\s*(.+)/.exec(serviceBlock(name));
    const testLine = match?.[1];
    if (testLine === undefined) {
      throw new Error(`service ${name} has no healthcheck test`);
    }
    const url = /https?:\/\/[^'"\s)]+/.exec(testLine)?.[0];
    if (url === undefined) {
      throw new Error(`service ${name} healthcheck calls no URL: ${testLine}`);
    }
    return new URL(url);
  }

  it('the API service healthcheck calls API_HEALTH_PATH exactly', () => {
    expect(healthcheckUrl('api').pathname).toBe(API_HEALTH_PATH);
  });

  it('the API service healthcheck carries no version segment', () => {
    expect(healthcheckUrl('api').pathname).not.toMatch(/\/v\d+\b/);
    expect(serviceBlock('api')).not.toContain(API_V1_BASE_PATH);
  });

  it('the API service healthcheck is the one that was read: it targets the API port on the loopback address', () => {
    expect(healthcheckUrl('api').host).toBe('127.0.0.1:3000');
  });
});
