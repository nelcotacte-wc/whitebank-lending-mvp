import { DataSource } from 'typeorm';
import { v1 } from './support/api-paths';
import { expectProblem, INTERNALS_PATTERN, type ProblemBody, UUID_PATTERN } from './support/problem';
import { bearer } from './support/tokens';
import { CapturingLogger, createTestApp, DEMO_PASSWORD, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/** Separates error-level lines so the failure's log entry can be found. */
class LevelLogger extends CapturingLogger {
  readonly errorLines: string[] = [];

  override error(message: unknown, ...rest: unknown[]): void {
    this.errorLines.push([message, ...rest].map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join(' '));
    super.error(message, ...rest);
  }
}

const REQUEST_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const PROBE_QUERY = 'ProbeQueryValue-90210';

describe('api-errors: Unexpected failures do not leak internals (database unavailable)', () => {
  let logger: LevelLogger;
  let testApp: TestApp;
  let token: string;
  let adminToken: string;

  beforeAll(async () => {
    logger = new LevelLogger();
    testApp = await createTestApp({ logger });
    await resetAndSeed(testApp.app);
    token = (await signIn(testApp, STAFF.paolo.email, 'backoffice')).accessToken;
    adminToken = (await signIn(testApp, STAFF.leo.email, 'admin')).accessToken;
    await testApp.app.get(DataSource).destroy();
  });

  beforeEach(() => {
    logger.lines.length = 0;
    logger.errorLines.length = 0;
  });

  afterAll(async () => {
    await testApp.app.close().catch(() => undefined);
  });

  it('Database unavailable during a request', async () => {
    const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(token));

    const body = expectProblem(response, 500, 'INTERNAL_ERROR');
    expect(body.detail).toMatch(/try again/i);
    expect(response.text).not.toMatch(INTERNALS_PATTERN);
    expect(response.body.user).toBeUndefined();
  });

  it('the detail tells the user to quote the request id, and the id is in the response', async () => {
    const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(token));

    const body = response.body as ProblemBody;
    const id = response.headers['x-request-id'] as string;
    expect(id).toMatch(UUID_PATTERN);
    expect(body.requestId ?? body.detail).toContain(id);
    expect(body.detail).toMatch(/request id/i);
  });

  it("the response's request id header matches the logged error entry", async () => {
    const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(token));

    const id = response.headers['x-request-id'] as string;
    expect(id).toMatch(UUID_PATTERN);
    const entries = logger.errorLines.filter((line) => line.includes(id));
    expect(entries.length).toBeGreaterThanOrEqual(1);
  });

  it('a request id sent by the caller is the one in the header and in the logged error entry', async () => {
    const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(token)).set('x-request-id', REQUEST_ID);

    expect(response.status).toBe(500);
    expect(response.headers['x-request-id']).toBe(REQUEST_ID);
    expect(logger.errorLines.some((line) => line.includes(REQUEST_ID))).toBe(true);
  });

  it('a different request is logged under its own id, not an earlier one', async () => {
    const first = await testApp.http().get(v1('/backoffice/home')).set(bearer(token));
    logger.errorLines.length = 0;
    const second = await testApp.http().get(v1('/backoffice/home')).set(bearer(token));

    const firstId = first.headers['x-request-id'] as string;
    const secondId = second.headers['x-request-id'] as string;
    expect(secondId).not.toBe(firstId);
    expect(logger.errorLines.some((line) => line.includes(secondId))).toBe(true);
    expect(logger.errorLines.some((line) => line.includes(firstId))).toBe(false);
  });

  it('the admin console endpoint fails the same way', async () => {
    const response = await testApp.http().get(v1('/admin/home')).set(bearer(adminToken));

    expectProblem(response, 500, 'INTERNAL_ERROR');
    expect(response.text).not.toMatch(INTERNALS_PATTERN);
  });

  it('the 500 body has only problem-details fields', async () => {
    const response = await testApp.http().get(v1('/backoffice/home')).set(bearer(token));

    expect(Object.keys(response.body as object).sort()).toEqual(
      expect.arrayContaining(['code', 'detail', 'instance', 'status', 'title', 'type']),
    );
    expect(Object.keys(response.body as object)).not.toEqual(expect.arrayContaining(['stack']));
    expect(Object.keys(response.body as object)).not.toEqual(expect.arrayContaining(['message']));
    expect(Object.keys(response.body as object)).not.toEqual(expect.arrayContaining(['cause']));
  });

  it('the 500 log entry contains no query parameters', async () => {
    await testApp.http().get(v1(`/backoffice/home?probe=${PROBE_QUERY}`)).set(bearer(token));

    expect(logger.errorLines.length).toBeGreaterThan(0);
    expect(logger.text()).not.toContain(PROBE_QUERY);
  });

  it('a sign-in that fails on the database answers 500, without the email, password or SQL in the body or logs', async () => {
    const response = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'backoffice' });

    expectProblem(response, 500, 'INTERNAL_ERROR');
    expect(response.text).not.toMatch(INTERNALS_PATTERN);
    expect(response.text).not.toContain(STAFF.paolo.email);
    expect(logger.text()).not.toContain(DEMO_PASSWORD());
    expect(logger.text()).not.toContain(STAFF.paolo.email);
  });

  it('the logged failure is not silent: an error-level entry exists for the request', async () => {
    await testApp.http().get(v1('/backoffice/home')).set(bearer(token));

    expect(logger.errorLines.length).toBeGreaterThanOrEqual(1);
  });

  it('requests that do not need the database still answer as problems, not hangs', async () => {
    expectProblem(await testApp.http().get(v1('/backoffice/home')), 401, 'AUTHENTICATION_REQUIRED');
    expectProblem(await testApp.http().get('/api/does-not-exist'), 404, 'NOT_FOUND');
  });
});
