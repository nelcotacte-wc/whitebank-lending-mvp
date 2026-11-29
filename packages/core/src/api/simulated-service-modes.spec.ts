import {
  isSimulatedServiceModeName,
  isSimulatedServiceModeServiceName,
  SIMULATED_SERVICE_MODE_CHANGE_SOURCES,
  SIMULATED_SERVICE_MODE_NAMES,
  SIMULATED_SERVICE_MODE_SERVICE_NAMES,
} from './simulated-service-modes';

describe('simulated service mode lists', () => {
  it('names the five simulated services', () => {
    expect([...SIMULATED_SERVICE_MODE_SERVICE_NAMES].sort()).toEqual(['core_banking', 'credit_bureau', 'disbursement', 'e_signature', 'kyc_aml']);
  });

  it('names the four modes and the two change sources', () => {
    expect([...SIMULATED_SERVICE_MODE_NAMES]).toEqual(['normal', 'outage', 'timeout', 'timeout_after_commit']);
    expect([...SIMULATED_SERVICE_MODE_CHANGE_SOURCES]).toEqual(['tenant_admin', 'start_up']);
  });
});

describe('isSimulatedServiceModeServiceName', () => {
  it.each(SIMULATED_SERVICE_MODE_SERVICE_NAMES)('accepts %s', (name) => {
    expect(isSimulatedServiceModeServiceName(name)).toBe(true);
  });

  it.each(['', 'bureau', 'Credit_Bureau', 'toString', 5, null, undefined])('refuses %p', (value) => {
    expect(isSimulatedServiceModeServiceName(value)).toBe(false);
  });
});

describe('isSimulatedServiceModeName', () => {
  it.each(SIMULATED_SERVICE_MODE_NAMES)('accepts %s', (name) => {
    expect(isSimulatedServiceModeName(name)).toBe(true);
  });

  it.each(['', 'slow', 'NORMAL', 'constructor', 5, null, undefined])('refuses %p', (value) => {
    expect(isSimulatedServiceModeName(value)).toBe(false);
  });
});
