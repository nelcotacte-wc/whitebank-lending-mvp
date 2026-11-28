import { DataSource } from 'typeorm';
import { v1 } from './support/api-paths';
import { bearer, forgeToken, paoloClaims } from './support/tokens';
import { createTestApp, DEMO_PASSWORD, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

jest.setTimeout(60_000);

type Headers = Record<string, unknown>;

function expectNoServerSoftware(headers: Headers, label: string): void {
  const names = Object.keys(headers).map((name) => name.toLowerCase());
  expect([label, names.includes('x-powered-by')]).toEqual([label, false]);
  for (const [name, value] of Object.entries(headers)) {
    expect([label, name, /express|nestjs|\bnest\b/i.test(String(value))]).toEqual([label, name, false]);
  }
}

describe('role-access: Responses do not name the server software (API)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
    await resetAndSeed(testApp.app);
  });

  beforeEach(() => {
    testApp.clock.advanceSeconds(61);
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it('Responses do not name the server software: every kind of answer from every endpoint', async () => {
    const paolo = await signIn(testApp, STAFF.paolo.email, 'backoffice');
    const leo = await signIn(testApp, STAFF.leo.email, 'admin');
    const expired = forgeToken(testApp, { ...paoloClaims(testApp), iat: 1, exp: 2 });
    const body = { email: STAFF.rina.email, password: DEMO_PASSWORD(), console: 'backoffice' };
    const http = (): TestApp['http'] extends () => infer R ? R : never => testApp.http();

    const answers: [string, number, Headers][] = [];
    const record = (label: string, status: number, headers: Headers): void => {
      answers.push([label, status, headers]);
    };
    let r = await http().get('/api/health');
    record('health 200', r.status, r.headers);
    r = await http().post(v1('/auth/sign-in')).send(body);
    record('sign-in 200', r.status, r.headers);
    r = await http().post(v1('/auth/sign-in')).send({ ...body, password: 'Wrong-Password-1' });
    record('sign-in 401', r.status, r.headers);
    r = await http().post(v1('/auth/sign-in')).send({ ...body, console: 'admin' });
    record('sign-in 403', r.status, r.headers);
    r = await http().post(v1('/auth/sign-in')).send({});
    record('sign-in 422', r.status, r.headers);
    r = await http().post(v1('/auth/sign-in')).set('Content-Type', 'application/json').send('{"email":');
    record('sign-in malformed JSON 422', r.status, r.headers);
    r = await http().post(v1('/auth/sign-in')).set('Content-Type', 'application/json').send(JSON.stringify({ ...body, password: 'a'.repeat(150_000) }));
    record('sign-in oversized 422', r.status, r.headers);
    r = await http().get(v1('/backoffice/home')).set(bearer(paolo.accessToken));
    record('backoffice home 200', r.status, r.headers);
    r = await http().get(v1('/admin/home')).set(bearer(leo.accessToken));
    record('admin home 200', r.status, r.headers);
    r = await http().get(v1('/backoffice/home'));
    record('home 401 no session', r.status, r.headers);
    r = await http().get(v1('/backoffice/home')).set(bearer('garbage'));
    record('home 401 invalid', r.status, r.headers);
    r = await http().get(v1('/backoffice/home')).set(bearer(expired));
    record('home 401 expired', r.status, r.headers);
    r = await http().get(v1('/admin/home')).set(bearer(paolo.accessToken));
    record('admin home 403', r.status, r.headers);
    r = await http().get('/api/does-not-exist');
    record('unknown path 404', r.status, r.headers);
    r = await http().get('/does-not-exist');
    record('unknown path outside prefix 404', r.status, r.headers);
    r = await http().head('/api/health');
    record('HEAD health', r.status, r.headers);
    r = await http().options('/api/health');
    record('OPTIONS health', r.status, r.headers);
    r = await http().get('/api/docs');
    record('docs', r.status, r.headers);
    r = await http().get('/api/docs-json');
    record('docs-json', r.status, r.headers);

    expect(answers.map(([, status]) => status)).toEqual(
      expect.arrayContaining([200, 401, 403, 404, 422]),
    );
    for (const [label, , headers] of answers) {
      expectNoServerSoftware(headers, label);
    }
  });

  it('Responses do not name the server software: the 429 refusal', async () => {
    for (let i = 0; i < 5; i += 1) {
      await testApp.http().post(v1('/auth/sign-in')).send({ email: STAFF.ben.email, password: 'Wrong-Password-1', console: 'backoffice' });
    }

    const response = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .send({ email: STAFF.ben.email, password: DEMO_PASSWORD(), console: 'backoffice' });

    expect(response.status).toBe(429);
    expectNoServerSoftware(response.headers, '429');
  });
});

describe('role-access: Responses do not name the server software (API in production and with the database down)', () => {
  it('production answers carry no X-Powered-By, including the 404 for /api/docs', async () => {
    const production = await createTestApp({
      env: { NODE_ENV: 'production', JWT_SECRET: 'qa-production-test-secret-not-the-placeholder-0123456789' },
    });
    try {
      for (const path of ['/api/health', '/api/docs', v1('/backoffice/home'), '/api/nope']) {
        const response = await production.http().get(path);
        expectNoServerSoftware(response.headers, `production ${path}`);
      }
    } finally {
      await production.app.close();
    }
  });

  it('the 500 and 503 answers carry no X-Powered-By', async () => {
    const broken = await createTestApp();
    try {
      await resetAndSeed(broken.app);
      const session = await signIn(broken, STAFF.paolo.email, 'backoffice');
      await broken.app.get(DataSource).destroy();

      const internal = await broken.http().get(v1('/backoffice/home')).set(bearer(session.accessToken));
      const unavailable = await broken.http().get('/api/health');

      expect(internal.status).toBe(500);
      expect(unavailable.status).toBe(503);
      expectNoServerSoftware(internal.headers, '500');
      expectNoServerSoftware(unavailable.headers, '503');
    } finally {
      await broken.app.close().catch(() => undefined);
    }
  });
});
