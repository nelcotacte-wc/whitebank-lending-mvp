import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { KYC_AML_PORT, type KycAmlPort, SIMULATED_E_SIGNATURE_PROVIDER } from '@whitebank-lending-mvp/contracts';
import type {
  ApplicationDetail,
  ServiceResultView,
  SimulatedServiceModeChangesView,
  SimulatedServiceModeChangeView,
  SimulatedServiceModesView,
  SimulatedServiceModeView,
} from '@whitebank-lending-mvp/core';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { v1 } from './support/api-paths';
import { clearApplications, PERSONAS, submit, submitRaw } from './support/decision-support';
import { expectProblem, invalidFields } from './support/problem';
import { createTestApp, ownerConnection, resetAndSeed, resetThrottles, signIn, STAFF, type TestApp } from './support/test-app';
import { bearer } from './support/tokens';

/**
 * AIM-9, task group 6: the simulated service modes through the HTTP API, from the Scenarios of the
 * simulated-service-modes, simulated-services and role-access specs. The endpoints are driven over HTTP;
 * SimulatedServiceFaults.setMode and the owner connection are used only to arrange a GIVEN or read a THEN.
 */
const SERVICES_PATH = v1('/admin/simulated-services');
const CHANGES_PATH = `${SERVICES_PATH}/mode-changes`;
const modePath = (service: string): string => `${SERVICES_PATH}/${service}/mode`;
const SERVICE_TIMEOUT_MS = 500;
/** Every SIM_* mode blank, so a mode in the example env file cannot leak into a "no fault mode configured" start. */
const NO_FAULT_MODES = {
  SIM_CREDIT_BUREAU_MODE: '',
  SIM_KYC_AML_MODE: '',
  SIM_E_SIGNATURE_MODE: '',
  SIM_CORE_BANKING_MODE: '',
  SIM_DISBURSEMENT_MODE: '',
  SIM_SERVICE_TIMEOUT_MS: String(SERVICE_TIMEOUT_MS),
} as const;
const ALL_SERVICES = ['credit_bureau', 'kyc_aml', 'core_banking', 'disbursement', 'e_signature'] as const;
type Service = (typeof ALL_SERVICES)[number];
const NOT_CORE = ['credit_bureau', 'kyc_aml', 'disbursement', 'e_signature'] as const;
const PROVIDERS: Record<Service, string> = {
  credit_bureau: 'Simulated Credit Bureau',
  kyc_aml: 'Simulated KYC/AML Service',
  e_signature: SIMULATED_E_SIGNATURE_PROVIDER,
  core_banking: 'Simulated core banking',
  disbursement: 'Simulated disbursement',
};
/** The response body without its `instance`, which is the request path the caller itself sent. */
const bodyWithoutInstance = (text: string): string => JSON.stringify({ ...(JSON.parse(text) as Record<string, unknown>), instance: undefined });
/** Anything that would show mode data to a caller who may not see it. */
const MODE_DATA = /credit_bureau|kyc_aml|core_banking|allowedModes|startUpMode|"services"|"changes"|Simulated (Credit|KYC|core|disbursement|E-Sig)/i;

interface ModeChangeRow {
  readonly service: string;
  readonly from_mode: string;
  readonly to_mode: string;
  readonly source: string;
  readonly changed_by_user_id: string | null;
  readonly changed_by_role: string | null;
  readonly tenant_id: string;
  readonly changed_at: Date;
}

let testApp: TestApp;
let faults: SimulatedServiceFaults;
const tokens = {} as Record<'leo' | 'paolo' | 'rina' | 'ben' | 'marco' | 'ella', string>;

async function startApp(env: Record<string, string> = {}): Promise<TestApp> {
  return createTestApp({ env: { ...NO_FAULT_MODES, ...env } });
}

async function signInEveryone(app: TestApp): Promise<void> {
  app.clock.advanceSeconds(61);
  for (const [key, user] of Object.entries({
    leo: STAFF.leo,
    paolo: STAFF.paolo,
    rina: STAFF.rina,
    ben: STAFF.ben,
    marco: STAFF.marco,
    ella: STAFF.ella,
  })) {
    tokens[key as keyof typeof tokens] = (await signIn(app, user.email, user.console)).accessToken;
  }
}

async function recordedChanges(app: TestApp = testApp): Promise<ModeChangeRow[]> {
  return (await ownerConnection(app.app)).query(
    `SELECT service, from_mode, to_mode, source, changed_by_user_id, changed_by_role, tenant_id, changed_at
       FROM simulated_service_mode_changes ORDER BY changed_at, id`,
  );
}

async function clearRecordedChanges(app: TestApp = testApp): Promise<void> {
  await (await ownerConnection(app.app)).query('TRUNCATE simulated_service_mode_changes');
}

