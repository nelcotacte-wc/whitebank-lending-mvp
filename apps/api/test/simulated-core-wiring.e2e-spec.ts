import { CORE_BANKING_PORT, type CoreBankingPort, DISBURSEMENT_PORT, type DisbursementPort } from '@whitebank-lending-mvp/contracts';
import { SimulatedCoreBankingAdapter } from '../src/adapters/core-banking/simulated-core-banking.adapter';
import { SimulatedDisbursementAdapter } from '../src/adapters/disbursement/simulated-disbursement.adapter';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { createTestApp, type TestApp } from './support/test-app';

describe('simulated core: wiring', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp({ env: { SIM_CORE_BANKING_MODE: 'timeout_after_commit', SIM_DISBURSEMENT_MODE: 'outage' } });
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it('resolves the core banking port to the simulated adapter', () => {
    const port: CoreBankingPort = testApp.app.get(CORE_BANKING_PORT);

    expect(port).toBeInstanceOf(SimulatedCoreBankingAdapter);
  });

  it('resolves the disbursement port to the simulated adapter', () => {
    const port: DisbursementPort = testApp.app.get(DISBURSEMENT_PORT);

    expect(port).toBeInstanceOf(SimulatedDisbursementAdapter);
  });

  it('resolves one fault switch seeded from the configuration', () => {
    const faults = testApp.app.get(SimulatedServiceFaults);

    expect(faults.getMode('core_banking')).toBe('timeout_after_commit');
    expect(faults.getMode('disbursement')).toBe('outage');
  });

  it("Core banking's extra mode is allowed: the API started and only core banking is in timeout_after_commit", () => {
    const faults = testApp.app.get(SimulatedServiceFaults);

    expect(faults.getMode('core_banking')).toBe('timeout_after_commit');
    expect(faults.getMode('credit_bureau')).toBe('normal');
    expect(faults.getMode('kyc_aml')).toBe('normal');
  });
});
