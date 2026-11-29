import type { ApplicationDetail, ServiceResultView, SimulatedServiceModesView } from '@whitebank-lending-mvp/core';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, submit } from './support/decision-support';
import { expectProblem, type ProblemBody } from './support/problem';
import { createTestApp, ownerConnection, resetAndSeed, resetThrottles, signIn, STAFF, type TestApp } from './support/test-app';
import { bearer } from './support/tokens';

/**
 * AIM-30, task group 4: the simulation-controls scenarios of the simulated-service-modes spec, through the HTTP
 * API. "Off" apps are booted with SIM_CONTROLS_ENABLED=false; the mode and the change records are read back
 * through SimulatedServiceFaults and the owner connection, never through the (absent) endpoints.
 */
const SERVICES_PATH = v1('/admin/simulated-services');
const CHANGES_PATH = `${SERVICES_PATH}/mode-changes`;
const MODE_PATH = `${SERVICES_PATH}/credit_bureau/mode`;
const UNKNOWN_PATH = v1('/does-not-exist');
/** Every SIM_* mode blank, so a mode in the example env file cannot leak into a start that configures none. */
const NO_FAULT_MODES = {
  SIM_CREDIT_BUREAU_MODE: '',
  SIM_KYC_AML_MODE: '',
  SIM_E_SIGNATURE_MODE: '',
  SIM_CORE_BANKING_MODE: '',
  SIM_DISBURSEMENT_MODE: '',
} as const;
const MODE_DATA = /credit_bureau|kyc_aml|core_banking|allowedModes|startUpMode|"services"|"changes"|Simulated (Credit|KYC|core|disbursement|E-Sig)/i;

type Method = 'get' | 'put' | 'post' | 'delete';
const tokens = {} as Record<'leo' | 'paolo' | 'rina' | 'ben' | 'marco' | 'ella', string>;

/** One second past the 60 s sign-in throttle window, so a fresh app can sign all six people in. */
const PAST_SIGN_IN_THROTTLE_SECONDS = 61;

async function signInEveryone(app: TestApp): Promise<void> {
  app.clock.advanceSeconds(PAST_SIGN_IN_THROTTLE_SECONDS);
  for (const [key, user] of Object.entries({ leo: STAFF.leo, paolo: STAFF.paolo, rina: STAFF.rina, ben: STAFF.ben, marco: STAFF.marco, ella: STAFF.ella })) {
    tokens[key as keyof typeof tokens] = (await signIn(app, user.email, user.console)).accessToken;
  }
}

async function recordedChangeCount(app: TestApp): Promise<number> {
  const rows: { count: string }[] = await (await ownerConnection(app.app)).query('SELECT count(*)::text AS count FROM simulated_service_mode_changes');
  return Number(rows[0]?.count);
}

function send(app: TestApp, method: Method, path: string, token?: string, body?: unknown) {
  const request = app.http()[method](path);
  const authorised = token === undefined ? request : request.set(bearer(token));
  return body === undefined ? authorised : authorised.send(body as object);
}

/** What an unknown path answers, with the parts that name this request (path, request id) left out. */
function shapeOf(body: ProblemBody): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...body };
  delete rest.instance;
  delete rest.requestId;
  return { ...rest, hasRequestId: body.requestId !== undefined, keys: Object.keys(body).sort() };
}

const serviceResult = (detail: ApplicationDetail, key: ServiceResultView['service']): ServiceResultView => {
  const found = detail.decision.services.find((service) => service.service === key);
  if (!found) {
    throw new Error(`No ${key} result on the decision`);
  }
  return found;
};