async function readServices(token: string, app: TestApp = testApp): Promise<SimulatedServiceModeView[]> {
  const response = await app.http().get(SERVICES_PATH).set(bearer(token));
  expect(response.status).toBe(200);
  return (response.body as SimulatedServiceModesView).services as SimulatedServiceModeView[];
}

async function readChanges(token: string, app: TestApp = testApp): Promise<SimulatedServiceModeChangeView[]> {
  const response = await app.http().get(CHANGES_PATH).set(bearer(token));
  expect(response.status).toBe(200);
  return (response.body as SimulatedServiceModeChangesView).changes as SimulatedServiceModeChangeView[];
}

function putMode(token: string | undefined, service: string, body?: unknown, app: TestApp = testApp) {
  const request = app.http().put(modePath(service));
  const authorised = token === undefined ? request : request.set(bearer(token));
  return body === undefined ? authorised : authorised.send(body as object);
}

async function modeOf(service: Service, app: TestApp = testApp): Promise<string | undefined> {
  return (await readServices(tokens.leo, app)).find((entry) => entry.service === service)?.mode;
}

const serviceResult = (detail: ApplicationDetail, key: ServiceResultView['service']): ServiceResultView => {
  const found = detail.decision.services.find((service) => service.service === key);
  if (!found) {
    throw new Error(`No ${key} result on the decision`);
  }
  return found;
};

function setEveryModeNormal(): void {
  for (const service of ALL_SERVICES) {
    faults.setMode(service, 'normal');
  }
}

beforeAll(async () => {
  testApp = await startApp();
  await resetAndSeed(testApp.app);
  faults = testApp.app.get(SimulatedServiceFaults);
  await signInEveryone(testApp);
});

beforeEach(async () => {
  // Each test starts with a clear mode-change limit (10 per administrator per minute).
  resetThrottles(testApp.app);
  setEveryModeNormal();
  await clearRecordedChanges();
  await clearApplications(testApp);
});

afterAll(async () => {
  setEveryModeNormal();
  await testApp.app.close();
});

describe('simulated-service-modes: the tenant administrator sees each service', () => {
  it('Leo reads the modes after a default start', async () => {
    const response = await testApp.http().get(SERVICES_PATH).set(bearer(tokens.leo));

    expect(response.status).toBe(200);
    const services = (response.body as SimulatedServiceModesView).services;
    expect(services.map((entry) => entry.service).sort()).toEqual([...ALL_SERVICES].sort());
    for (const entry of services) {
      expect(entry).toMatchObject({ simulated: true, mode: 'normal', startUpMode: 'normal', lastChange: null });
      expect(entry.name).toBe(PROVIDERS[entry.service]);
    }
    const allowed = (service: Service) => [...(services.find((entry) => entry.service === service)?.allowedModes ?? [])].sort();
    expect(allowed('core_banking')).toEqual(['normal', 'outage', 'timeout', 'timeout_after_commit']);
    for (const service of NOT_CORE) {
      expect(allowed(service)).toEqual(['normal', 'outage', 'timeout']);
    }
  });

  it('Leo reads the modes after a default start: the five services are listed once each', async () => {
    const services = await readServices(tokens.leo);

    expect(services).toHaveLength(5);
    expect(new Set(services.map((entry) => entry.service)).size).toBe(5);
  });

  it('Start-up mode differs from the default', async () => {
    const other = await startApp({ SIM_CORE_BANKING_MODE: 'timeout' });
    try {
      await resetAndSeed(other.app);
      await signInEveryone(other);

      const services = await readServices(tokens.leo, other);

      const core = services.find((entry) => entry.service === 'core_banking');
      expect(core).toMatchObject({ mode: 'timeout', startUpMode: 'timeout' });
      for (const entry of services.filter((candidate) => candidate.service !== 'core_banking')) {
        expect(entry).toMatchObject({ mode: 'normal', startUpMode: 'normal' });
      }
      expect(await recordedChanges(other)).toEqual([]);
    } finally {
      await other.app.close();
      await signInEveryone(testApp);
    }
  });
});

