import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CORE_BANKING_PORT,
  type CoreBankingPort,
  type CreateLoanAccountRequest,
  DISBURSEMENT_PORT,
  type Disbursement,
  type DisburseRequest,
  type DisbursementPort,
  type LoanAccount,
  type LoanQuote,
  type LoanQuoteRequest,
  ServiceRejectedError,
  type ServiceRejectionCode,
  ServiceUnavailableError,
  type SimulatedResult,
} from './index';

const account: LoanAccount = {
  simulated: true,
  provider: 'Simulated core banking',
  reference: 'SIM-LA-000001',
  accountNumber: 'SIM-LA-000001',
  externalReference: 'CASE-0001',
  borrowerReference: 'SYN-0001',
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6',
  processingFeeRatePercent: '2.0',
  interest: '69120.00',
  totalOfPayments: '189120.00',
  processingFee: '2400.00',
  valueDate: '2026-11-28',
  maturityDate: '2029-11-28',
  createdAt: '2026-11-28T00:00:00.000Z',
  schedule: [
    { instalmentNumber: 1, dueDate: '2026-12-28', instalment: '5253.33', principalPart: '3333.33', interestPart: '1920.00' },
  ],
};

const quote: LoanQuote = {
  simulated: true,
  provider: 'Simulated core banking',
  reference: 'SIM-QT-0123456789abcdef',
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6000',
  processingFeeRatePercent: '2.0000',
  interest: '69120.00',
  totalOfPayments: '189120.00',
  processingFee: '2400.00',
  valueDate: '2026-11-28',
  maturityDate: '2029-11-28',
  schedule: account.schedule,
};

const quoteRequest: LoanQuoteRequest = {
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6',
  processingFeeRatePercent: '2.0',
};

const disbursement: Disbursement = {
  simulated: true,
  provider: 'Simulated disbursement',
  reference: 'SIM-DB-000001',
  accountNumber: 'SIM-LA-000001',
  amount: '117600.00',
  destinationAccount: '100200300401',
  disbursedAt: '2026-11-28T00:00:00.000Z',
};

const request: CreateLoanAccountRequest = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  idempotencyKey: '00000000-0000-4000-8000-000000000002',
  externalReference: 'CASE-0001',
  borrowerReference: 'SYN-0001',
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6',
  processingFeeRatePercent: '2.0',
};

describe('simulated labelling of core banking and disbursement results', () => {
  it('lets a loan account and a disbursement carry simulated: true', () => {
    const results: SimulatedResult[] = [account, disbursement];
    expect(results.every((result) => result.simulated)).toBe(true);
  });

  it('does not compile a loan account without simulated: true', () => {
    // @ts-expect-error a loan account without the simulated label must not type-check
    const result: LoanAccount = { ...account, simulated: undefined };
    expect(result.accountNumber).toBe(account.accountNumber);
  });

  it('does not compile a loan account labelled simulated: false', () => {
    // @ts-expect-error only the literal true is allowed
    const result: LoanAccount = { ...account, simulated: false };
    expect(result.reference).toBe(account.reference);
  });

  it('does not compile a disbursement without simulated: true', () => {
    // @ts-expect-error a disbursement without the simulated label must not type-check
    const result: Disbursement = { ...disbursement, simulated: undefined };
    expect(result.reference).toBe(disbursement.reference);
  });

  it('does not compile a disbursement labelled simulated: false', () => {
    // @ts-expect-error only the literal true is allowed
    const result: Disbursement = { ...disbursement, simulated: false };
    expect(result.amount).toBe(disbursement.amount);
  });

  it('does not compile a loan account whose amount is a number', () => {
    // @ts-expect-error money is a decimal string (ADR-001 R3)
    const result: LoanAccount = { ...account, principal: 120000 };
    expect(result.tenorMonths).toBe(36);
  });

  it('does not compile a disbursement request whose amount is a number', () => {
    const destinationAccount = '100200300401';
    // @ts-expect-error money is a decimal string (ADR-001 R3)
    const body: DisburseRequest = { ...request, accountNumber: 'SIM-LA-000001', amount: 117600, destinationAccount };
    expect(body.tenantId).toBe(request.tenantId);
  });

  it('does not compile a disbursement request without destinationAccount', () => {
    const { tenantId, idempotencyKey } = request;
    // @ts-expect-error destinationAccount is required (ADR-003 R6, design D10)
    const body: DisburseRequest = { tenantId, idempotencyKey, accountNumber: 'SIM-LA-000001', amount: '117600.00' };
    expect(body.tenantId).toBe(tenantId);
  });

  it('does not compile a disbursement without destinationAccount', () => {
    // @ts-expect-error a disbursement result names the account it paid
    const result: Disbursement = { simulated: true, provider: 'Simulated disbursement', reference: 'SIM-DB-000001', accountNumber: 'SIM-LA-000001', amount: '117600.00', disbursedAt: '2026-11-28T00:00:00.000Z' };
    expect(result.reference).toBe(disbursement.reference);
  });

  it('compiles a disbursement request that carries a destinationAccount', () => {
    const body: DisburseRequest = {
      tenantId: request.tenantId,
      idempotencyKey: request.idempotencyKey,
      accountNumber: 'SIM-LA-000001',
      amount: '117600.00',
      destinationAccount: '100200300401',
    };
    expect(body.destinationAccount).toBe('100200300401');
  });
});

