import { type ServiceName, SIMULATED_SERVICE_FAULT_MODES, SIMULATED_SERVICE_MODE_SWITCH } from './index';

const SERVICES: readonly ServiceName[] = ['credit_bureau', 'kyc_aml', 'core_banking', 'disbursement', 'e_signature'];

describe('SIMULATED_SERVICE_FAULT_MODES', () => {
  it('lists the five simulated services', () => {
    expect(Object.keys(SIMULATED_SERVICE_FAULT_MODES).sort()).toEqual([...SERVICES].sort());
  });

  it.each(SERVICES)('lists normal, outage and timeout for %s', (service) => {
    expect(SIMULATED_SERVICE_FAULT_MODES[service]).toEqual(expect.arrayContaining(['normal', 'outage', 'timeout']));
  });

  it('lists timeout_after_commit for core banking only', () => {
    const withCommit = SERVICES.filter((s) => SIMULATED_SERVICE_FAULT_MODES[s].includes('timeout_after_commit'));
    expect(withCommit).toEqual(['core_banking']);
  });

  it('lists no mode twice for a service', () => {
    for (const service of SERVICES) {
      const modes = SIMULATED_SERVICE_FAULT_MODES[service];
      expect(new Set(modes).size).toBe(modes.length);
    }
  });
});

describe('SIMULATED_SERVICE_MODE_SWITCH', () => {
  it('is a symbol token', () => {
    expect(typeof SIMULATED_SERVICE_MODE_SWITCH).toBe('symbol');
  });
});