describe('simulated-service-modes: the tenant administrator changes a service mode while the API runs', () => {
  it('Bureau switched to outage, then an application is submitted', async () => {
    const changed = await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });
    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ service: 'credit_bureau', mode: 'outage', simulated: true });
    expect(detail.status).toBe('REFERRED');
    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'unavailable', cause: 'outage', simulated: true });
    expect(serviceResult(detail, 'kyc_aml')).toMatchObject({ availability: 'available', cause: null });
    const stored: { service_results: { creditBureau: Record<string, unknown>; kycAml: Record<string, unknown> } }[] = await (
      await ownerConnection(testApp.app)
    ).query('SELECT service_results FROM decision_records WHERE application_id = $1', [detail.id]);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.service_results.creditBureau).toMatchObject({ status: 'unavailable', cause: 'outage', simulated: true, provider: PROVIDERS.credit_bureau });
    expect(stored[0]?.service_results.kycAml).toMatchObject({ status: 'available' });
  });

  it('Bureau switched to outage leaves every other service in its mode', async () => {
    await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });

    const modes = Object.fromEntries((await readServices(tokens.leo)).map((entry) => [entry.service, entry.mode]));
    expect(modes).toEqual({ credit_bureau: 'outage', kyc_aml: 'normal', core_banking: 'normal', disbursement: 'normal', e_signature: 'normal' });
  });

  it('Bureau switched back to normal', async () => {
    await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });

    const back = await putMode(tokens.leo, 'credit_bureau', { mode: 'normal' });
    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ service: 'credit_bureau', mode: 'normal' });
    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'available', cause: null });
    expect(detail.status).toBe('AUTO_APPROVED');
  });

  it('Core banking switched to timeout after commit', async () => {
    const response = await putMode(tokens.leo, 'core_banking', { mode: 'timeout_after_commit' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ service: 'core_banking', mode: 'timeout_after_commit', simulated: true });
    const modes = Object.fromEntries((await readServices(tokens.leo)).map((entry) => [entry.service, entry.mode]));
    expect(modes).toEqual({
      credit_bureau: 'normal',
      kyc_aml: 'normal',
      core_banking: 'timeout_after_commit',
      disbursement: 'normal',
      e_signature: 'normal',
    });
  });

  it('Setting the mode a service already has', async () => {
    const response = await putMode(tokens.leo, 'e_signature', { mode: 'normal' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ service: 'e_signature', mode: 'normal' });
    expect(await recordedChanges()).toEqual([]);
    expect(await readChanges(tokens.leo)).toEqual([]);
  });

  it('Setting the mode a service already has after a change: the second identical request records nothing more', async () => {
    await putMode(tokens.leo, 'disbursement', { mode: 'timeout' });

    const again = await putMode(tokens.leo, 'disbursement', { mode: 'timeout' });

    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ mode: 'timeout' });
    expect(await recordedChanges()).toHaveLength(1);
  });

  it('every mode a service allows can be set, and each applies at once', async () => {
    for (const mode of ['timeout_after_commit', 'timeout', 'outage', 'normal']) {
      const response = await putMode(tokens.leo, 'core_banking', { mode });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ mode });
      expect(faults.getMode('core_banking')).toBe(mode);
    }
  });

  describe('A call already running keeps its mode', () => {
    let screen: jest.SpyInstance;

    afterEach(() => {
      screen?.mockRestore();
    });

    it('the running KYC/AML call still fails at its deadline with cause "timeout", and the next call is answered normally', async () => {
      faults.setMode('kyc_aml', 'timeout');
      const port: KycAmlPort = testApp.app.get(KYC_AML_PORT);
      const original = port.screen.bind(port);
      let callStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        callStarted = resolve;
      });
      // The real simulated service takes its mode as the call starts; the signal fires after that point.
      screen = jest.spyOn(port, 'screen').mockImplementation((request, options) => {
        const running = original(request, options);
        callStarted();
        return running;
      });
      const submittedAt = Date.now();
      let settled = false;
      const pending = submitRaw(testApp, tokens.paolo, PERSONAS.maria).then((response) => {
        settled = true;
        return response;
      });
      await started;

      const switched = await putMode(tokens.leo, 'kyc_aml', { mode: 'normal' });

      expect(switched.status).toBe(200);
      expect(switched.body).toMatchObject({ mode: 'normal' });
      expect(settled).toBe(false);
      const response = await pending;
      const elapsedMs = Date.now() - submittedAt;
      expect(response.status).toBe(201);
      const detail = response.body as ApplicationDetail;
      expect(serviceResult(detail, 'kyc_aml')).toMatchObject({ availability: 'unavailable', cause: 'timeout' });
      expect(elapsedMs).toBeGreaterThanOrEqual(SERVICE_TIMEOUT_MS - 50);

      await clearApplications(testApp);
      const next = await submit(testApp, tokens.paolo, PERSONAS.maria);
      expect(serviceResult(next, 'kyc_aml')).toMatchObject({ availability: 'available', cause: null });
    });
  });
});