describe('simulated-service-modes: Controls off, endpoints not served', () => {
  let testApp: TestApp;
  let faults: SimulatedServiceFaults;

  beforeAll(async () => {
    testApp = await createTestApp({ env: { ...NO_FAULT_MODES, SIM_CONTROLS_ENABLED: 'false' } });
    await resetAndSeed(testApp.app);
    faults = testApp.app.get(SimulatedServiceFaults);
    await signInEveryone(testApp);
  });

  beforeEach(async () => {
    resetThrottles(testApp.app);
    await clearApplications(testApp);
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it.each([
    ['reads the services', 'get', SERVICES_PATH, undefined],
    ['reads the mode changes', 'get', CHANGES_PATH, undefined],
    ['sets the credit bureau to outage', 'put', MODE_PATH, { mode: 'outage' }],
  ] as const)('Leo %s and gets a 404 NOT_FOUND problem detail naming the path he asked for', async (_name, method, path, body) => {
    const response = await send(testApp, method, path, tokens.leo, body);

    const problem = expectProblem(response, 404, 'NOT_FOUND');
    expect(problem.instance).toBe(path);
  });

  it.each([
    ['GET', 'get', SERVICES_PATH, undefined],
    ['GET', 'get', CHANGES_PATH, undefined],
    ['PUT', 'put', MODE_PATH, { mode: 'outage' }],
  ] as const)('%s %s answers in the same shape as an unknown path: same title, detail, type, code and fields', async (_label, method, path, body) => {
    const unknown = await send(testApp, method, UNKNOWN_PATH, tokens.leo, body);
    const known = await send(testApp, method, path, tokens.leo, body);

    expect(shapeOf(expectProblem(known, 404, 'NOT_FOUND'))).toEqual(shapeOf(expectProblem(unknown, 404, 'NOT_FOUND')));
    expect(known.headers['content-type']).toBe(unknown.headers['content-type']);
  });

  it('answers no mode data in the 404 body', async () => {
    for (const [method, path, body] of [
      ['get', SERVICES_PATH, undefined],
      ['get', CHANGES_PATH, undefined],
      ['put', MODE_PATH, { mode: 'outage' }],
    ] as const) {
      const response = await send(testApp, method, path, tokens.leo, body);

      // The problem's `instance` echoes the path the caller sent, so it is left out of the check.
      expect(JSON.stringify({ ...(response.body as ProblemBody), instance: undefined })).not.toMatch(MODE_DATA);
    }
  });

  it('the bureau stays in its start-up mode after Leo tries to set outage', async () => {
    await send(testApp, 'put', MODE_PATH, tokens.leo, { mode: 'outage' });

    expect(faults.getMode('credit_bureau')).toBe('normal');
    expect(await recordedChangeCount(testApp)).toBe(0);
  });

  it('a new application is still decided with the bureau available after Leo tries to set outage', async () => {
    await send(testApp, 'put', MODE_PATH, tokens.leo, { mode: 'outage' });

    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    expect(detail.status).toBe('AUTO_APPROVED');
    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'available', cause: null });
  });

  it.each(['outage', 'timeout', 'normal'])('no mode change is recorded or applied when Leo sends %s to every service', async (mode) => {
    for (const service of ['credit_bureau', 'kyc_aml', 'core_banking', 'disbursement', 'e_signature']) {
      const response = await send(testApp, 'put', `${SERVICES_PATH}/${service}/mode`, tokens.leo, { mode });

      expectProblem(response, 404, 'NOT_FOUND');
      expect(faults.getMode(service as 'credit_bureau')).toBe('normal');
    }
    expect(await recordedChangeCount(testApp)).toBe(0);
  });

  it.each([
    ['an unknown service', `${SERVICES_PATH}/not_a_service/mode`, { mode: 'outage' }],
    ['an unknown mode', MODE_PATH, { mode: 'meltdown' }],
    ['an empty body', MODE_PATH, {}],
    ['a body that is not an object', MODE_PATH, [1, 2]],
  ])('PUT with %s is 404 NOT_FOUND, not a 422 that would show the route exists', async (_name, path, body) => {
    expectProblem(await send(testApp, 'put', path, tokens.leo, body), 404, 'NOT_FOUND');
  });

  it.each(['post', 'delete', 'put'] as const)('%s on the services list is 404 NOT_FOUND', async (method) => {
    expectProblem(await send(testApp, method, SERVICES_PATH, tokens.leo, method === 'delete' ? undefined : { mode: 'outage' }), 404, 'NOT_FOUND');
  });

  it.each([
    ['reads the services', 'get', SERVICES_PATH, undefined],
    ['reads the changes', 'get', CHANGES_PATH, undefined],
    ['sets a mode', 'put', MODE_PATH, { mode: 'outage' }],
  ] as const)('a caller with no session who %s gets the same 404 NOT_FOUND as for an unknown path, not a 401', async (_name, method, path, body) => {
    const response = await send(testApp, method, path, undefined, body);

    expectProblem(response, 404, 'NOT_FOUND');
  });

  it.each([
    ['a token that is not valid', 'not-a-real-token'],
    ['an empty bearer token', ''],
  ])('a caller with %s gets 404 NOT_FOUND on the mode endpoint', async (_name, token) => {
    const response = await testApp.http().put(MODE_PATH).set('Authorization', `Bearer ${token}`).send({ mode: 'outage' });

    expectProblem(response, 404, 'NOT_FOUND');
  });

  it('the rest of the administrator surface still answers: the admin home is served with the controls off', async () => {
    const response = await testApp.http().get(v1('/admin/home')).set(bearer(tokens.leo));

    expect(response.status).toBe(200);
  });

  it('boots: the route-access audit passes with the controller absent and the setting says off', async () => {
    expect(testApp.config.simulationControls).toEqual({ enabled: false });
    expect((await testApp.http().get('/api/health')).status).toBe(200);
  });
});

