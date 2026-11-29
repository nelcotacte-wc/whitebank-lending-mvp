import type { SimulatedServiceModeChangesView, SimulatedServiceModesView } from '@whitebank-lending-mvp/core';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { createTestApp, ownerConnection, resetAndSeed, resetThrottles, signIn, STAFF, type TestApp } from './support/test-app';
import { bearer } from './support/tokens';

/**
 * AIM-9, design D10: the simulated-service-modes Scenarios of "Mode changes are rate-limited per administrator",
 * over HTTP. The window is moved with the test clock, never waited for.
 */
const SERVICES_PATH = v1('/admin/simulated-services');
const CHANGES_PATH = `${SERVICES_PATH}/mode-changes`;
const modePath = (service: string): string => `${SERVICES_PATH}/${service}/mode`;
const LIMIT = 10;

let testApp: TestApp;
let faults: SimulatedServiceFaults;
let leo: string;
let paolo: string;

const putMode = (token: string | undefined, service: string, body: unknown) => {
  const request = testApp.http().put(modePath(service));
  return (token === undefined ? request : request.set(bearer(token))).send(body as object);
};

/** Sends the allowed number of requests, alternating the bureau between two modes so every one is a real change. */
async function useUpTheLimit(): Promise<void> {
  for (let sent = 0; sent < LIMIT; sent += 1) {
    expect((await putMode(leo, 'credit_bureau', { mode: sent % 2 === 0 ? 'outage' : 'normal' })).status).toBe(200);
  }
}

async function recordedCount(): Promise<number> {
  const rows: { count: string }[] = await (await ownerConnection(testApp.app)).query('SELECT count(*) FROM simulated_service_mode_changes');
  return Number(rows[0]?.count);
}

beforeAll(async () => {
  testApp = await createTestApp({
    env: { SIM_CREDIT_BUREAU_MODE: '', SIM_KYC_AML_MODE: '', SIM_E_SIGNATURE_MODE: '', SIM_CORE_BANKING_MODE: '', SIM_DISBURSEMENT_MODE: '' },
  });
  await resetAndSeed(testApp.app);
  faults = testApp.app.get(SimulatedServiceFaults);
  leo = (await signIn(testApp, STAFF.leo.email, STAFF.leo.console)).accessToken;
  testApp.clock.advanceSeconds(61);
  paolo = (await signIn(testApp, STAFF.paolo.email, STAFF.paolo.console)).accessToken;
});

beforeEach(async () => {
  resetThrottles(testApp.app);
  for (const service of ['credit_bureau', 'kyc_aml', 'core_banking', 'disbursement', 'e_signature'] as const) {
    faults.setMode(service, 'normal');
  }
  await (await ownerConnection(testApp.app)).query('TRUNCATE simulated_service_mode_changes');
});

afterAll(async () => {
  await testApp.app.close();
});

describe('simulated-service-modes: mode changes are rate-limited per administrator', () => {
  it('Eleventh change within a minute: 429 TOO_MANY_MODE_CHANGES with Retry-After, the mode unchanged and nothing recorded', async () => {
    await useUpTheLimit();
    const recordedBefore = await recordedCount();
    const modeBefore = faults.currentMode('credit_bureau');

    const response = await putMode(leo, 'credit_bureau', { mode: 'outage' });

    const body = expectProblem(response, 429, 'TOO_MANY_MODE_CHANGES');
    expect(body.title).toBe('Too many mode changes');
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(response.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect(Object.keys(response.headers).filter((name) => /^x-ratelimit|^retry-after-/i.test(name))).toEqual([]);
    expect(faults.currentMode('credit_bureau')).toBe(modeBefore);
    expect(await recordedCount()).toBe(recordedBefore);
  });

  it('counts a no-op request and a refused one, so a script cannot probe past the limit for free', async () => {
    for (let sent = 0; sent < LIMIT / 2; sent += 1) {
      expect((await putMode(leo, 'credit_bureau', { mode: 'normal' })).status).toBe(200);
      expect((await putMode(leo, 'kyc_aml', { mode: 'timeout_after_commit' })).status).toBe(422);
    }

    expectProblem(await putMode(leo, 'credit_bureau', { mode: 'outage' }), 429, 'TOO_MANY_MODE_CHANGES');
    expect(await recordedCount()).toBe(0);
  });

  it('The limit resets after the window: 200 and the change is recorded once the clock has moved 60 seconds', async () => {
    await useUpTheLimit();
    expectProblem(await putMode(leo, 'credit_bureau', { mode: 'outage' }), 429, 'TOO_MANY_MODE_CHANGES');
    const recordedBefore = await recordedCount();

    testApp.clock.advanceSeconds(60);
    // The session of Leo is still valid: a session lasts 30 minutes.
    const response = await putMode(leo, 'credit_bureau', { mode: 'outage' });

    expect(response.status).toBe(200);
    expect(faults.currentMode('credit_bureau')).toBe('outage');
    expect(await recordedCount()).toBe(recordedBefore + 1);
  });

  it('Over the limit with an invalid mode: 429, not 422, and nothing recorded', async () => {
    await useUpTheLimit();
    const recordedBefore = await recordedCount();

    expectProblem(await putMode(leo, 'credit_bureau', { mode: 'broken' }), 429, 'TOO_MANY_MODE_CHANGES');
    expectProblem(await putMode(leo, 'credit_bureau', {}), 429, 'TOO_MANY_MODE_CHANGES');

    expect(await recordedCount()).toBe(recordedBefore);
  });

  it('Reads are not limited: the list and the mode changes still answer 200', async () => {
    await useUpTheLimit();
    expectProblem(await putMode(leo, 'credit_bureau', { mode: 'timeout' }), 429, 'TOO_MANY_MODE_CHANGES');

    const list = await testApp.http().get(SERVICES_PATH).set(bearer(leo));
    const changes = await testApp.http().get(CHANGES_PATH).set(bearer(leo));

    expect(list.status).toBe(200);
    expect((list.body as SimulatedServiceModesView).services).toHaveLength(5);
    expect(changes.status).toBe(200);
    expect((changes.body as SimulatedServiceModeChangesView).changes.length).toBeGreaterThan(0);
  });

  it('does not count a request the access checks refuse: staff get 403 and no session gets 401, however many they send', async () => {
    for (let sent = 0; sent < LIMIT + 2; sent += 1) {
      expectProblem(await putMode(paolo, 'credit_bureau', { mode: 'outage' }), 403, 'ROLE_NOT_ALLOWED');
      expectProblem(await putMode(undefined, 'credit_bureau', { mode: 'outage' }), 401, 'AUTHENTICATION_REQUIRED');
    }

    // Leo's own allowance is untouched.
    await useUpTheLimit();
  });

  it('still answers sign-in by its own limit after the mode-change allowance is used up', async () => {
    await useUpTheLimit();

    // Sign-in is still answered by its own limit (5 per account per minute), not by the mode-change limit.
    const response = await testApp.http().post(v1('/auth/sign-in')).send({ email: STAFF.leo.email, password: 'wrong-password', console: STAFF.leo.console });
    expect(response.status).toBe(401);
    expect((response.body as { code: string }).code).toBe('INVALID_CREDENTIALS');
  });
});
