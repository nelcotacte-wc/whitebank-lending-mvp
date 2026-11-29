import { recheckFingerprint } from './recheck-fingerprint';

const APPLICATION = 'a1000000-0000-4000-8000-000000000401';
const request = { service: 'credit_bureau', version: 3 } as const;

describe('recheckFingerprint', () => {
  it('is a SHA-256 hex digest', () => {
    expect(recheckFingerprint(APPLICATION, request)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is the same for the same case, service and version', () => {
    expect(recheckFingerprint(APPLICATION, { ...request })).toBe(recheckFingerprint(APPLICATION, request));
  });

  it('ignores the case of the application id', () => {
    expect(recheckFingerprint(APPLICATION.toUpperCase(), request)).toBe(recheckFingerprint(APPLICATION, request));
  });

  it('Same key, different service: differs for the other service', () => {
    expect(recheckFingerprint(APPLICATION, { ...request, service: 'kyc_aml' })).not.toBe(
      recheckFingerprint(APPLICATION, request),
    );
  });

  it('differs for another version or another case', () => {
    const base = recheckFingerprint(APPLICATION, request);
    expect(recheckFingerprint(APPLICATION, { ...request, version: 4 })).not.toBe(base);
    expect(recheckFingerprint('a1000000-0000-4000-8000-000000000402', request)).not.toBe(base);
  });
});