describe('simulated-service-modes: Controls off, staff get the same answer', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp({ env: { ...NO_FAULT_MODES, SIM_CONTROLS_ENABLED: 'false' } });
    await resetAndSeed(testApp.app);
    await signInEveryone(testApp);
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it('Paolo sets the credit bureau to outage and gets 404 NOT_FOUND, not 403', async () => {
    const response = await send(testApp, 'put', MODE_PATH, tokens.paolo, { mode: 'outage' });

    const problem = expectProblem(response, 404, 'NOT_FOUND');
    expect(problem.instance).toBe(MODE_PATH);
  });

  it('Paolo gets the same shape as for an unknown path with the same session', async () => {
    const unknown = await send(testApp, 'put', UNKNOWN_PATH, tokens.paolo, { mode: 'outage' });
    const known = await send(testApp, 'put', MODE_PATH, tokens.paolo, { mode: 'outage' });

    expect(shapeOf(expectProblem(known, 404, 'NOT_FOUND'))).toEqual(shapeOf(expectProblem(unknown, 404, 'NOT_FOUND')));
  });

  it.each([
    ['Paolo Tan (loan officer)', 'paolo'],
    ['Rina Aquino (approver)', 'rina'],
    ['Ben Castro (approver)', 'ben'],
    ['Marco Bautista (loan operations)', 'marco'],
    ['Ella Reyes (loan operations supervisor)', 'ella'],
  ] as const)('%s gets 404 NOT_FOUND on all three routes, never 403', async (_name, who) => {
    for (const [method, path, body] of [
      ['get', SERVICES_PATH, undefined],
      ['get', CHANGES_PATH, undefined],
      ['put', MODE_PATH, { mode: 'outage' }],
    ] as const) {
      const response = await send(testApp, method, path, tokens[who], body);

      expectProblem(response, 404, 'NOT_FOUND');
    }
  });

  it('the staff answer is identical in status and code to the administrator answer', async () => {
    const staff = await send(testApp, 'put', MODE_PATH, tokens.paolo, { mode: 'outage' });
    const admin = await send(testApp, 'put', MODE_PATH, tokens.leo, { mode: 'outage' });

    expect(shapeOf(staff.body as ProblemBody)).toEqual(shapeOf(admin.body as ProblemBody));
  });
});

