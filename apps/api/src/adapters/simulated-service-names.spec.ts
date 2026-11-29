import { SIMULATED_SERVICES } from '@whitebank-lending-mvp/base';
import {
  type FaultMode,
  type ServiceName,
  SIMULATED_CREDIT_BUREAU_PROVIDER,
  SIMULATED_E_SIGNATURE_PROVIDER,
  SIMULATED_KYC_AML_PROVIDER,
  SIMULATED_SERVICE_FAULT_MODES,
} from '@whitebank-lending-mvp/contracts';
import type { SimulatedServiceModeName, SimulatedServiceModeServiceName } from '@whitebank-lending-mvp/core';
import { CORE_BANKING_PROVIDER } from './core-banking/to-loan-account';
import { DISBURSEMENT_PROVIDER } from './disbursement/to-disbursement';

// packages/core cannot import packages/contracts, so it spells the service and mode names out. These
// assertions fail the type check (and so the build and this suite) when either side adds, drops or renames one.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const serviceNamesMatch: Equal<SimulatedServiceModeServiceName, ServiceName> = true;
const modeNamesMatch: Equal<SimulatedServiceModeName, FaultMode> = true;

describe('simulated service names the admin responses carry (AIM-9 task 4.3)', () => {
  const ADAPTER_PROVIDERS: Record<ServiceName, string> = {
    credit_bureau: SIMULATED_CREDIT_BUREAU_PROVIDER,
    kyc_aml: SIMULATED_KYC_AML_PROVIDER,
    e_signature: SIMULATED_E_SIGNATURE_PROVIDER,
    core_banking: CORE_BANKING_PROVIDER,
    disbursement: DISBURSEMENT_PROVIDER,
  };

  it.each(Object.entries(ADAPTER_PROVIDERS))('the provider name for %s is the one its adapter uses', (service, provider) => {
    expect(SIMULATED_SERVICES.find((entry) => entry.service === service)?.name).toBe(provider);
  });

  it('lists exactly the five services, once each', () => {
    expect(SIMULATED_SERVICES.map((entry) => entry.service).sort()).toEqual(Object.keys(ADAPTER_PROVIDERS).sort());
  });
});

describe('core and contracts agree on service and mode names', () => {
  it('the service names are the same set (checked by the type assertion above)', () => {
    expect(serviceNamesMatch).toBe(true);
    expect(Object.keys(SIMULATED_SERVICE_FAULT_MODES).sort()).toEqual(SIMULATED_SERVICES.map((entry) => entry.service).sort());
  });

  it('the mode names are the same set (checked by the type assertion above)', () => {
    expect(modeNamesMatch).toBe(true);
    const offered = new Set(Object.values(SIMULATED_SERVICE_FAULT_MODES).flat());
    expect([...offered].sort()).toEqual(['normal', 'outage', 'timeout', 'timeout_after_commit']);
  });
});