describe('LoanQuote', () => {
  it('carries simulated, provider and reference as a SimulatedResult', () => {
    const result: SimulatedResult = quote;
    expect(result).toMatchObject({ simulated: true, provider: 'Simulated core banking', reference: quote.reference });
  });

  it('does not compile a quote without simulated: true', () => {
    // @ts-expect-error a quote without the simulated label must not type-check
    const result: LoanQuote = { ...quote, simulated: undefined };
    expect(result.reference).toBe(quote.reference);
  });

  it('does not compile a quote without a provider', () => {
    // @ts-expect-error a quote names the service that produced it
    const result: LoanQuote = { ...quote, provider: undefined };
    expect(result.reference).toBe(quote.reference);
  });

  it('does not compile a quote without a reference', () => {
    // @ts-expect-error a quote carries its reference
    const result: LoanQuote = { ...quote, reference: undefined };
    expect(result.provider).toBe(quote.provider);
  });

  it('does not compile a quote whose amount is a number', () => {
    // @ts-expect-error money is a decimal string (ADR-001 R3)
    const result: LoanQuote = { ...quote, interest: 69120 };
    expect(result.tenorMonths).toBe(36);
  });

  it('does not compile a quote request that carries a tenant or a key', () => {
    // @ts-expect-error a quote request holds the terms only
    const body: LoanQuoteRequest = { ...quoteRequest, tenantId: request.tenantId };
    expect(body.principal).toBe('120000.00');
  });
});

describe('port contracts', () => {
  it('has a distinct injection token for each port', () => {
    expect(typeof CORE_BANKING_PORT).toBe('symbol');
    expect(typeof DISBURSEMENT_PORT).toBe('symbol');
    expect(CORE_BANKING_PORT).not.toBe(DISBURSEMENT_PORT);
  });

  it('can be implemented by objects that return labelled results', async () => {
    const core: CoreBankingPort = {
      createLoanAccount: () => Promise.resolve(account),
      findLoanAccount: () => Promise.resolve(null),
      quote: () => Promise.resolve(quote),
    };
    const payout: DisbursementPort = { disburse: () => Promise.resolve(disbursement) };
    const options = { signal: AbortSignal.timeout(1000) };

    await expect(core.createLoanAccount(request, options)).resolves.toMatchObject({ simulated: true, reference: 'SIM-LA-000001' });
    await expect(core.quote(quoteRequest, options)).resolves.toMatchObject({ simulated: true, reference: 'SIM-QT-0123456789abcdef' });
    await expect(core.findLoanAccount({ tenantId: request.tenantId, accountNumber: 'SIM-LA-999999' })).resolves.toBeNull();
    await expect(
      payout.disburse({ tenantId: request.tenantId, idempotencyKey: request.idempotencyKey, accountNumber: 'SIM-LA-000001', amount: '117600.00', destinationAccount: '100200300401' }),
    ).resolves.toMatchObject({ simulated: true, reference: 'SIM-DB-000001' });
  });
});

describe('ServiceUnavailableError for the new services', () => {
  it.each(['core_banking', 'disbursement'] as const)('records %s as the service', (service) => {
    const error = new ServiceUnavailableError(service, 'outage');

    expect(error.service).toBe(service);
    expect(error.cause).toBe('outage');
  });
});

describe('ServiceRejectedError', () => {
  const codes: ServiceRejectionCode[] = [
    'INVALID_REQUEST',
    'IDEMPOTENCY_KEY_REUSED',
    'ALREADY_BOOKED',
    'ACCOUNT_NOT_FOUND',
    'ALREADY_DISBURSED',
  ];

  it.each(codes)('records the service, the %s code and the details', (code) => {
    const error = new ServiceRejectedError('core_banking', code, { fields: ['principal'], existingReference: 'SIM-LA-000001' });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ServiceRejectedError');
    expect(error.service).toBe('core_banking');
    expect(error.code).toBe(code);
    expect(error.details).toEqual({ fields: ['principal'], existingReference: 'SIM-LA-000001' });
    expect(error.message).toContain(code);
  });

  it('defaults the details to an empty object', () => {
    const error = new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED');

    expect(error.service).toBe('disbursement');
    expect(error.details).toEqual({});
  });

  it('is not a ServiceUnavailableError: the service answered, so a retry will not help', () => {
    expect(new ServiceRejectedError('disbursement', 'ACCOUNT_NOT_FOUND')).not.toBeInstanceOf(ServiceUnavailableError);
  });

  it('refuses a code outside the list at compile time', () => {
    // @ts-expect-error only the listed codes exist
    const error = new ServiceRejectedError('core_banking', 'BROKEN');
    expect(error.code).toBe('BROKEN');
  });

  it('refuses a service that is not simulated at compile time', () => {
    // @ts-expect-error only the four simulated services are names
    const error = new ServiceRejectedError('real_bank', 'INVALID_REQUEST');
    expect(error.service).toBe('real_bank');
  });
});

describe('the new contract files', () => {
  const sources = readdirSync(__dirname).filter(
    (file) =>
      ['core-banking.port.ts', 'disbursement.port.ts', 'simulated-result.ts', 'service-rejected.error.ts'].includes(file),
  );

  it('are all present', () => {
    expect(sources).toHaveLength(4);
  });

  it.each(sources)('%s imports nothing from outside this package', (file) => {
    const imports = [...readFileSync(join(__dirname, file), 'utf8').matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    for (const specifier of imports) {
      expect(specifier).toMatch(/^\.\/[a-z-.]+$/);
    }
  });
});