describe('simulated-service-modes: Controls off, the services still run with their start-up modes', () => {
  let testApp: TestApp;
  let faults: SimulatedServiceFaults;

  beforeAll(async () => {
    testApp = await createTestApp({ env: { ...NO_FAULT_MODES, SIM_CONTROLS_ENABLED: 'false', SIM_CREDIT_BUREAU_MODE: 'outage' } });
    await resetAndSeed(testApp.app);
    faults = testApp.app.get(SimulatedServiceFaults);
    await signInEveryone(testApp);
  });

  beforeEach(async () => {
    resetThrottles(testApp.app);
    await clearApplications(testApp);
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it('Paolo submits a new application and the bureau is unavailable with cause outage, labelled simulated', async () => {
    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    expect(detail.status).toBe('REFERRED');
    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'unavailable', cause: 'outage', simulated: true });
    expect(serviceResult(detail, 'kyc_aml')).toMatchObject({ availability: 'available', cause: null });
  });

  it('the decision record stores the bureau as unavailable with cause outage and simulated', async () => {
    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    const stored: { service_results: { creditBureau: Record<string, unknown> } }[] = await (await ownerConnection(testApp.app)).query(
      'SELECT service_results FROM decision_records WHERE application_id = $1',
      [detail.id],
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]?.service_results.creditBureau).toMatchObject({ status: 'unavailable', cause: 'outage', simulated: true });
  });

  it('the start-up mode is the mode in force, and the start-up mode is not recorded as a change', async () => {
    expect(faults.getMode('credit_bureau')).toBe('outage');
    for (const service of ['kyc_aml', 'core_banking', 'disbursement', 'e_signature'] as const) {
      expect(faults.getMode(service)).toBe('normal');
    }
    expect(await recordedChangeCount(testApp)).toBe(0);
  });

  it('Leo cannot switch the bureau back to normal: the next application is still referred for an outage', async () => {
    const attempt = await send(testApp, 'put', MODE_PATH, tokens.leo, { mode: 'normal' });

    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    expectProblem(attempt, 404, 'NOT_FOUND');
    expect(faults.getMode('credit_bureau')).toBe('outage');
    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'unavailable', cause: 'outage', simulated: true });
  });

  it('a second submission for another applicant is also affected, so the mode holds across requests', async () => {
    await submit(testApp, tokens.paolo, PERSONAS.maria);

    const second = await submit(testApp, tokens.paolo, PERSONAS.ramon);

    expect(serviceResult(second, 'credit_bureau')).toMatchObject({ availability: 'unavailable', cause: 'outage', simulated: true });
  });
});

describe('simulated-service-modes: Controls on, nothing changes', () => {
  // The unset case is covered by the config unit spec: createTestApp always sets SIM_CONTROLS_ENABLED.
  it.each([
    ['blank (the default under NODE_ENV=test)', ''],
    ['true', 'true'],
  ])('Leo reads the simulated services when the setting is %s: 200 with the five services', async (_name, value) => {
    const testApp = await createTestApp({ env: { ...NO_FAULT_MODES, SIM_CONTROLS_ENABLED: value } });
    try {
      await resetAndSeed(testApp.app);
      await signInEveryone(testApp);

      const response = await send(testApp, 'get', SERVICES_PATH, tokens.leo);

      expect(testApp.config.simulationControls).toEqual({ enabled: true });
      expect(response.status).toBe(200);
      const services = (response.body as SimulatedServiceModesView).services;
      expect(services.map((entry) => entry.service).sort()).toEqual(['core_banking', 'credit_bureau', 'disbursement', 'e_signature', 'kyc_aml']);
      expect(services.every((entry) => entry.simulated)).toBe(true);
    } finally {
      await testApp.app.close();
    }
  });

  it('the mode changes list and a mode change are served too, and the change applies and is recorded', async () => {
    const testApp = await createTestApp({ env: { ...NO_FAULT_MODES } });
    try {
      await resetAndSeed(testApp.app);
      await signInEveryone(testApp);

      const changes = await send(testApp, 'get', CHANGES_PATH, tokens.leo);
      const change = await send(testApp, 'put', MODE_PATH, tokens.leo, { mode: 'outage' });

      expect(changes.status).toBe(200);
      expect(change.status).toBe(200);
      expect(testApp.app.get(SimulatedServiceFaults).getMode('credit_bureau')).toBe('outage');
      expect(await recordedChangeCount(testApp)).toBe(1);
    } finally {
      await testApp.app.close();
    }
  });

  it('staff still get 403, not 404, on the endpoints while the controls are on', async () => {
    const testApp = await createTestApp({ env: { ...NO_FAULT_MODES } });
    try {
      await resetAndSeed(testApp.app);
      await signInEveryone(testApp);

      const response = await send(testApp, 'put', MODE_PATH, tokens.paolo, { mode: 'outage' });

      expect(response.status).toBe(403);
    } finally {
      await testApp.app.close();
    }
  });
});