describe('simulated-service-modes: only a service’s allowed modes are accepted', () => {
  it('Unknown mode', async () => {
    const response = await putMode(tokens.leo, 'credit_bureau', { mode: 'broken' });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('mode');
    expect(await modeOf('credit_bureau')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it.each([
    ['upper case', 'OUTAGE'],
    ['padded with a space', 'outage '],
    ['an empty string', ''],
    ['a number', 7],
    ['null', null],
    ['an object', { name: 'outage' }],
    ['an array', ['outage']],
    ['a boolean', true],
  ])('Unknown mode: %s is refused for mode and changes nothing', async (_name, mode) => {
    const response = await putMode(tokens.leo, 'credit_bureau', { mode });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('mode');
    expect(await modeOf('credit_bureau')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it.each(NOT_CORE)('Timeout after commit is only for core banking: %s refuses it', async (service) => {
    const response = await putMode(tokens.leo, service, { mode: 'timeout_after_commit' });

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('mode');
    expect(await modeOf(service)).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it('Timeout after commit is only for core banking: a service already in outage stays in outage when it is refused', async () => {
    faults.setMode('disbursement', 'outage');

    const response = await putMode(tokens.leo, 'disbursement', { mode: 'timeout_after_commit' });

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(await modeOf('disbursement')).toBe('outage');
    expect(await recordedChanges()).toEqual([]);
  });

  it('Missing mode and an extra field: a change for core banking with no mode', async () => {
    const response = await putMode(tokens.leo, 'core_banking', {});

    expect(invalidFields(expectProblem(response, 422, 'VALIDATION_FAILED'))).toContain('mode');
    expect(await modeOf('core_banking')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it('Missing mode and an extra field: a change for core banking with no body at all', async () => {
    const response = await putMode(tokens.leo, 'core_banking');

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(await modeOf('core_banking')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it('Missing mode and an extra field: a valid mode with an extra field `reason` is refused', async () => {
    const response = await putMode(tokens.leo, 'core_banking', { mode: 'outage', reason: 'demo' });

    const body = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(body)).toContain('reason');
    expect(await modeOf('core_banking')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it('Missing mode and an extra field: a field only, with no mode, is refused', async () => {
    const response = await putMode(tokens.leo, 'core_banking', { reason: 'demo' });

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(await modeOf('core_banking')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it('Unknown service', async () => {
    const response = await putMode(tokens.leo, 'payroll', { mode: 'outage' });

    expectProblem(response, 404, 'NOT_FOUND');
    expect((await readServices(tokens.leo)).every((entry) => entry.mode === 'normal')).toBe(true);
    expect(await recordedChanges()).toEqual([]);
  });

  it.each(['__proto__', 'constructor', 'toString', 'CREDIT_BUREAU', 'credit-bureau', 'mode-changes', 'hasOwnProperty'])(
    'Unknown service: %s is not a service and gets 404 NOT_FOUND',
    async (name) => {
      const response = await putMode(tokens.leo, name, { mode: 'outage' });

      expectProblem(response, 404, 'NOT_FOUND');
      expect(await recordedChanges()).toEqual([]);
    },
  );

  it('Unknown service: the problem body names no stack, SQL or file path', async () => {
    const response = await putMode(tokens.leo, 'payroll', { mode: 'outage' });

    expect(JSON.stringify(response.body)).not.toMatch(/node_modules|\.ts:\d+|\bat\s+\S+\s+\(|\bSELECT\b/);
  });
});

describe('simulated-service-modes: only the tenant administrator reads or changes modes', () => {
  const STAFF_KEYS = ['paolo', 'rina', 'ben', 'marco', 'ella'] as const;

  it.each(STAFF_KEYS)('Staff roles cannot change a mode: %s gets 403 ROLE_NOT_ALLOWED and the bureau stays normal', async (key) => {
    const response = await putMode(tokens[key], 'credit_bureau', { mode: 'outage' });

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(bodyWithoutInstance(response.text)).not.toMatch(MODE_DATA);
    expect(await modeOf('credit_bureau')).toBe('normal');
    expect(faults.getMode('credit_bureau')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it.each(STAFF_KEYS)('Staff roles cannot read modes or changes: %s gets 403 ROLE_NOT_ALLOWED on both reads, with no mode data', async (key) => {
    const list = await testApp.http().get(SERVICES_PATH).set(bearer(tokens[key]));
    const changes = await testApp.http().get(CHANGES_PATH).set(bearer(tokens[key]));

    for (const response of [list, changes]) {
      expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
      expect(bodyWithoutInstance(response.text)).not.toMatch(MODE_DATA);
    }
  });

  it('Staff roles cannot read modes or changes: a refusal hides existing changes too', async () => {
    await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });

    const changes = await testApp.http().get(CHANGES_PATH).set(bearer(tokens.paolo));

    expectProblem(changes, 403, 'ROLE_NOT_ALLOWED');
    expect(bodyWithoutInstance(changes.text)).not.toMatch(/outage|Leo Santiago|tenant_admin/);
  });

  it('Staff roles cannot change a mode: the role is refused before the body or the service is looked at', async () => {
    const badBody = await putMode(tokens.paolo, 'credit_bureau', { mode: 'broken', extra: 1 });
    const unknownService = await putMode(tokens.paolo, 'payroll', { mode: 'outage' });

    expectProblem(badBody, 403, 'ROLE_NOT_ALLOWED');
    expectProblem(unknownService, 403, 'ROLE_NOT_ALLOWED');
    expect(await recordedChanges()).toEqual([]);
  });

  it('No session', async () => {
    const response = await putMode(undefined, 'core_banking', { mode: 'outage' });

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    expect(bodyWithoutInstance(response.text)).not.toMatch(MODE_DATA);
    expect(await modeOf('core_banking')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it('No session: the two reads are 401 too, with no mode data', async () => {
    for (const path of [SERVICES_PATH, CHANGES_PATH]) {
      const response = await testApp.http().get(path);

      expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
      expect(bodyWithoutInstance(response.text)).not.toMatch(MODE_DATA);
    }
  });

  it.each(['garbage', 'a.b.c', 'Basic cGFvbG86c2VjcmV0'])('No session: an unusable credential "%s" is 401 and changes nothing', async (credential) => {
    const response = await testApp.http().put(modePath('core_banking')).set('Authorization', credential).send({ mode: 'outage' });

    expectProblem(response, 401, 'SESSION_INVALID');
    expect(await modeOf('core_banking')).toBe('normal');
    expect(await recordedChanges()).toEqual([]);
  });

  it('No session: a body that would be invalid still gets 401, not 422', async () => {
    const response = await putMode(undefined, 'core_banking', { mode: 'broken' });

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
  });
});

describe('simulated-service-modes: every mode change is recorded', () => {
  it('Leo’s change is recorded', async () => {
    const before = Date.now();
    await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });
    const after = Date.now();

    const [newest] = await readChanges(tokens.leo);
    expect(newest).toMatchObject({
      service: 'credit_bureau',
      fromMode: 'normal',
      toMode: 'outage',
      source: 'tenant_admin',
      changedBy: { userId: SEED_IDS.staff.leoSantiago, displayName: 'Leo Santiago', role: 'tenant_admin' },
    });
    const changedAt = Date.parse(String(newest?.changedAt));
    expect(changedAt).toBeGreaterThanOrEqual(before - 2000);
    expect(changedAt).toBeLessThanOrEqual(after + 2000);
    const rows = await recordedChanges();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenant_id: SEED_IDS.tenant,
      service: 'credit_bureau',
      from_mode: 'normal',
      to_mode: 'outage',
      source: 'tenant_admin',
      changed_by_user_id: SEED_IDS.staff.leoSantiago,
      changed_by_role: 'tenant_admin',
    });
  });

  it('Leo’s change is recorded: the service list carries it as that service’s last change', async () => {
    await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });

    const services = await readServices(tokens.leo);

    expect(services.find((entry) => entry.service === 'credit_bureau')?.lastChange).toMatchObject({ fromMode: 'normal', toMode: 'outage', source: 'tenant_admin' });
    expect(services.find((entry) => entry.service === 'kyc_aml')?.lastChange).toBeNull();
  });

  it('Leo’s change is recorded: a change to core banking from timeout_after_commit is recorded from that mode', async () => {
    faults.setMode('core_banking', 'timeout_after_commit');

    await putMode(tokens.leo, 'core_banking', { mode: 'normal' });

    expect(await recordedChanges()).toMatchObject([{ service: 'core_banking', from_mode: 'timeout_after_commit', to_mode: 'normal' }]);
  });

  it('Two changes arrive together', async () => {
    const [toOutage, toTimeout] = await Promise.all([
      putMode(tokens.leo, 'core_banking', { mode: 'outage' }),
      putMode(tokens.leo, 'core_banking', { mode: 'timeout' }),
    ]);

    expect(toOutage.status).toBe(200);
    expect(toTimeout.status).toBe(200);
    const rows = await recordedChanges();
    expect(rows).toHaveLength(2);
    const [first, second] = rows;
    expect(first?.from_mode).toBe('normal');
    expect(second?.from_mode).toBe(first?.to_mode);
    expect([first?.to_mode, second?.to_mode].sort()).toEqual(['outage', 'timeout']);
    expect(await modeOf('core_banking')).toBe(second?.to_mode);
  });

  it('Two changes arrive together: ten at once still form one unbroken chain ending in the live mode', async () => {
    const modes = ['outage', 'timeout', 'normal', 'timeout_after_commit', 'outage', 'normal', 'timeout', 'outage', 'timeout_after_commit', 'timeout'];

    const responses = await Promise.all(modes.map((mode) => putMode(tokens.leo, 'core_banking', { mode })));

    expect(responses.map((response) => response.status)).toEqual(modes.map(() => 200));
    const rows = await recordedChanges();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]?.from_mode).toBe('normal');
    rows.slice(1).forEach((row, index) => expect(row.from_mode).toBe(rows[index]?.to_mode));
    rows.forEach((row) => expect(row.from_mode).not.toBe(row.to_mode));
    expect(await modeOf('core_banking')).toBe(rows[rows.length - 1]?.to_mode);
  });

  it('Two changes arrive together: changes to two different services do not wait for or disturb each other', async () => {
    const [bureau, kyc] = await Promise.all([putMode(tokens.leo, 'credit_bureau', { mode: 'outage' }), putMode(tokens.leo, 'kyc_aml', { mode: 'timeout' })]);

    expect(bureau.status).toBe(200);
    expect(kyc.status).toBe(200);
    const rows = await recordedChanges();
    expect(rows.map((row) => [row.service, row.from_mode, row.to_mode]).sort()).toEqual([
      ['credit_bureau', 'normal', 'outage'],
      ['kyc_aml', 'normal', 'timeout'],
    ]);
  });
});

describe('simulated-service-modes: the mode-change record is readable by the tenant administrator', () => {
  it('Leo reads the mode changes', async () => {
    await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });
    await putMode(tokens.leo, 'credit_bureau', { mode: 'normal' });

    const response = await testApp.http().get(CHANGES_PATH).set(bearer(tokens.leo));

    expect(response.status).toBe(200);
    const changes = (response.body as SimulatedServiceModeChangesView).changes;
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ service: 'credit_bureau', fromMode: 'outage', toMode: 'normal', source: 'tenant_admin' });
    expect(changes[1]).toMatchObject({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', source: 'tenant_admin' });
    for (const change of changes) {
      expect(change.changedBy).toMatchObject({ userId: SEED_IDS.staff.leoSantiago, displayName: 'Leo Santiago', role: 'tenant_admin' });
      expect(Number.isNaN(Date.parse(change.changedAt))).toBe(false);
    }
    expect(Date.parse(changes[0]?.changedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(changes[1]?.changedAt ?? ''));
  });

  it('Leo reads the mode changes: with none recorded the list is empty, not an error', async () => {
    const response = await testApp.http().get(CHANGES_PATH).set(bearer(tokens.leo));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ changes: [] });
  });

  it('Leo reads the mode changes: at most the newest 50, newest first', async () => {
    for (let index = 0; index < 52; index += 1) {
      // 52 changes are more than the limit of 10 per minute allows, so move the clock past the window every 10 requests.
      if (index % 10 === 0) {
        testApp.clock.advanceSeconds(61);
      }
      expect((await putMode(tokens.leo, 'credit_bureau', { mode: index % 2 === 0 ? 'outage' : 'normal' })).status).toBe(200);
    }

    const changes = await readChanges(tokens.leo);

    expect(changes).toHaveLength(50);
    expect(changes[0]).toMatchObject({ fromMode: 'outage', toMode: 'normal' });
    const times = changes.map((change) => Date.parse(change.changedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(await recordedChanges()).toHaveLength(52);
  });

  it('Leo reads the mode changes: entries of another tenant are not listed', async () => {
    const owner = await ownerConnection(testApp.app);
    const [other]: { id: string }[] = await owner.query("INSERT INTO tenants (code, name) VALUES ('other-bank', 'Other Bank') RETURNING id");
    try {
      await owner.query(
        `INSERT INTO simulated_service_mode_changes (service, from_mode, to_mode, source, tenant_id)
         VALUES ('kyc_aml', 'normal', 'outage', 'start_up', $1)`,
        [other?.id],
      );
      await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });

      const changes = await readChanges(tokens.leo);
      const services = await readServices(tokens.leo);

      expect(changes.map((change) => change.service)).toEqual(['credit_bureau']);
      expect(services.find((entry) => entry.service === 'kyc_aml')?.lastChange).toBeNull();
    } finally {
      await owner.query('TRUNCATE simulated_service_mode_changes');
      await owner.query('DELETE FROM tenants WHERE id = $1', [other?.id]);
    }
  });

  it("Leo reads the services: a service's lastChange is the tenant's newest entry for it, not the first and not another tenant's", async () => {
    const owner = await ownerConnection(testApp.app);
    const [other]: { id: string }[] = await owner.query("INSERT INTO tenants (code, name) VALUES ('other-bank', 'Other Bank') RETURNING id");
    try {
      await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });
      await putMode(tokens.leo, 'credit_bureau', { mode: 'normal' });
      // Newer than both of Leo's entries, for the same service, in a tenant Leo does not belong to.
      await owner.query(
        `INSERT INTO simulated_service_mode_changes (service, from_mode, to_mode, source, tenant_id, changed_at)
         VALUES ('credit_bureau', 'normal', 'timeout', 'start_up', $1, now() + interval '1 hour')`,
        [other?.id],
      );

      const services = await readServices(tokens.leo);

      const bureau = services.find((entry) => entry.service === 'credit_bureau');
      expect(bureau?.lastChange).toMatchObject({ fromMode: 'outage', toMode: 'normal', source: 'tenant_admin' });
      expect(services.filter((entry) => entry.service !== 'credit_bureau').every((entry) => entry.lastChange === null)).toBe(true);
    } finally {
      await owner.query('TRUNCATE simulated_service_mode_changes');
      await owner.query('DELETE FROM tenants WHERE id = $1', [other?.id]);
    }
  });

  it('Leo reads the mode changes: a refused change leaves no entry in the list', async () => {
    await putMode(tokens.leo, 'credit_bureau', { mode: 'broken' });
    await putMode(tokens.leo, 'kyc_aml', { mode: 'timeout_after_commit' });
    await putMode(tokens.leo, 'payroll', { mode: 'outage' });

    expect(await readChanges(tokens.leo)).toEqual([]);
  });
});

describe('simulated-service-modes: a restart returns every service to its start-up mode', () => {
  /** Every API the restart helper started and the test has not closed; afterEach closes them. */
  const openApps: TestApp[] = [];

  /** Boots a first API on a clean database, runs `beforeStop` against it, stops it, and boots a second one. */
  async function restart(
    beforeStop: (first: TestApp) => Promise<void>,
    env: { first?: Record<string, string>; second?: Record<string, string> } = {},
  ): Promise<TestApp> {
    const first = await startApp(env.first);
    try {
      await resetAndSeed(first.app);
      await signInEveryone(first);
      await beforeStop(first);
    } finally {
      await first.app.close();
    }
    const second = await startApp(env.second);
    // Registered before any further step, so a failure below still closes it in afterEach.
    openApps.push(second);
    await signInEveryone(second);
    return second;
  }

  afterEach(async () => {
    await Promise.all(openApps.splice(0).map((app) => app.app.close()));
    await signInEveryone(testApp);
  });

  it('Restart after an outage was left on', async () => {
    const second = await restart(async (first) => {
      await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' }, first);
    });

    expect(await modeOf('credit_bureau', second)).toBe('normal');
    expect(second.app.get(SimulatedServiceFaults).getMode('credit_bureau')).toBe('normal');
    const [newest] = await readChanges(tokens.leo, second);
    expect(newest).toMatchObject({ service: 'credit_bureau', fromMode: 'outage', toMode: 'normal', source: 'start_up', changedBy: null });
    const rows = await recordedChanges(second);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ tenant_id: SEED_IDS.tenant, changed_by_user_id: null, changed_by_role: null, source: 'start_up' });
  });

  it('Restart after an outage was left on: a submission on the restarted API sees a normal bureau', async () => {
    const second = await restart(async (first) => {
      await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' }, first);
    });

    const detail = await submit(second, tokens.paolo, PERSONAS.maria);

    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'available', cause: null });
  });

  it('Restart after an outage was left on: every service that was left in a non-normal mode is reset and recorded', async () => {
    const second = await restart(async (first) => {
      await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' }, first);
      await putMode(tokens.leo, 'core_banking', { mode: 'timeout_after_commit' }, first);
      await putMode(tokens.leo, 'e_signature', { mode: 'timeout' }, first);
    });

    const services = await readServices(tokens.leo, second);
    const startUp = (await recordedChanges(second)).filter((row) => row.source === 'start_up');

    expect(services.every((entry) => entry.mode === 'normal')).toBe(true);
    expect(startUp.map((row) => [row.service, row.from_mode, row.to_mode]).sort()).toEqual([
      ['core_banking', 'timeout_after_commit', 'normal'],
      ['credit_bureau', 'outage', 'normal'],
      ['e_signature', 'timeout', 'normal'],
    ]);
  });

  it('Restart after an outage was left on: the reset goes to a non-normal start-up mode when one is configured', async () => {
    const second = await restart(
      async (first) => {
        await putMode(tokens.leo, 'core_banking', { mode: 'timeout_after_commit' }, first);
      },
      { second: { SIM_CORE_BANKING_MODE: 'timeout' } },
    );

    expect(await modeOf('core_banking', second)).toBe('timeout');
    const [newest] = await readChanges(tokens.leo, second);
    expect(newest).toMatchObject({ service: 'core_banking', fromMode: 'timeout_after_commit', toMode: 'timeout', source: 'start_up', changedBy: null });
  });

  it('Restart after an outage was left on: each tenant gets its own reset entry', async () => {
    let otherTenantId = '';
    try {
      const second = await restart(async (first) => {
        const owner = await ownerConnection(first.app);
        const [other]: { id: string }[] = await owner.query("INSERT INTO tenants (code, name) VALUES ('other-bank', 'Other Bank') RETURNING id");
        otherTenantId = String(other?.id);
        await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' }, first);
      });

      const startUp = (await recordedChanges(second)).filter((row) => row.source === 'start_up');

      expect(startUp.map((row) => row.tenant_id).sort()).toEqual([SEED_IDS.tenant, otherTenantId].sort());
      expect(startUp.every((row) => row.service === 'credit_bureau' && row.from_mode === 'outage' && row.to_mode === 'normal')).toBe(true);
    } finally {
      if (otherTenantId !== '') {
        // The main app's owner connection: the apps of this test are closed in afterEach.
        const owner = await ownerConnection(testApp.app);
        await owner.query('TRUNCATE simulated_service_mode_changes');
        await owner.query('DELETE FROM tenants WHERE id = $1', [otherTenantId]);
      }
    }
  });

  it('Restart with nothing to reset', async () => {
    const second = await restart(async (first) => {
      await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' }, first);
      await putMode(tokens.leo, 'credit_bureau', { mode: 'normal' }, first);
    });

    const rows = await recordedChanges(second);

    expect(rows.map((row) => row.source)).toEqual(['tenant_admin', 'tenant_admin']);
    expect(await modeOf('credit_bureau', second)).toBe('normal');
  });

  it('Restart with nothing to reset: no change was ever recorded', async () => {
    const second = await restart(() => Promise.resolve());

    expect(await recordedChanges(second)).toEqual([]);
    expect(await readChanges(tokens.leo, second)).toEqual([]);
  });

  it('Restart with nothing to reset: a service left in its configured non-normal start-up mode is not reset', async () => {
    const second = await restart(
      async (first) => {
        await putMode(tokens.leo, 'core_banking', { mode: 'outage' }, first);
        await putMode(tokens.leo, 'core_banking', { mode: 'timeout' }, first);
      },
      { first: { SIM_CORE_BANKING_MODE: 'timeout' }, second: { SIM_CORE_BANKING_MODE: 'timeout' } },
    );

    expect((await recordedChanges(second)).filter((row) => row.source === 'start_up')).toEqual([]);
    expect(await modeOf('core_banking', second)).toBe('timeout');
  });

  it('Restart with nothing to reset: a second restart after a reset records nothing more', async () => {
    const second = await restart(async (first) => {
      await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' }, first);
    });
    await second.app.close();

    const third = await startApp();
    openApps.push(third);
    await signInEveryone(third);

    const rows = await recordedChanges(third);
    expect(rows.map((row) => row.source)).toEqual(['tenant_admin', 'start_up']);
  });
});

describe('simulated-services: fault modes', () => {
  it('Mode changed while the API runs', async () => {
    expect(testApp.config.simulatedServices.creditBureauMode).toBe('normal');

    const changed = await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });
    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    expect(changed.status).toBe(200);
    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'unavailable', cause: 'outage', simulated: true });
    const stored: { service_results: { creditBureau: Record<string, unknown> } }[] = await (await ownerConnection(testApp.app)).query(
      'SELECT service_results FROM decision_records WHERE application_id = $1',
      [detail.id],
    );
    expect(stored[0]?.service_results.creditBureau).toMatchObject({ status: 'unavailable', cause: 'outage' });
  });

  it('Mode changed while the API runs: a KYC/AML switch to timeout is applied to the next submission with no restart', async () => {
    await putMode(tokens.leo, 'kyc_aml', { mode: 'timeout' });

    const response = await submitRaw(testApp, tokens.paolo, PERSONAS.maria, randomUUID());

    expect(response.status).toBe(201);
    expect(serviceResult(response.body as ApplicationDetail, 'kyc_aml')).toMatchObject({ availability: 'unavailable', cause: 'timeout' });
  });

  it('Default mode: with no switch the next submission still answers normally after earlier switches were undone', async () => {
    await putMode(tokens.leo, 'credit_bureau', { mode: 'outage' });
    await putMode(tokens.leo, 'credit_bureau', { mode: 'normal' });

    const detail = await submit(testApp, tokens.paolo, PERSONAS.maria);

    expect(serviceResult(detail, 'credit_bureau')).toMatchObject({ availability: 'available' });
    expect(serviceResult(detail, 'kyc_aml')).toMatchObject({ availability: 'available' });
  });
});
