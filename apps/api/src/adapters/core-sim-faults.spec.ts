import type { ServiceName } from '@whitebank-lending-mvp/contracts';
import {
  CORE_BANKING_FAULT_MODES,
  FAULT_MODES,
  FaultModeNotAllowedError,
  isCoreBankingFaultMode,
  isFaultMode,
  SimulatedServiceFaults,
} from './simulated-service-faults';

const SERVICES: readonly ServiceName[] = ['credit_bureau', 'kyc_aml', 'core_banking', 'disbursement'];
const NON_CORE_SERVICES: readonly ServiceName[] = ['credit_bureau', 'kyc_aml', 'disbursement'];

describe('fault modes for the simulated core (simulated-core-banking spec)', () => {
  it('lists timeout_after_commit for core banking only', () => {
    expect(FAULT_MODES).toEqual(['normal', 'outage', 'timeout']);
    expect(CORE_BANKING_FAULT_MODES).toEqual(['normal', 'outage', 'timeout', 'timeout_after_commit']);
    expect(isFaultMode('timeout_after_commit')).toBe(false);
    expect(isCoreBankingFaultMode('timeout_after_commit')).toBe(true);
    expect(isCoreBankingFaultMode('broken')).toBe(false);
  });
});

describe('SimulatedServiceFaults defaults', () => {
  it('starts every one of the four services in normal when given no seed', () => {
    const faults = new SimulatedServiceFaults();

    for (const service of SERVICES) {
      expect(faults.getMode(service)).toBe('normal');
    }
  });

  it('leaves core banking and disbursement normal when the seed names only the bureau and KYC/AML', () => {
    const faults = new SimulatedServiceFaults({ credit_bureau: 'outage', kyc_aml: 'timeout' });

    expect(faults.getMode('credit_bureau')).toBe('outage');
    expect(faults.getMode('kyc_aml')).toBe('timeout');
    expect(faults.getMode('core_banking')).toBe('normal');
    expect(faults.getMode('disbursement')).toBe('normal');
  });

  it('keeps a seed for the new services and leaves the others normal', () => {
    const faults = new SimulatedServiceFaults({ core_banking: 'timeout_after_commit', disbursement: 'outage' });

    expect(faults.getMode('core_banking')).toBe('timeout_after_commit');
    expect(faults.getMode('disbursement')).toBe('outage');
    expect(faults.getMode('credit_bureau')).toBe('normal');
    expect(faults.getMode('kyc_aml')).toBe('normal');
  });
});

describe('SimulatedServiceFaults.setMode', () => {
  it('accepts timeout_after_commit for core banking', () => {
    const faults = new SimulatedServiceFaults();

    faults.setMode('core_banking', 'timeout_after_commit');

    expect(faults.getMode('core_banking')).toBe('timeout_after_commit');
  });

  it.each(NON_CORE_SERVICES)('refuses timeout_after_commit for %s and keeps its mode', (service) => {
    const faults = new SimulatedServiceFaults();

    expect(() => faults.setMode(service, 'timeout_after_commit')).toThrow(/only available for core_banking/);
    expect(faults.getMode(service)).toBe('normal');
  });

  it.each(NON_CORE_SERVICES)('refuses timeout_after_commit for %s with a FaultModeNotAllowedError', (service) => {
    const error = ((): unknown => {
      try {
        new SimulatedServiceFaults().setMode(service, 'timeout_after_commit');
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();

    expect(error).toBeInstanceOf(FaultModeNotAllowedError);
    expect(error).toMatchObject({ name: 'FaultModeNotAllowedError', service, mode: 'timeout_after_commit' });
  });

  it('refuses timeout_after_commit for any other service in the seed', () => {
    expect(() => new SimulatedServiceFaults({ disbursement: 'timeout_after_commit' })).toThrow(
      /only available for core_banking/,
    );
    expect(() => new SimulatedServiceFaults({ credit_bureau: 'timeout_after_commit' })).toThrow(
      /only available for core_banking/,
    );
  });

  it.each(FAULT_MODES)('accepts %s for every service', (mode) => {
    const faults = new SimulatedServiceFaults();

    for (const service of SERVICES) {
      faults.setMode(service, mode);
      expect(faults.getMode(service)).toBe(mode);
    }
  });
});
