import type { ApplicationDetail, ServiceResultView } from '@whitebank-lending-mvp/core';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { clearApplications, PERSONAS, readCase, submit, submitRaw } from './support/decision-support';
import { createTestApp, ownerConnection, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

/** Task 6.6, part B: the simulated services through the HTTP API. Each fault mode is set when the app starts, as in production. */

interface Started {
  readonly testApp: TestApp;
  readonly paolo: string;
}

const started: TestApp[] = [];

async function startApi(env: Record<string, string>): Promise<Started> {
  const testApp = await createTestApp({ env });
  started.push(testApp);
  await resetAndSeed(testApp.app);
  await clearApplications(testApp);
  testApp.clock.advanceSeconds(61);
  const paolo = (await signIn(testApp, STAFF.paolo.email, STAFF.paolo.console)).accessToken;
  return { testApp, paolo };
}

afterEach(async () => {
  await Promise.all(started.splice(0).map((testApp) => testApp.app.close()));
});

const serviceOf = (detail: ApplicationDetail, key: ServiceResultView['service']): ServiceResultView => {
  const found = detail.decision.services.find((service) => service.service === key);
  if (!found) {
    throw new Error(`No ${key} result on the decision`);
  }
  return found;
};

describe('simulated services: labels', () => {
  it('every service result in the submit response, the case read and the decision is marked simulated with the service name and provider', async () => {
    const { testApp, paolo } = await startApi({});
    const created = await submit(testApp, paolo, PERSONAS.maria);
    const reread = await readCase(testApp, paolo, created.id);

    for (const detail of [created, reread]) {
      expect(detail.decision.services).toHaveLength(2);
      expect(detail.decision.services.every((service) => service.simulated === true)).toBe(true);
      expect(serviceOf(detail, 'credit_bureau')).toMatchObject({ serviceName: 'Credit bureau', provider: 'Simulated Credit Bureau' });
      expect(serviceOf(detail, 'kyc_aml')).toMatchObject({ serviceName: 'KYC/AML screening', provider: 'Simulated KYC/AML Service' });
    }
  });

  it("Ramon's sanctions match is labelled as the simulated sanctions list", async () => {
    const { testApp, paolo } = await startApi({});

    const detail = await submit(testApp, paolo, PERSONAS.ramon);

    const kyc = serviceOf(detail, 'kyc_aml');
    expect(kyc.simulated).toBe(true);
    expect(kyc.details).toMatchObject({ identityVerified: true, sanctionsMatch: true, sanctionsList: 'Simulated sanctions list' });
    expect(typeof kyc.details.sanctionsEntry).toBe('string');
  });

  it('a failed service call is still labelled simulated with the service name', async () => {
    const { testApp, paolo } = await startApi({ SIM_CREDIT_BUREAU_MODE: 'outage' });

    const detail = await submit(testApp, paolo, PERSONAS.maria);

    expect(serviceOf(detail, 'credit_bureau')).toMatchObject({ simulated: true, serviceName: 'Credit bureau', availability: 'unavailable' });
  });

  it('a failed service call is stored labelled in the raw decision record: simulated, its provider and the time', async () => {
    const { testApp, paolo } = await startApi({ SIM_CREDIT_BUREAU_MODE: 'outage' });

    const detail = await submit(testApp, paolo, PERSONAS.maria);

    const owner = await ownerConnection(testApp.app);
    const rows: { service_results: { creditBureau: Record<string, unknown>; kycAml: Record<string, unknown> } }[] = await owner.query(
      'SELECT service_results FROM decision_records WHERE application_id = $1',
      [detail.id],
    );
    expect(rows).toHaveLength(1);
    const stored = rows[0]?.service_results;
    expect(stored?.creditBureau).toEqual({
      status: 'unavailable',
      cause: 'outage',
      simulated: true,
      provider: 'Simulated Credit Bureau',
      at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect(Number.isNaN(Date.parse(String(stored?.creditBureau.at)))).toBe(false);
    expect(stored?.kycAml).toMatchObject({ status: 'available', result: { simulated: true, provider: 'Simulated KYC/AML Service' } });
  });
});

describe('simulated services: fault modes', () => {
  it('bureau in outage: the bureau call is unavailable with cause "outage", the KYC/AML call is unaffected, and the answer is immediate', async () => {
    const { testApp, paolo } = await startApi({ SIM_CREDIT_BUREAU_MODE: 'outage', SIM_SERVICE_TIMEOUT_MS: '2000' });

    const startedAt = Date.now();
    const detail = await submit(testApp, paolo, PERSONAS.maria);
    const elapsedMs = Date.now() - startedAt;

    expect(serviceOf(detail, 'credit_bureau')).toMatchObject({ availability: 'unavailable', cause: 'outage' });
    expect(serviceOf(detail, 'kyc_aml')).toMatchObject({ availability: 'available', cause: null });
    expect(elapsedMs).toBeLessThan(1500);
  });

  it('KYC/AML in timeout with a 2 second service timeout: abandoned after about 2 seconds, cause "timeout", and the case is still decided', async () => {
    const { testApp, paolo } = await startApi({ SIM_KYC_AML_MODE: 'timeout', SIM_SERVICE_TIMEOUT_MS: '2000' });

    const startedAt = Date.now();
    const response = await submitRaw(testApp, paolo, PERSONAS.maria);
    const elapsedMs = Date.now() - startedAt;

    expect(response.status).toBe(201);
    const detail = response.body as ApplicationDetail;
    expect(serviceOf(detail, 'kyc_aml')).toMatchObject({ availability: 'unavailable', cause: 'timeout' });
    expect(serviceOf(detail, 'credit_bureau')).toMatchObject({ availability: 'available', cause: null });
    expect(detail.status).toBe('REFERRED');
    expect(detail.decision.reasons.map((reason) => reason.code)).toEqual(['REF_KYC_AML_UNAVAILABLE']);
    expect(elapsedMs).toBeGreaterThanOrEqual(1900);
    expect(elapsedMs).toBeLessThan(6000);
  });

  it('both services in timeout wait for one timeout, not two, because the calls run together', async () => {
    const { testApp, paolo } = await startApi({ SIM_CREDIT_BUREAU_MODE: 'timeout', SIM_KYC_AML_MODE: 'timeout', SIM_SERVICE_TIMEOUT_MS: '500' });

    const startedAt = Date.now();
    const detail = await submit(testApp, paolo, PERSONAS.maria);
    const elapsedMs = Date.now() - startedAt;

    expect(detail.status).toBe('REFERRED');
    expect(elapsedMs).toBeGreaterThanOrEqual(480);
    expect(elapsedMs).toBeLessThan(950);
  });

  it('default mode: with no fault mode configured both services answer normally and the timeout is 3000 ms', async () => {
    const { testApp, paolo } = await startApi({ SIM_CREDIT_BUREAU_MODE: '', SIM_KYC_AML_MODE: '', SIM_SERVICE_TIMEOUT_MS: '' });

    const detail = await submit(testApp, paolo, PERSONAS.maria);

    const faults = testApp.app.get(SimulatedServiceFaults);
    expect(faults.getMode('credit_bureau')).toBe('normal');
    expect(faults.getMode('kyc_aml')).toBe('normal');
    expect(testApp.config.simulatedServices.timeoutMs).toBe(3000);
    expect(serviceOf(detail, 'credit_bureau')).toMatchObject({ availability: 'available', cause: null });
    expect(serviceOf(detail, 'kyc_aml')).toMatchObject({ availability: 'available', cause: null });
    expect(detail.status).toBe('AUTO_APPROVED');
  });

  it('the fault mode of one API instance does not leak into another instance', async () => {
    const outage = await startApi({ SIM_CREDIT_BUREAU_MODE: 'outage' });
    const normal = await startApi({});

    const fromNormal = await submit(normal.testApp, normal.paolo, PERSONAS.maria);

    expect(fromNormal.status).toBe('AUTO_APPROVED');
    expect(outage.testApp.app.get(SimulatedServiceFaults).getMode('credit_bureau')).toBe('outage');
  });
});
