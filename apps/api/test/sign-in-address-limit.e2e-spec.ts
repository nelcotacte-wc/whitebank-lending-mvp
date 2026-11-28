import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { CapturingLogger, createTestApp, DEMO_PASSWORD, resetAndSeed, STAFF, type TestApp } from './support/test-app';

jest.setTimeout(120_000);

const SIGN_IN = v1('/auth/sign-in');
const WRONG = 'Not-The-Password-1';
const LIMIT = 60;

let testApp: TestApp;

function attempt(email: string, password: string = WRONG, extraHeaders: Record<string, string> = {}) {
  return testApp.http().post(SIGN_IN).set(extraHeaders).send({ email, password, console: 'backoffice' });
}

/** A different, unknown email for each index. */
const stranger = (index: number): string => `stranger.${index}@whitebank.test`;

/** Uses up the address allowance with fast, counted attempts (invalid input still reaches the throttle). */
async function useUpAddressAllowance(count = LIMIT): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    const response = await testApp.http().post(SIGN_IN).send({ email: stranger(i), console: 'backoffice' });
    expect(response.status).toBe(422);
  }
}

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

describe('staff-sign-in: Many different emails from one address', () => {
  it('Many different emails from one address: the 61st attempt is 429 with Retry-After', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      const response = await attempt(stranger(i));
      expect(response.status).toBe(401);
    }

    const response = await attempt('yet.another@whitebank.test');

    expectProblem(response, 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
    const retryAfter = Number(response.headers['retry-after']);
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('Many different emails from one address: the password is not checked for the 61st attempt (a correct password still gets 429, no session)', async () => {
    await useUpAddressAllowance();

    const response = await attempt(STAFF.paolo.email, DEMO_PASSWORD());

    expectProblem(response, 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('Many different emails from one address: the 61st attempt is refused before any password work, so it is fast', async () => {
    await useUpAddressAllowance();

    const started = Date.now();
    const response = await attempt('yet.another@whitebank.test', WRONG);

    expect(response.status).toBe(429);
    // A bcrypt comparison at cost 12 takes well over 100 ms; a refusal before the check does not.
    expect(Date.now() - started).toBeLessThan(100);
  });

  it('the 60th attempt from the address is still answered normally', async () => {
    await useUpAddressAllowance(LIMIT - 1);

    const response = await attempt(STAFF.paolo.email, DEMO_PASSWORD());

    expect(response.status).toBe(200);
  });

  it('every attempt after the 60th is refused, not only the 61st', async () => {
    await useUpAddressAllowance();

    for (let i = 0; i < 3; i += 1) {
      expectProblem(await attempt(`later.${i}@whitebank.test`), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
    }
  });

  it('the refusal carries only Retry-After: no X-RateLimit headers', async () => {
    await useUpAddressAllowance();

    const response = await attempt('yet.another@whitebank.test');

    expect(Object.keys(response.headers).filter((name) => name.toLowerCase().startsWith('x-ratelimit'))).toEqual([]);
    expect(response.headers['retry-after']).toBeDefined();
    expect(Object.keys(response.headers).filter((name) => name.toLowerCase().startsWith('retry-after-'))).toEqual([]);
  });

  it('the ceiling lifts after 60 seconds and the correct password works again', async () => {
    await useUpAddressAllowance();
    expect((await attempt(STAFF.paolo.email, DEMO_PASSWORD())).status).toBe(429);

    testApp.clock.advanceSeconds(60);

    expect((await attempt(STAFF.paolo.email, DEMO_PASSWORD())).status).toBe(200);
  });

  it('the ceiling still holds one second before the window ends', async () => {
    await useUpAddressAllowance();

    testApp.clock.advanceSeconds(59);

    expectProblem(await attempt(STAFF.rina.email, DEMO_PASSWORD()), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('a spoofed X-Forwarded-For header does not give a fresh allowance', async () => {
    await useUpAddressAllowance();

    const response = await attempt(STAFF.paolo.email, DEMO_PASSWORD(), { 'X-Forwarded-For': '203.0.113.77', 'X-Real-IP': '203.0.113.78' });

    expectProblem(response, 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
  });

  it('attempts for the same email still hit the per-account limit of 5 long before the address ceiling', async () => {
    for (let i = 0; i < 5; i += 1) {
      await attempt(STAFF.paolo.email);
    }

    expectProblem(await attempt(STAFF.paolo.email, DEMO_PASSWORD()), 429, 'TOO_MANY_SIGN_IN_ATTEMPTS');
    expect((await attempt(STAFF.rina.email, DEMO_PASSWORD())).status).toBe(200);
  });

  it('a refused attempt does not log the submitted password', async () => {
    const logger = new CapturingLogger();
    const logged = await createTestApp({ logger });
    try {
      await resetAndSeed(logged.app);
      for (let i = 0; i < LIMIT; i += 1) {
        await logged.http().post(SIGN_IN).send({ email: stranger(i), console: 'backoffice' });
      }
      const response = await logged.http().post(SIGN_IN).send({ email: STAFF.paolo.email, password: 'Probe-Secret-Pw-0042!', console: 'backoffice' });

      expect(response.status).toBe(429);
      expect(logger.text()).not.toContain('Probe-Secret-Pw-0042!');
    } finally {
      await logged.app.close();
    }
  });
});
