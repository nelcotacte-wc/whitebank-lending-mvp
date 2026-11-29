import { ApplicationStatus, ConcurrentUpdateError, RecheckNotAvailableError, Role } from '@whitebank-lending-mvp/core';
import { ENGINE_VERSION } from '../decisioning/engine/decide';
import { assertRecheckable, recheckableServices, wasServiceUnavailable } from './recheck-rules';

// decision-recheck: "A loan officer re-checks the service that was unavailable" and
// "Only a loan officer re-checks, only an outage referral, from the current version".

const UP = { status: 'available', result: { simulated: true } };
const DOWN = { status: 'unavailable', cause: 'outage', simulated: true, provider: 'Simulated', at: '2026-11-28T01:00:00.000Z' };

function record(creditBureau: unknown, kycAml: unknown, engineVersion = ENGINE_VERSION) {
  return { engineVersion, serviceResults: { creditBureau, kycAml } };
}

describe('wasServiceUnavailable', () => {
  it('reads the named service only', () => {
    const bureauDown = record(DOWN, UP);
    expect(wasServiceUnavailable(bureauDown, 'credit_bureau')).toBe(true);
    expect(wasServiceUnavailable(bureauDown, 'kyc_aml')).toBe(false);
    const kycDown = record(UP, DOWN);
    expect(wasServiceUnavailable(kycDown, 'credit_bureau')).toBe(false);
    expect(wasServiceUnavailable(kycDown, 'kyc_aml')).toBe(true);
  });
});

describe('recheckableServices', () => {
  const officer = { role: Role.LoanOfficer, status: ApplicationStatus.Referred };

  it('offers the bureau when only the bureau was unavailable', () => {
    expect(recheckableServices({ ...officer, current: record(DOWN, UP) })).toEqual(['credit_bureau']);
  });

  it('offers KYC/AML when only KYC/AML was unavailable', () => {
    expect(recheckableServices({ ...officer, current: record(UP, DOWN) })).toEqual(['kyc_aml']);
  });

  it('offers both, bureau first, when both were unavailable', () => {
    expect(recheckableServices({ ...officer, current: record(DOWN, DOWN) })).toEqual(['credit_bureau', 'kyc_aml']);
  });

  it('offers nothing when both services answered (a referral on the answers is not an outage)', () => {
    expect(recheckableServices({ ...officer, current: record(UP, UP) })).toEqual([]);
  });

  it.each([Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor, Role.TenantAdmin])(
    'offers nothing to %s',
    (role) => {
      expect(recheckableServices({ role, status: ApplicationStatus.Referred, current: record(DOWN, DOWN) })).toEqual([]);
    },
  );

  it.each([
    ApplicationStatus.AutoApproved,
    ApplicationStatus.Recommended,
    ApplicationStatus.Approved,
    ApplicationStatus.AutoDeclined,
  ])('offers nothing on a %s case', (status) => {
    expect(recheckableServices({ role: Role.LoanOfficer, status, current: record(DOWN, DOWN) })).toEqual([]);
  });

  it('offers nothing when the record is from an engine version this build cannot replay', () => {
    expect(recheckableServices({ ...officer, current: record(DOWN, UP, 'engine-v0') })).toEqual([]);
  });
});

describe('assertRecheckable (decision-recheck: "Only a loan officer re-checks, only an outage referral, from the current version")', () => {
  const referred = { status: ApplicationStatus.Referred, version: 3 };
  const check = (overrides: Partial<Parameters<typeof assertRecheckable>[0]> = {}) =>
    assertRecheckable({
      application: referred,
      current: record(DOWN, UP),
      service: 'credit_bureau',
      requestedVersion: 3,
      ...overrides,
    });

  it('accepts a referred case at the sent version whose decision recorded the service as unavailable', () => {
    expect(() => check()).not.toThrow();
    expect(() => check({ current: record(UP, DOWN), service: 'kyc_aml' })).not.toThrow();
    expect(() => check({ current: record(DOWN, DOWN), service: 'kyc_aml' })).not.toThrow();
  });

  it.each([
    ApplicationStatus.AutoApproved,
    ApplicationStatus.AutoDeclined,
    ApplicationStatus.Recommended,
    ApplicationStatus.Approved,
    ApplicationStatus.Declined,
  ])('Case not referred: refuses a %s case with RECHECK_NOT_AVAILABLE', (status) => {
    expect(() => check({ application: { status, version: 3 } })).toThrow(RecheckNotAvailableError);
  });

  it('Referred, but the service answered: refuses with RECHECK_NOT_AVAILABLE', () => {
    expect(() => check({ current: record(UP, UP) })).toThrow(RecheckNotAvailableError);
  });

  it('refuses the service that answered even when the other was unavailable', () => {
    expect(() => check({ current: record(UP, DOWN), service: 'credit_bureau' })).toThrow(RecheckNotAvailableError);
    expect(() => check({ current: record(DOWN, UP), service: 'kyc_aml' })).toThrow(RecheckNotAvailableError);
  });

  it('refuses a record from an engine version this build cannot replay', () => {
    expect(() => check({ current: record(DOWN, UP, 'engine-v0') })).toThrow(RecheckNotAvailableError);
  });

  it('Re-checking from a stale page: refuses a version that is not the case version with CONCURRENT_UPDATE', () => {
    expect(() => check({ requestedVersion: 2 })).toThrow(ConcurrentUpdateError);
    expect(() => check({ requestedVersion: 4 })).toThrow(ConcurrentUpdateError);
  });

  it('answers the status first: a case that is not referred and stale reads RECHECK_NOT_AVAILABLE', () => {
    expect(() => check({ application: { status: ApplicationStatus.Recommended, version: 5 }, requestedVersion: 3 })).toThrow(
      RecheckNotAvailableError,
    );
  });

  it('answers the version before the service: a stale page on a service that answered reads CONCURRENT_UPDATE', () => {
    expect(() => check({ current: record(UP, UP), requestedVersion: 2 })).toThrow(ConcurrentUpdateError);
  });
});
