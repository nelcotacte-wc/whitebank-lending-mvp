import {
  type CoreBankingPort,
  type LoanAccount,
  type PortCallOptions,
  ServiceRejectedError,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { LoanAccountReader } from './loan-account-reader';

const TIMEOUT_MS = 50;
const TENANT = 't-1';
const ACCOUNT_NUMBER = 'SIM-LA-000001';

function account(overrides: Partial<LoanAccount> = {}): LoanAccount {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: ACCOUNT_NUMBER,
    accountNumber: ACCOUNT_NUMBER,
    externalReference: 'app',
    borrowerReference: 'borrower',
    principal: '10000.00',
    tenorMonths: 2,
    monthlyAddOnRatePercent: '1.6',
    processingFeeRatePercent: '2',
    interest: '2000.00',
    totalOfPayments: '12000.00',
    processingFee: '200.00',
    valueDate: '2026-12-01',
    maturityDate: '2027-02-01',
    createdAt: '2026-12-01T00:00:00.000Z',
    schedule: [
      { instalmentNumber: 1, dueDate: '2027-01-01', instalment: '6000.00', principalPart: '5000.00', interestPart: '1000.00' },
      { instalmentNumber: 2, dueDate: '2027-02-01', instalment: '6000.00', principalPart: '5000.00', interestPart: '1000.00' },
    ],
    ...overrides,
  };
}

/** A core that records every findLoanAccount call with its query and options, then behaves as `behaviour` says. */
function recordingCore(behaviour: (options: PortCallOptions | undefined) => Promise<LoanAccount | null>) {
  const calls: { query: { tenantId: string; accountNumber: string }; options: PortCallOptions | undefined }[] = [];
  const port = {
    findLoanAccount: (query: { tenantId: string; accountNumber: string }, options?: PortCallOptions) => {
      calls.push({ query, options });
      return behaviour(options);
    },
  } as unknown as CoreBankingPort;
  return { calls, reader: new LoanAccountReader(port, TIMEOUT_MS) };
}

describe('LoanAccountReader (loan-disbursement spec: the case page reads the account with a deadline)', () => {
  it('passes an AbortSignal on every findLoanAccount call (G-14)', async () => {
    const core = recordingCore(() => Promise.resolve(account()));

    await core.reader.read(TENANT, ACCOUNT_NUMBER);
    await core.reader.read(TENANT, ACCOUNT_NUMBER);

    expect(core.calls).toHaveLength(2);
    for (const { options, query } of core.calls) {
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      expect(query).toEqual({ tenantId: TENANT, accountNumber: ACCOUNT_NUMBER });
    }
  });

  it('returns the account with every schedule line, labelled Simulated, rates to four decimals', async () => {
    const { reader } = recordingCore(() => Promise.resolve(account()));

    const view = await reader.read(TENANT, ACCOUNT_NUMBER);

    expect(view).toEqual({
      status: 'available',
      account: {
        accountNumber: ACCOUNT_NUMBER,
        principal: '10000.00',
        tenorMonths: 2,
        monthlyAddOnRatePercent: '1.6000',
        processingFeeRatePercent: '2.0000',
        interest: '2000.00',
        totalOfPayments: '12000.00',
        processingFee: '200.00',
        valueDate: '2026-12-01',
        maturityDate: '2027-02-01',
        schedule: [
          { instalmentNumber: 1, dueDate: '2027-01-01', instalment: '6000.00', principalPart: '5000.00', interestPart: '1000.00' },
          { instalmentNumber: 2, dueDate: '2027-02-01', instalment: '6000.00', principalPart: '5000.00', interestPart: '1000.00' },
        ],
        provider: 'Simulated core banking',
        simulated: true,
      },
    });
  });

  it('answers unavailable with the cause and the booked account number on an outage, without throwing', async () => {
    const { reader } = recordingCore(() => Promise.reject(new ServiceUnavailableError('core_banking', 'outage')));

    await expect(reader.read(TENANT, ACCOUNT_NUMBER)).resolves.toEqual({ status: 'unavailable', cause: 'outage', accountNumber: ACCOUNT_NUMBER });
  });

  it('answers unavailable with the timeout cause when the core never answers, after the deadline', async () => {
    const { reader } = recordingCore(() => new Promise<LoanAccount | null>(() => undefined));

    await expect(reader.read(TENANT, ACCOUNT_NUMBER)).resolves.toEqual({ status: 'unavailable', cause: 'timeout', accountNumber: ACCOUNT_NUMBER });
  });

  it('answers unavailable with the distinct not_found cause when the core holds no account of the stored number, without throwing', async () => {
    const { reader } = recordingCore(() => Promise.resolve(null));

    await expect(reader.read(TENANT, ACCOUNT_NUMBER)).resolves.toEqual({ status: 'unavailable', cause: 'not_found', accountNumber: ACCOUNT_NUMBER });
  });

  it('does not hide a refusal from the core as an outage', async () => {
    const { reader } = recordingCore(() => Promise.reject(new ServiceRejectedError('core_banking', 'INVALID_REQUEST', { fields: ['accountNumber'] })));

    await expect(reader.read(TENANT, ACCOUNT_NUMBER)).rejects.toBeInstanceOf(ServiceRejectedError);
  });
});
