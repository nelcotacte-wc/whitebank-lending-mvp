import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CREDIT_BUREAU_PORT,
  type CreditBureauPort,
  type CreditBureauReport,
  E_SIGNATURE_PORT,
  type ESignaturePort,
  KYC_AML_PORT,
  type KycAmlPort,
  type KycAmlResult,
  type OfferSignature,
  ServiceUnavailableError,
} from './index';

const bureauReport: CreditBureauReport = {
  simulated: true,
  provider: 'Simulated credit bureau',
  reference: 'SIM-CB-0001',
  producedAt: '2026-11-28T00:00:00.000Z',
  fileDepth: 'full',
  tradeLines: 6,
  creditHistoryYears: 7,
  existingDefault: false,
  recentMissedPayment: false,
  monthlyObligations: '12000.00',
};

const kycResult: KycAmlResult = {
  simulated: true,
  provider: 'Simulated KYC/AML screening',
  reference: 'SIM-KYC-0001',
  producedAt: '2026-11-28T00:00:00.000Z',
  identityVerified: true,
  sanctionsMatch: null,
};

const offerSignature: OfferSignature = {
  simulated: true,
  provider: 'Simulated e-signature',
  signatureReference: 'SIM-ES-0A1B2C3D4E5F',
  signedAt: '2026-11-28T00:00:00.000Z',
};

describe('simulated labelling', () => {
  it('lets a result carry simulated: true', () => {
    expect(bureauReport.simulated).toBe(true);
    expect(kycResult.simulated).toBe(true);
  });

  it('does not compile a credit bureau report without simulated: true', () => {
    // @ts-expect-error a report without the simulated label must not type-check
    const report: CreditBureauReport = { ...bureauReport, simulated: undefined };
    expect(report.provider).toBe(bureauReport.provider);
  });

  it('does not compile a credit bureau report labelled simulated: false', () => {
    // @ts-expect-error only the literal true is allowed
    const report: CreditBureauReport = { ...bureauReport, simulated: false };
    expect(report.reference).toBe(bureauReport.reference);
  });

  it('does not compile a KYC/AML result without simulated: true', () => {
    // @ts-expect-error a result without the simulated label must not type-check
    const result: KycAmlResult = { ...kycResult, simulated: undefined };
    expect(result.provider).toBe(kycResult.provider);
  });

  it('does not compile an offer signature without simulated: true', () => {
    // @ts-expect-error a signature without the simulated label must not type-check
    const signature: OfferSignature = { ...offerSignature, simulated: undefined };
    expect(signature.provider).toBe(offerSignature.provider);
  });

  it('does not compile an offer signature labelled simulated: false', () => {
    // @ts-expect-error only the literal true is allowed
    const signature: OfferSignature = { ...offerSignature, simulated: false };
    expect(signature.signatureReference).toBe(offerSignature.signatureReference);
  });

  it('does not compile a bureau report whose amount is a number', () => {
    // @ts-expect-error money is a decimal string (ADR-001 R3)
    const report: CreditBureauReport = { ...bureauReport, monthlyObligations: 12000 };
    expect(report.tradeLines).toBe(6);
  });
});

describe('port contracts', () => {
  it('has a distinct injection token for each port', () => {
    expect(typeof CREDIT_BUREAU_PORT).toBe('symbol');
    expect(typeof KYC_AML_PORT).toBe('symbol');
    expect(typeof E_SIGNATURE_PORT).toBe('symbol');
    expect(CREDIT_BUREAU_PORT).not.toBe(KYC_AML_PORT);
    expect(E_SIGNATURE_PORT).not.toBe(KYC_AML_PORT);
    expect(E_SIGNATURE_PORT).not.toBe(CREDIT_BUREAU_PORT);
  });

  it('lets an e-signature implementation return a labelled signature', async () => {
    const eSignature: ESignaturePort = { sign: () => Promise.resolve(offerSignature) };

    await expect(
      eSignature.sign({
        tenantId: 't',
        idempotencyKey: 'k',
        signerReference: 'SYN-0001',
        documentReference: 'offer-1',
        documentFingerprint: 'f'.repeat(64),
      }),
    ).resolves.toMatchObject({ simulated: true, signatureReference: 'SIM-ES-0A1B2C3D4E5F' });
  });

  it('can be implemented by an object that returns labelled results', async () => {
    const bureau: CreditBureauPort = { getReport: () => Promise.resolve(bureauReport) };
    const kyc: KycAmlPort = { screen: () => Promise.resolve(kycResult) };
    const options = { signal: AbortSignal.timeout(1000) };

    await expect(bureau.getReport({ tenantId: 't', applicantId: 'a', customerRef: 'SYN-0001' }, options)).resolves.toMatchObject({
      simulated: true,
      reference: 'SIM-CB-0001',
    });
    await expect(kyc.screen({ tenantId: 't', applicantId: 'a', customerRef: 'SYN-0001' }, options)).resolves.toMatchObject({
      simulated: true,
    });
  });
});

describe('ServiceUnavailableError', () => {
  it.each(['outage', 'timeout'] as const)('records the service and the %s cause', (cause) => {
    const error = new ServiceUnavailableError('credit_bureau', cause);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ServiceUnavailableError');
    expect(error.service).toBe('credit_bureau');
    expect(error.cause).toBe(cause);
    expect(error.message).toContain(cause);
  });

  it('refuses a cause other than outage or timeout at compile time', () => {
    // @ts-expect-error only 'outage' and 'timeout' are causes
    const error = new ServiceUnavailableError('kyc_aml', 'broken');
    expect(error.service).toBe('kyc_aml');
  });
});

describe('the contracts package', () => {
  const sources = readdirSync(__dirname).filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'));

  it.each(sources)('%s imports nothing from outside this package', (file) => {
    const imports = [...readFileSync(join(__dirname, file), 'utf8').matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    for (const specifier of imports) {
      expect(specifier).toMatch(/^\.\/[a-z-.]+$/);
    }
  });
});
