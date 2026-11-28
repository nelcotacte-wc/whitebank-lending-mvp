import { API_DOCS_PATH, API_HEALTH_PATH } from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';
import { v1 } from './support/api-paths';
import { expectProblem, INTERNALS_PATTERN, UUID_PATTERN } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, resetAndSeed, type TestApp } from './support/test-app';

const PRODUCTION_SECRET = 'qa-production-test-secret-not-the-placeholder-0123456789';

describe('local-stack: the API reports its health (database up)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
    await resetAndSeed(testApp.app);
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it('Healthy API', async () => {
    const response = await testApp.http().get(API_HEALTH_PATH);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ database: 'up' });
    expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
  });

  it('health answers without a session, even when a stale session header is present', async () => {
    expect((await testApp.http().get(API_HEALTH_PATH).set(bearer('not-a-token'))).status).toBe(200);
  });

  it('health exposes no user data, secrets or connection details', async () => {
    const response = await testApp.http().get(API_HEALTH_PATH);

    expect(response.text).not.toMatch(INTERNALS_PATTERN);
    expect(response.text).not.toMatch(/whitebank\.test|password|secret/i);
  });
});

describe('local-stack: Database down', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
    await testApp.app.get(DataSource).destroy();
  });

  afterAll(async () => {
    await testApp.app.close().catch(() => undefined);
  });

  it('Database down: health answers 503 DEPENDENCY_UNAVAILABLE', async () => {
    const response = await testApp.http().get(API_HEALTH_PATH);

    const body = expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(body.instance).toBe(API_HEALTH_PATH);
  });

  it('Database down: the 503 body leaks no stack, SQL or connection detail', async () => {
    const response = await testApp.http().get(API_HEALTH_PATH);

    expectProblem(response, 503, 'DEPENDENCY_UNAVAILABLE');
    expect(response.text).not.toMatch(INTERNALS_PATTERN);
  });

  it('Database down: health stays 503 on repeated calls and still needs no session', async () => {
    for (let i = 0; i < 3; i += 1) {
      expectProblem(await testApp.http().get(API_HEALTH_PATH), 503, 'DEPENDENCY_UNAVAILABLE');
    }
  });

  it('Database down: the 503 carries a request id header', async () => {
    const response = await testApp.http().get(API_HEALTH_PATH);

    expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
  });
});

describe('role-access: API documentation is public only outside production', () => {
  describe('outside production', () => {
    let testApp: TestApp;

    beforeAll(async () => {
      testApp = await createTestApp();
    });

    afterAll(async () => {
      await testApp.app.close();
    });

    it('API documentation is shown without a session', async () => {
      const response = await testApp.http().get(API_DOCS_PATH);

      expect([200, 301, 302]).toContain(response.status);
      const page = response.status === 200 ? response : await testApp.http().get(`${API_DOCS_PATH}/`);
      expect(page.status).toBe(200);
      expect(page.headers['content-type']).toMatch(/text\/html/);
    });

    it('the OpenAPI document is served without a session and lists the sign-in route', async () => {
      const response = await testApp.http().get(`${API_DOCS_PATH}-json`);

      expect(response.status).toBe(200);
      expect(Object.keys(response.body.paths)).toEqual(expect.arrayContaining([v1('/auth/sign-in'), API_HEALTH_PATH]));
    });

    it('the OpenAPI document contains no seeded emails, passwords or tokens', async () => {
      const response = await testApp.http().get(`${API_DOCS_PATH}-json`);

      expect(response.text).not.toMatch(/WhiteBank-Demo-2026|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.|\$2[abxy]\$/);
    });
  });

  describe('in production', () => {
    let testApp: TestApp;

    beforeAll(async () => {
      testApp = await createTestApp({ env: { NODE_ENV: 'production', JWT_SECRET: PRODUCTION_SECRET } });
    });

    afterAll(async () => {
      await testApp.app.close();
    });

    it('/api/docs answers 404 NOT_FOUND', async () => {
      const body = expectProblem(await testApp.http().get(API_DOCS_PATH), 404, 'NOT_FOUND');

      expect(body.instance).toBe(API_DOCS_PATH);
    });

    it.each([`${API_DOCS_PATH}/`, `${API_DOCS_PATH}-json`, `${API_DOCS_PATH}-yaml`, `${API_DOCS_PATH}/swagger-ui-init.js`, `${API_DOCS_PATH}?x=1`])(
      '%s answers 404 NOT_FOUND',
      async (path) => {
        expectProblem(await testApp.http().get(path), 404, 'NOT_FOUND');
      },
    );

    it('/api/docs is 404 even with a session header', async () => {
      expectProblem(await testApp.http().get(API_DOCS_PATH).set(bearer('anything')), 404, 'NOT_FOUND');
    });

    it('health still answers in production', async () => {
      expect((await testApp.http().get(API_HEALTH_PATH)).status).toBe(200);
    });

    it('the non-public endpoints still require a session in production', async () => {
      expectProblem(await testApp.http().get(v1('/backoffice/home')), 401, 'AUTHENTICATION_REQUIRED');
    });
  });
});
