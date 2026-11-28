import { toDecimal } from '@whitebank-lending-mvp/core';
import { offerAcceptanceFingerprint, offerDocumentFingerprint } from './offer-acceptance-fingerprint';
import { offerAcceptanceReason } from './offer-acceptance-reason';
import type { Offer } from './offer.entity';

const APPLICATION = 'a1000000-0000-4000-8000-000000000401';
const request = { version: 3, borrowerAccepted: true } as const;

describe('offerAcceptanceFingerprint', () => {
  it('is a SHA-256 hex digest that ignores the case of the application id', () => {
    expect(offerAcceptanceFingerprint(APPLICATION, request)).toMatch(/^[0-9a-f]{64}$/);
    expect(offerAcceptanceFingerprint(APPLICATION.toUpperCase(), request)).toBe(offerAcceptanceFingerprint(APPLICATION, request));
  });

  it('differs for another case or another version (the same key on another case is another request)', () => {
    const base = offerAcceptanceFingerprint(APPLICATION, request);

    expect(offerAcceptanceFingerprint('a1000000-0000-4000-8000-000000000402', request)).not.toBe(base);
    expect(offerAcceptanceFingerprint(APPLICATION, { ...request, version: 4 })).not.toBe(base);
  });
});

describe('offerDocumentFingerprint', () => {
  const offer = {
    id: 'o-1',
    amount: toDecimal('150000'),
    tenorMonths: 24,
    monthlyAddOnRate: toDecimal('1.2'),
    processingFeeRate: toDecimal('2'),
    interest: toDecimal('43200'),
    totalOfPayments: toDecimal('193200'),
    processingFee: toDecimal('3000'),
    regularInstalment: toDecimal('8050'),
    finalInstalment: toDecimal('8050'),
    instalmentCount: 24,
    quoteReference: 'SIM-QT-0123456789abcdef',
  } as unknown as Offer;

  it('is a SHA-256 hex digest, the same for the same figures', () => {
    expect(offerDocumentFingerprint(offer)).toMatch(/^[0-9a-f]{64}$/);
    expect(offerDocumentFingerprint({ ...offer })).toBe(offerDocumentFingerprint(offer));
  });

  it('writes amounts to their column scale, so 150000 and 150000.00 are one offer', () => {
    expect(offerDocumentFingerprint({ ...offer, amount: toDecimal('150000.00') })).toBe(offerDocumentFingerprint(offer));
  });

  it('changes when any figure changes', () => {
    const base = offerDocumentFingerprint(offer);

    expect(offerDocumentFingerprint({ ...offer, totalOfPayments: toDecimal('193200.01') })).not.toBe(base);
    expect(offerDocumentFingerprint({ ...offer, id: 'o-2' })).not.toBe(base);
  });
});

describe('offerAcceptanceReason', () => {
  it('names who recorded the acceptance and the simulated e-signature reference', () => {
    expect(offerAcceptanceReason('Paolo Tan', 'SIM-ES-0A1B2C3D4E5F')).toBe(
      'Offer accepted by the borrower, recorded by Paolo Tan. Simulated e-signature SIM-ES-0A1B2C3D4E5F.',
    );
  });
});
