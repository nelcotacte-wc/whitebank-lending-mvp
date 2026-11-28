import { fingerprintOf } from '../idempotency';
import { submitBookingFingerprint } from './submit-booking-fingerprint';

const ID = 'A1000000-0000-4000-8000-000000000401';
const body = { version: 4, destinationAccount: '100200300401' };

describe('submitBookingFingerprint (design D8)', () => {
  it('is the SHA-256 of the canonical action, case and body', () => {
    expect(submitBookingFingerprint(ID, body)).toBe(
      fingerprintOf({ action: 'submit', applicationId: ID.toLowerCase(), body: { version: 4, destinationAccount: '100200300401' } }),
    );
  });

  it('is the same for the same case and body, whatever the id casing', () => {
    expect(submitBookingFingerprint(ID, body)).toBe(submitBookingFingerprint(ID.toLowerCase(), { ...body }));
  });

  it.each([
    ['another case', 'a1000000-0000-4000-8000-000000000402', body],
    ['another destination', ID, { ...body, destinationAccount: '100200300499' }],
    ['another version', ID, { ...body, version: 5 }],
  ])('differs for %s', (_name, id, other) => {
    expect(submitBookingFingerprint(id, other)).not.toBe(submitBookingFingerprint(ID, body));
  });

  it('differs from a different action with the same case and body', () => {
    expect(submitBookingFingerprint(ID, body)).not.toBe(fingerprintOf({ action: 'check', applicationId: ID.toLowerCase(), body }));
  });
});
