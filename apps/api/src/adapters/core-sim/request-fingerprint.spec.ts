import type { CreateLoanAccountRequest, DisburseRequest, LoanQuoteRequest } from '@whitebank-lending-mvp/contracts';
import { fingerprintCreateLoanAccount, fingerprintDisburse, fingerprintQuote, quoteReference } from './request-fingerprint';

const request: CreateLoanAccountRequest = {
  tenantId: '11111111-1111-4111-8111-111111111111',
  idempotencyKey: '22222222-2222-4222-8222-222222222222',
  externalReference: 'APP-1001',
  borrowerReference: 'BORROWER-1',
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6000',
  processingFeeRatePercent: '2.0000',
};

describe('fingerprintCreateLoanAccount', () => {
  it('is 64 hex characters, the length the ledger column checks', () => {
    expect(fingerprintCreateLoanAccount(request)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same fingerprint for "120000" and "120000.00"', () => {
    expect(fingerprintCreateLoanAccount({ ...request, principal: '120000' })).toBe(fingerprintCreateLoanAccount(request));
  });

  it('gives the same fingerprint for rates written with fewer places', () => {
    expect(fingerprintCreateLoanAccount({ ...request, monthlyAddOnRatePercent: '1.6', processingFeeRatePercent: '2' })).toBe(
      fingerprintCreateLoanAccount(request),
    );
  });

  it('gives a different fingerprint for a different principal', () => {
    expect(fingerprintCreateLoanAccount({ ...request, principal: '150000.00' })).not.toBe(fingerprintCreateLoanAccount(request));
  });

  it.each([
    ['tenor', { tenorMonths: 24 }],
    ['monthly add-on rate', { monthlyAddOnRatePercent: '1.7' }],
    ['processing fee rate', { processingFeeRatePercent: '2.5' }],
    ['external reference', { externalReference: 'APP-1002' }],
    ['borrower reference', { borrowerReference: 'BORROWER-2' }],
  ])('gives a different fingerprint for a different %s', (_name, change) => {
    expect(fingerprintCreateLoanAccount({ ...request, ...change })).not.toBe(fingerprintCreateLoanAccount(request));
  });

  it('ignores the tenant and the idempotency key, which identify the request rather than describe it', () => {
    const other = { ...request, tenantId: '33333333-3333-4333-8333-333333333333', idempotencyKey: '44444444-4444-4444-8444-444444444444' };

    expect(fingerprintCreateLoanAccount(other)).toBe(fingerprintCreateLoanAccount(request));
  });
});

const disburse: DisburseRequest = {
  tenantId: '11111111-1111-4111-8111-111111111111',
  idempotencyKey: '22222222-2222-4222-8222-222222222222',
  accountNumber: 'SIM-LA-000001',
  amount: '117600.00',
  destinationAccount: '100200300401',
};

describe('fingerprintDisburse', () => {
  it('is 64 hex characters, the length the ledger column checks', () => {
    expect(fingerprintDisburse(disburse)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same fingerprint for "117600" and "117600.00"', () => {
    expect(fingerprintDisburse({ ...disburse, amount: '117600' })).toBe(fingerprintDisburse(disburse));
  });

  it('gives a different fingerprint for a different amount', () => {
    expect(fingerprintDisburse({ ...disburse, amount: '120000.00' })).not.toBe(fingerprintDisburse(disburse));
  });

  it('gives a different fingerprint for a different account', () => {
    expect(fingerprintDisburse({ ...disburse, accountNumber: 'SIM-LA-000002' })).not.toBe(fingerprintDisburse(disburse));
  });

  it('ignores the tenant and the idempotency key', () => {
    const other = { ...disburse, tenantId: '33333333-3333-4333-8333-333333333333', idempotencyKey: '44444444-4444-4444-8444-444444444444' };

    expect(fingerprintDisburse(other)).toBe(fingerprintDisburse(disburse));
  });
});

const terms: LoanQuoteRequest = {
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6000',
  processingFeeRatePercent: '2.0000',
};
const DAY = '2026-11-28';

describe('fingerprintQuote', () => {
  it('is 64 hex characters', () => {
    expect(fingerprintQuote(terms, DAY)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same fingerprint for "120000" and "120000.00" and for rates with fewer places', () => {
    const written = { ...terms, principal: '120000', monthlyAddOnRatePercent: '1.6', processingFeeRatePercent: '2' };

    expect(fingerprintQuote(written, DAY)).toBe(fingerprintQuote(terms, DAY));
  });

  it.each([
    ['principal', { principal: '150000.00' }],
    ['tenor', { tenorMonths: 24 }],
    ['monthly add-on rate', { monthlyAddOnRatePercent: '1.7' }],
    ['processing fee rate', { processingFeeRatePercent: '2.5' }],
  ])('gives a different fingerprint for another %s', (_term, change) => {
    expect(fingerprintQuote({ ...terms, ...change }, DAY)).not.toBe(fingerprintQuote(terms, DAY));
  });

  it('gives a different fingerprint for another day', () => {
    expect(fingerprintQuote(terms, '2026-11-29')).not.toBe(fingerprintQuote(terms, DAY));
  });
});

describe('quoteReference', () => {
  it('is "SIM-QT-" and 16 lowercase hex characters', () => {
    expect(quoteReference(terms, DAY)).toMatch(/^SIM-QT-[0-9a-f]{16}$/);
  });

  it('is the first 16 hex characters of the fingerprint', () => {
    expect(quoteReference(terms, DAY)).toBe(`SIM-QT-${fingerprintQuote(terms, DAY).slice(0, 16)}`);
  });

  it('gives the same reference for the same terms on the same day', () => {
    expect(quoteReference({ ...terms }, DAY)).toBe(quoteReference(terms, DAY));
  });

  it('gives the same reference when the principal is written "120000"', () => {
    expect(quoteReference({ ...terms, principal: '120000' }, DAY)).toBe(quoteReference(terms, DAY));
  });

  it('gives another reference for a different principal', () => {
    expect(quoteReference({ ...terms, principal: '150000.00' }, DAY)).not.toBe(quoteReference(terms, DAY));
  });

  it('gives another reference for a different day', () => {
    expect(quoteReference(terms, '2026-11-29')).not.toBe(quoteReference(terms, DAY));
  });
});
