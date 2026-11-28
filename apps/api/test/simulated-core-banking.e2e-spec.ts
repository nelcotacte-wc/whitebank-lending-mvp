import { randomUUID } from 'node:crypto';
import { buildDataSourceOptions } from '@whitebank-lending-mvp/base';
import { loadExampleEnv, testAppDatabaseConfig } from '@whitebank-lending-mvp/base/testing';
import {
  CORE_BANKING_PORT,
  type CoreBankingPort,
  type CreateLoanAccountRequest,
  type LoanAccount,
  type LoanQuoteRequest,
  ServiceRejectedError,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { DataSource, type QueryRunner } from 'typeorm';
import { fingerprintCreateLoanAccount } from '../src/adapters/core-sim/request-fingerprint';
import { SimulatedServiceFaults } from '../src/adapters/simulated-service-faults';
import { ConfigError, loadAppConfig } from '../src/config/app-config';
import {
  countRows,
  createRequest,
  deadline,
  PERMISSION,
  passedDeadline,
  refusalOf,
  rejectionOf,
  setClockTo,
  settleAfterOwnerCommits,
  settleTime,
  tableCounts,
  truncateCoreSim,
} from './support/core-sim';
import { createTestApp, ownerConnection, type TestApp } from './support/test-app';

const MANILA_MORNING = '2026-12-15T02:00:00Z'; // 10:00 on 2026-12-15 in Asia/Manila, so the value date is the worked example's

let testApp: TestApp;
let owner: DataSource;
let appLogin: DataSource;
let port: CoreBankingPort;
let faults: SimulatedServiceFaults;
let tenantId: string;

beforeAll(async () => {
  testApp = await createTestApp();
  owner = await ownerConnection(testApp.app);
  appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
  port = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  faults = testApp.app.get(SimulatedServiceFaults);
});

afterAll(async () => {
  await appLogin.destroy();
  await testApp.app.close();
});

/** Called inside each describe that stores data; the configuration scenarios need no store. */
function useCleanStore(): void {
  beforeEach(async () => {
    await truncateCoreSim(owner);
    faults.setMode('core_banking', 'normal');
    setClockTo(testApp.clock, MANILA_MORNING);
    tenantId = randomUUID();
  });
}

function request(overrides: Partial<CreateLoanAccountRequest> = {}): CreateLoanAccountRequest {
  return createRequest(tenantId, overrides);
}

async function accountsFor(externalReference: string): Promise<number> {
  return countRows(owner, 'loan_accounts', { column: 'external_reference', value: externalReference });
}

async function linesFor(accountNumber: string): Promise<number> {
  const rows: { count: string }[] = await owner.query(
    `SELECT count(*)::text AS count FROM core_sim.schedule_lines l
       JOIN core_sim.loan_accounts a ON a.id = l.loan_account_id WHERE a.account_number = $1`,
    [accountNumber],
  );
  return Number(rows[0]?.count);
}

async function expectNothingStored(): Promise<void> {
  expect(await countRows(owner, 'loan_accounts')).toBe(0);
  expect(await countRows(owner, 'schedule_lines')).toBe(0);
  expect(await countRows(owner, 'processed_keys')).toBe(0);
}

describe('simulated-core-banking: The core creates a loan account with the schedule it calculates', () => {
  useCleanStore();
  it('Booking the ADR-001 example', async () => {
    const account = await port.createLoanAccount(request());

    expect(account.accountNumber).toMatch(/^SIM-LA-\d{6}$/);
    expect(account.interest).toBe('69120.00');
    expect(account.totalOfPayments).toBe('189120.00');
    expect(account.processingFee).toBe('2400.00');
    expect(account.schedule).toHaveLength(36);
    expect(account.schedule.slice(0, 35).map((line) => line.instalment)).toEqual(Array<string>(35).fill('5253.33'));
    expect(account.schedule[35]?.instalment).toBe('5253.45');
    expect(account.schedule.slice(0, 35).map((line) => line.principalPart)).toEqual(Array<string>(35).fill('3333.33'));
    expect(account.schedule[35]?.principalPart).toBe('3333.45');
    expect(account.schedule.map((line) => line.interestPart)).toEqual(Array<string>(36).fill('1920.00'));
    expect(account.schedule.map((line) => line.instalmentNumber)).toEqual(Array.from({ length: 36 }, (_, index) => index + 1));
  });

  it('returns the terms it was given and the dates it calculated', async () => {
    const given = request();

    const account = await port.createLoanAccount(given);

    expect(account.externalReference).toBe(given.externalReference);
    expect(account.borrowerReference).toBe(given.borrowerReference);
    expect(account.principal).toBe('120000.00');
    expect(account.tenorMonths).toBe(36);
    expect(account.monthlyAddOnRatePercent).toBe('1.6000');
    expect(account.processingFeeRatePercent).toBe('2.0000');
    expect(account.valueDate).toBe('2026-12-15');
    expect(account.maturityDate).toBe('2029-12-15');
    expect(account.schedule[0]?.dueDate).toBe('2027-01-15');
    expect(account.schedule[35]?.dueDate).toBe(account.maturityDate);
  });

  it('stores the account and every schedule line', async () => {
    const given = request();

    const account = await port.createLoanAccount(given);

    expect(await accountsFor(given.externalReference)).toBe(1);
    expect(await linesFor(account.accountNumber)).toBe(36);
  });

  it('gives two accounts different account numbers', async () => {
    const first = await port.createLoanAccount(request());
    const second = await port.createLoanAccount(request());

    expect(second.accountNumber).not.toBe(first.accountNumber);
    expect(second.accountNumber).toMatch(/^SIM-LA-\d{6}$/);
  });

  it('stores money to the centavo: the stored schedule sums to the stored total of payments', async () => {
    const account = await port.createLoanAccount(request({ principal: '20001.25', tenorMonths: 6, monthlyAddOnRatePercent: '1.4000' }));

    const rows: { instalments: string; total: string; principals: string; principal: string; interests: string; interest: string }[] = await owner.query(
      `SELECT sum(l.instalment)::text AS instalments, a.total_of_payments::text AS total,
              sum(l.principal_part)::text AS principals, a.principal::text AS principal,
              sum(l.interest_part)::text AS interests, a.interest::text AS interest
         FROM core_sim.schedule_lines l JOIN core_sim.loan_accounts a ON a.id = l.loan_account_id
        WHERE a.account_number = $1 GROUP BY a.total_of_payments, a.principal, a.interest`,
      [account.accountNumber],
    );

    expect(rows[0]).toEqual({
      instalments: '21681.36',
      total: '21681.36',
      principals: '20001.25',
      principal: '20001.25',
      interests: '1680.11',
      interest: '1680.11',
    });
  });

  describe('Nothing is half-stored', () => {
    const FAILING_LINE = 6;

    async function withFailingLineInsert<T>(run: () => Promise<T>): Promise<T> {
      await owner.query(`
        CREATE FUNCTION core_sim.qa_refuse_a_line() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.instalment_number = ${FAILING_LINE} THEN RAISE EXCEPTION 'qa: forced failure storing a schedule line'; END IF;
          RETURN NEW;
        END $$`);
      await owner.query(
        `CREATE TRIGGER qa_refuse_a_line BEFORE INSERT ON core_sim.schedule_lines
           FOR EACH ROW EXECUTE FUNCTION core_sim.qa_refuse_a_line()`,
      );
      try {
        return await run();
      } finally {
        await owner.query('DROP TRIGGER IF EXISTS qa_refuse_a_line ON core_sim.schedule_lines');
        await owner.query('DROP FUNCTION IF EXISTS core_sim.qa_refuse_a_line()');
      }
    }

    it('fails the call and stores neither the account nor any schedule line when the last line cannot be stored', async () => {
      const failure = await withFailingLineInsert(() => rejectionOf(port.createLoanAccount(request({ tenorMonths: 6 }))));

      expect(failure).toBeInstanceOf(Error);
      expect(await countRows(owner, 'loan_accounts')).toBe(0);
      expect(await countRows(owner, 'schedule_lines')).toBe(0);
    });

    it('stores no idempotency record either, so the same request can be sent again', async () => {
      const given = request({ tenorMonths: 6 });
      await withFailingLineInsert(() => rejectionOf(port.createLoanAccount(given)));
      expect(await countRows(owner, 'processed_keys')).toBe(0);

      const account = await port.createLoanAccount(given);

      expect(account.schedule).toHaveLength(6);
      expect(await accountsFor(given.externalReference)).toBe(1);
    });
  });
});

describe('simulated-core-banking: The value date is the booking date in Asia/Manila', () => {
  useCleanStore();
  it('Late evening UTC is the next day in Manila', async () => {
    setClockTo(testApp.clock, '2026-12-14T17:30:00Z');

    const account = await port.createLoanAccount(request({ tenorMonths: 6 }));

    expect(account.valueDate).toBe('2026-12-15');
    expect(account.schedule[0]?.dueDate).toBe('2027-01-15');
  });

  it('keeps the Manila date on the stored account', async () => {
    setClockTo(testApp.clock, '2026-12-14T17:30:00Z');

    const account = await port.createLoanAccount(request({ tenorMonths: 6 }));

    const rows: { value_date: string }[] = await owner.query(`SELECT to_char(value_date, 'YYYY-MM-DD') AS value_date FROM core_sim.loan_accounts WHERE account_number = $1`, [
      account.accountNumber,
    ]);
    expect(rows[0]?.value_date).toBe('2026-12-15');
  });

  it('is still 2026-12-14 in Manila one second before midnight there (15:59:59Z)', async () => {
    setClockTo(testApp.clock, '2026-12-14T15:59:59Z');

    expect((await port.createLoanAccount(request({ tenorMonths: 6 }))).valueDate).toBe('2026-12-14');
  });

  it('is 2026-12-15 in Manila at midnight there (16:00:00Z)', async () => {
    setClockTo(testApp.clock, '2026-12-14T16:00:00Z');

    expect((await port.createLoanAccount(request({ tenorMonths: 6 }))).valueDate).toBe('2026-12-15');
  });

  it('counts due dates from a month-end Manila date', async () => {
    setClockTo(testApp.clock, '2027-01-30T16:30:00Z'); // 2027-01-31 00:30 in Manila

    const account = await port.createLoanAccount(request({ tenorMonths: 6 }));

    expect(account.valueDate).toBe('2027-01-31');
    expect(account.schedule.map((line) => line.dueDate)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30', '2027-07-31']);
  });
});

describe('simulated-core-banking: Every core result is labelled as simulated', () => {
  useCleanStore();
  it('Result labels', async () => {
    const created = await port.createLoanAccount(request());
    const read = await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber });

    for (const result of [created, read]) {
      expect(result?.simulated).toBe(true);
      expect(result?.provider).toBe('Simulated core banking');
      expect(result?.reference).toBe(created.accountNumber);
    }
  });
});

/** The ADR-001 worked example's terms, which a quote takes without a tenant, key or references. */
function quoteTerms(overrides: Partial<LoanQuoteRequest> = {}): LoanQuoteRequest {
  return {
    principal: '120000.00',
    tenorMonths: 36,
    monthlyAddOnRatePercent: '1.6000',
    processingFeeRatePercent: '2.0000',
    ...overrides,
  };
}

const QUOTE_REFERENCE = /^SIM-QT-[0-9a-f]{16}$/;

function toCentavos(amount: string): bigint {
  const [whole = '0', fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

describe('simulated-core-banking: The core quotes a loan with the same calculation it books with', () => {
  useCleanStore();

  it('Quoting the ADR-001 example', async () => {
    const quote = await port.quote(quoteTerms());

    expect(quote.interest).toBe('69120.00');
    expect(quote.totalOfPayments).toBe('189120.00');
    expect(quote.processingFee).toBe('2400.00');
    expect(quote.schedule).toHaveLength(36);
    expect(quote.schedule.slice(0, 35).map((line) => line.instalment)).toEqual(Array<string>(35).fill('5253.33'));
    expect(quote.schedule[35]?.instalment).toBe('5253.45');
    expect(quote.schedule.slice(0, 35).map((line) => line.principalPart)).toEqual(Array<string>(35).fill('3333.33'));
    expect(quote.schedule[35]?.principalPart).toBe('3333.45');
    expect(quote.schedule.map((line) => line.interestPart)).toEqual(Array<string>(36).fill('1920.00'));
    expect(quote.schedule.map((line) => line.instalmentNumber)).toEqual(Array.from({ length: 36 }, (_, index) => index + 1));
  });

  it('Quoting the ADR-001 example returns the terms it was given, the Manila value date and a maturity date equal to the last due date', async () => {
    const quote = await port.quote(quoteTerms());

    expect(quote.principal).toBe('120000.00');
    expect(quote.tenorMonths).toBe(36);
    expect(quote.monthlyAddOnRatePercent).toBe('1.6000');
    expect(quote.processingFeeRatePercent).toBe('2.0000');
    expect(quote.valueDate).toBe('2026-12-15');
    expect(quote.schedule[0]?.dueDate).toBe('2027-01-15');
    expect(quote.maturityDate).toBe('2029-12-15');
    expect(quote.schedule[35]?.dueDate).toBe(quote.maturityDate);
  });

  it('values the quote at the current calendar date in Asia/Manila, not in UTC', async () => {
    setClockTo(testApp.clock, '2026-12-14T17:30:00Z');

    const quote = await port.quote(quoteTerms({ tenorMonths: 6 }));

    expect(quote.valueDate).toBe('2026-12-15');
    expect(quote.schedule[0]?.dueDate).toBe('2027-01-15');
  });

  it('rounds the interest of a quote half-up to the centavo', async () => {
    const quote = await port.quote(quoteTerms({ principal: '20001.25', tenorMonths: 6, monthlyAddOnRatePercent: '1.4000' }));

    expect(quote.interest).toBe('1680.11');
    expect(quote.totalOfPayments).toBe('21681.36');
  });

  it.each([
    ['the ADR-001 example', quoteTerms()],
    ['an instalment that rounds up', quoteTerms({ principal: '20000.03', tenorMonths: 6, monthlyAddOnRatePercent: '1.2000' })],
    ['interest on a half centavo', quoteTerms({ principal: '20001.25', tenorMonths: 6, monthlyAddOnRatePercent: '1.4000' })],
  ])('quotes a schedule that reconciles to the centavo for %s', async (_name, terms) => {
    const quote = await port.quote(terms);

    const sum = (pick: (line: (typeof quote.schedule)[number]) => string): bigint => quote.schedule.reduce((total, line) => total + toCentavos(pick(line)), 0n);
    expect(sum((line) => line.instalment)).toBe(toCentavos(quote.totalOfPayments));
    expect(sum((line) => line.principalPart)).toBe(toCentavos(quote.principal));
    expect(sum((line) => line.interestPart)).toBe(toCentavos(quote.interest));
    expect(toCentavos(quote.totalOfPayments)).toBe(toCentavos(quote.principal) + toCentavos(quote.interest));
  });

  describe('The quote equals the booked schedule', () => {
    it('gives the same interest, total of payments, processing fee, value date, maturity date and every schedule line as the account booked on the same day', async () => {
      const quote = await port.quote(quoteTerms());

      const account = await port.createLoanAccount(request());

      expect(account.interest).toBe(quote.interest);
      expect(account.totalOfPayments).toBe(quote.totalOfPayments);
      expect(account.processingFee).toBe(quote.processingFee);
      expect(account.valueDate).toBe(quote.valueDate);
      expect(account.maturityDate).toBe(quote.maturityDate);
      expect(account.schedule).toHaveLength(quote.schedule.length);
      expect(account.schedule).toEqual(quote.schedule);
      quote.schedule.forEach((line, index) => {
        expect(account.schedule[index]).toEqual(line);
      });
    });

    it('still equals the booking after the quote, when the booked account is read back', async () => {
      const quote = await port.quote(quoteTerms());
      const created = await port.createLoanAccount(request());

      const read = await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber });

      expect(read?.schedule).toEqual(quote.schedule);
      expect(read?.maturityDate).toBe(quote.maturityDate);
    });

    it.each([
      ['a quote taken after the booking', 'after'],
      ['a quote taken before the booking', 'before'],
    ] as const)('agrees with the booking for %s', async (_name, when) => {
      const terms = quoteTerms({ principal: '20000.03', tenorMonths: 6, monthlyAddOnRatePercent: '1.2000' });
      const before = when === 'before' ? await port.quote(terms) : undefined;
      const account = await port.createLoanAccount(request({ principal: '20000.03', tenorMonths: 6, monthlyAddOnRatePercent: '1.2000' }));
      const quote = before ?? (await port.quote(terms));

      expect(account.schedule).toEqual(quote.schedule);
      expect(account.interest).toBe(quote.interest);
      expect(account.processingFee).toBe(quote.processingFee);
    });

    it('agrees with a booking made at the end of the month in Manila', async () => {
      setClockTo(testApp.clock, '2027-01-30T16:30:00Z'); // 2027-01-31 00:30 in Manila
      const quote = await port.quote(quoteTerms({ tenorMonths: 6 }));

      const account = await port.createLoanAccount(request({ tenorMonths: 6 }));

      expect(quote.valueDate).toBe('2027-01-31');
      expect(account.valueDate).toBe(quote.valueDate);
      expect(account.schedule).toEqual(quote.schedule);
      expect(account.maturityDate).toBe(quote.maturityDate);
    });
  });
});

describe('simulated-core-banking: Every quote is labelled as simulated', () => {
  useCleanStore();

  it('Quote labels', async () => {
    const quote = await port.quote(quoteTerms());

    expect(quote.simulated).toBe(true);
    expect(quote.provider).toBe('Simulated core banking');
    expect(quote.reference).toMatch(QUOTE_REFERENCE);
  });
});

describe('simulated-core-banking: A quote stores nothing and has a stable reference', () => {
  useCleanStore();

  it('A quote stores nothing', async () => {
    expect(await countRows(owner, 'loan_accounts')).toBe(0);

    const first = await port.quote(quoteTerms());
    const second = await port.quote(quoteTerms());

    expect(first.reference).toMatch(QUOTE_REFERENCE);
    expect(second.reference).toBe(first.reference);
    expect(await countRows(owner, 'loan_accounts')).toBe(0);
    expect(await countRows(owner, 'schedule_lines')).toBe(0);
    expect(await countRows(owner, 'processed_keys')).toBe(0);
  });

  it('does not store a disbursement either', async () => {
    await port.quote(quoteTerms());

    expect(await countRows(owner, 'disbursements')).toBe(0);
  });

  it('adds no row to an existing store: one booked account keeps its one account, 36 lines and one key after two quotes', async () => {
    await port.createLoanAccount(request());

    await port.quote(quoteTerms());
    await port.quote(quoteTerms({ principal: '50000.00', tenorMonths: 12 }));

    expect(await countRows(owner, 'loan_accounts')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(36);
    expect(await countRows(owner, 'processed_keys')).toBe(1);
  });

  it('gives the same reference for the same terms on the same value date even when the clock moves within that Manila day', async () => {
    const morning = await port.quote(quoteTerms());
    setClockTo(testApp.clock, '2026-12-15T15:00:00Z'); // 23:00 on 2026-12-15 in Manila

    const evening = await port.quote(quoteTerms());

    expect(evening.valueDate).toBe(morning.valueDate);
    expect(evening.reference).toBe(morning.reference);
  });

  it('gives a different reference when the principal differs', async () => {
    const first = await port.quote(quoteTerms());

    const second = await port.quote(quoteTerms({ principal: '120000.01' }));

    expect(second.reference).toMatch(QUOTE_REFERENCE);
    expect(second.reference).not.toBe(first.reference);
  });

  it('gives a different reference on a different value date', async () => {
    const first = await port.quote(quoteTerms());
    setClockTo(testApp.clock, '2026-12-16T02:00:00Z');

    const second = await port.quote(quoteTerms());

    expect(second.valueDate).toBe('2026-12-16');
    expect(second.reference).not.toBe(first.reference);
  });
});

describe('simulated-core-banking: Invalid quote terms are refused', () => {
  useCleanStore();

  it('Quote with invalid terms', async () => {
    const refusal = await refusalOf(port.quote(quoteTerms({ principal: '120000.001' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['principal']);
    await expectNothingStored();
  });

  it('does not put the invalid value in the refusal', async () => {
    const refusal = await refusalOf(port.quote(quoteTerms({ principal: '120000.001' })));

    expect(JSON.stringify([refusal.message, refusal.details])).not.toContain('120000.001');
  });

  it.each<[string, Partial<LoanQuoteRequest>, string[]]>([
    ['a principal of zero', { principal: '0.00' }, ['principal']],
    ['a negative principal', { principal: '-5.00' }, ['principal']],
    ['a principal over the cap', { principal: '1000000000.01' }, ['principal']],
    ['a principal given as a number', { principal: 120000 as unknown as string }, ['principal']],
    ['a tenor of 0', { tenorMonths: 0 }, ['tenorMonths']],
    ['a tenor of 361', { tenorMonths: 361 }, ['tenorMonths']],
    ['a tenor of 12.5', { tenorMonths: 12.5 }, ['tenorMonths']],
    ['a monthly rate over 100', { monthlyAddOnRatePercent: '100.0001' }, ['monthlyAddOnRatePercent']],
    ['a monthly rate with five decimal places', { monthlyAddOnRatePercent: '1.60001' }, ['monthlyAddOnRatePercent']],
    ['a negative fee rate', { processingFeeRatePercent: '-1' }, ['processingFeeRatePercent']],
    ['terms that cannot give a valid schedule (principal 1.00 over 36 months)', { principal: '1.00', tenorMonths: 36 }, ['schedule']],
  ])('refuses %s, naming it, and stores nothing', async (_name, change, fields) => {
    const refusal = await refusalOf(port.quote(quoteTerms(change)));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(fields);
    await expectNothingStored();
  });

  it('names every invalid term at once', async () => {
    const refusal = await refusalOf(port.quote(quoteTerms({ principal: '0.00', tenorMonths: 0, processingFeeRatePercent: '101' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect([...(refusal.details.fields ?? [])].sort()).toEqual(['principal', 'processingFeeRatePercent', 'tenorMonths']);
  });

  it('refuses an invalid quote the same way for the same terms as an invalid create request', async () => {
    const quoteRefusal = await refusalOf(port.quote(quoteTerms({ principal: '1.00', tenorMonths: 36 })));
    const createRefusal = await refusalOf(port.createLoanAccount(request({ principal: '1.00', tenorMonths: 36 })));

    expect(quoteRefusal.code).toBe(createRefusal.code);
    expect(quoteRefusal.details.fields).toEqual(createRefusal.details.fields);
  });

  it.each([
    ['principal 1000000000.00', quoteTerms({ principal: '1000000000.00', tenorMonths: 1, monthlyAddOnRatePercent: '0.0000' })],
    ['tenor 360', quoteTerms({ tenorMonths: 360 })],
    ['tenor 1', quoteTerms({ tenorMonths: 1 })],
  ])('accepts the boundary %s', async (_name, terms) => {
    const quote = await port.quote(terms);

    expect(quote.reference).toMatch(QUOTE_REFERENCE);
    expect(quote.schedule).toHaveLength(terms.tenorMonths);
  });
});

describe('simulated-core-banking: A loan account can be read back with its schedule', () => {
  useCleanStore();
  it('Read back equals the creation result', async () => {
    const created = await port.createLoanAccount(request());

    const read = await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber });

    expect(read).toEqual(created);
    expect(read?.schedule).toHaveLength(36);
  });

  it('reads the schedule in instalment order', async () => {
    const created = await port.createLoanAccount(request());

    const read = await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber });

    expect(read?.schedule.map((line) => line.instalmentNumber)).toEqual(Array.from({ length: 36 }, (_, index) => index + 1));
  });

  describe("Unknown or other tenant's account", () => {
    it('returns no account for an account number that does not exist', async () => {
      await port.createLoanAccount(request());

      expect(await port.findLoanAccount({ tenantId, accountNumber: 'SIM-LA-999999' })).toBeNull();
    });

    it('returns no account for this account number under another tenant', async () => {
      const created = await port.createLoanAccount(request());

      expect(await port.findLoanAccount({ tenantId: randomUUID(), accountNumber: created.accountNumber })).toBeNull();
    });

    it.each<[string, unknown]>([
      ['undefined', undefined],
      ['null', null],
      ['an empty string', ''],
    ])('returns no account when the account number is %s, even though the tenant has an account', async (_name, accountNumber) => {
      await port.createLoanAccount(request());

      const found = await port.findLoanAccount({ tenantId, accountNumber: accountNumber as string });

      expect(found).toBeNull();
    });

    it('returns no account for an account number of 65 characters', async () => {
      await port.createLoanAccount(request());

      expect(await port.findLoanAccount({ tenantId, accountNumber: 'x'.repeat(65) })).toBeNull();
    });

    it('Account number with a control character', async () => {
      faults.setMode('core_banking', 'normal');
      const before = await tableCounts(owner);

      const found = await port.findLoanAccount({ tenantId, accountNumber: 'SIM-LA-\u0000' });

      expect(found).toBeNull();
      expect(await tableCounts(owner)).toEqual(before);
    });

    it('returns no account, and does not fail, for a NUL character after the number of an account the tenant holds', async () => {
      const created = await port.createLoanAccount(request({ tenorMonths: 6 }));

      await expect(port.findLoanAccount({ tenantId, accountNumber: `${created.accountNumber}\u0000` })).resolves.toBeNull();
      await expect(port.findLoanAccount({ tenantId, accountNumber: `${created.accountNumber}\u0000trailing` })).resolves.toBeNull();
    });

    it.each<[string, string]>([
      ['NUL at the start', '\u0000SIM-LA-000001'],
      ['NUL in the middle', 'SIM-\u0000LA-000001'],
      ['only a NUL', '\u0000'],
      ['a line feed', 'SIM-LA-000001\n'],
      ['a carriage return', 'SIM-LA-000001\r'],
      ['a tab', 'SIM-LA-\t000001'],
      ['start of heading (0x01)', 'SIM-LA-\u0001'],
      ['unit separator (0x1f)', 'SIM-LA-\u001f'],
      ['delete (0x7f)', 'SIM-LA-\u007f'],
      ['a space', 'SIM-LA- 000001'],
      ['a NUL inside an otherwise 64-character number', `${'x'.repeat(31)}\u0000${'x'.repeat(32)}`],
    ])('returns no account, and does not fail, for an account number with %s', async (_name, accountNumber) => {
      await port.createLoanAccount(request({ tenorMonths: 6 }));
      const before = await tableCounts(owner);

      await expect(port.findLoanAccount({ tenantId, accountNumber })).resolves.toBeNull();

      expect(await tableCounts(owner)).toEqual(before);
    });

    it('still reads the tenant its account by the plain account number after a read with a control character', async () => {
      const created = await port.createLoanAccount(request({ tenorMonths: 6 }));
      await port.findLoanAccount({ tenantId, accountNumber: 'SIM-LA-\u0000' });

      expect(await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber })).toEqual(created);
    });

    it('still returns the account to its own tenant after the other tenant asked', async () => {
      const created = await port.createLoanAccount(request());
      await port.findLoanAccount({ tenantId: randomUUID(), accountNumber: created.accountNumber });

      expect(await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber })).toEqual(created);
    });
  });
});

describe('simulated-core-banking: The same idempotency key returns the same account', () => {
  useCleanStore();
  it('Retry with the same key', async () => {
    const given = request();

    const first = await port.createLoanAccount(given);
    const second = await port.createLoanAccount(given);

    expect(second.accountNumber).toBe(first.accountNumber);
    expect(second).toEqual(first);
    expect(await accountsFor(given.externalReference)).toBe(1);
    expect(await linesFor(first.accountNumber)).toBe(36);
    expect(await countRows(owner, 'processed_keys', { column: 'idempotency_key', value: given.idempotencyKey })).toBe(1);
  });

  it('Two identical requests at the same time', async () => {
    const given = request();

    const [first, second] = await Promise.all([port.createLoanAccount(given), port.createLoanAccount(given)]);

    expect(second.accountNumber).toBe(first.accountNumber);
    expect(await accountsFor(given.externalReference)).toBe(1);
    expect(await linesFor(first.accountNumber)).toBe(36);
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
  });

  it('answers ten identical concurrent requests with one account number and stores one', async () => {
    const given = request();

    const results = await Promise.all(Array.from({ length: 10 }, () => port.createLoanAccount(given)));

    expect(new Set(results.map((account) => account.accountNumber)).size).toBe(1);
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(36);
    expect(await countRows(owner, 'processed_keys')).toBe(1);
  });

  it('treats the same key under another tenant as a different request and creates a second account', async () => {
    const given = request();
    const first = await port.createLoanAccount(given);

    const second = await port.createLoanAccount({ ...given, tenantId: randomUUID() });

    expect(second.accountNumber).not.toBe(first.accountNumber);
    expect(await countRows(owner, 'loan_accounts')).toBe(2);
  });
});

describe('simulated-core-banking: An idempotency key cannot be reused for a different request', () => {
  useCleanStore();
  it('Same key, different principal', async () => {
    const given = request({ principal: '120000.00' });
    await port.createLoanAccount(given);

    const refusal = await refusalOf(port.createLoanAccount({ ...given, principal: '150000.00' }));

    expect(refusal.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(36);
  });

  it.each<[string, Partial<CreateLoanAccountRequest>]>([
    ['tenor', { tenorMonths: 24 }],
    ['monthly add-on rate', { monthlyAddOnRatePercent: '1.8000' }],
    ['processing fee rate', { processingFeeRatePercent: '2.5000' }],
    ['external reference', { externalReference: 'APP-OTHER-CASE' }],
    ['borrower reference', { borrowerReference: 'BORROWER-OTHER' }],
  ])('refuses the same key with a different %s and stores nothing more', async (_name, change) => {
    const given = request();
    const first = await port.createLoanAccount(given);

    const refusal = await refusalOf(port.createLoanAccount({ ...given, ...change }));

    expect(refusal.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(36);
    expect(await port.findLoanAccount({ tenantId, accountNumber: first.accountNumber })).toEqual(first);
  });

  it('does not put a stored value in the refusal', async () => {
    const given = request({ principal: '120000.00' });
    await port.createLoanAccount(given);

    const refusal = await refusalOf(port.createLoanAccount({ ...given, principal: '150000.00' }));

    expect(JSON.stringify([refusal.message, refusal.details])).not.toMatch(/120000|150000/);
  });

  it.each<[string, Partial<CreateLoanAccountRequest>]>([
    ['principal "120000"', { principal: '120000' }],
    ['principal "120000.0"', { principal: '120000.0' }],
    ['monthly rate "1.6"', { monthlyAddOnRatePercent: '1.6' }],
    ['fee rate "2"', { processingFeeRatePercent: '2' }],
  ])('Same key, same amount written differently: %s returns the first account', async (_name, writtenDifferently) => {
    const given = request({ principal: '120000.00' });
    const first = await port.createLoanAccount(given);

    const second = await port.createLoanAccount({ ...given, ...writtenDifferently });

    expect(second).toEqual(first);
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
  });
});

describe('simulated-core-banking: One loan account per external reference', () => {
  useCleanStore();
  it('A second key for the same case', async () => {
    const first = await port.createLoanAccount(request({ externalReference: 'APP-1001' }));

    const refusal = await refusalOf(port.createLoanAccount(request({ externalReference: 'APP-1001' })));

    expect(refusal.code).toBe('ALREADY_BOOKED');
    expect(refusal.details.existingReference).toBe(first.accountNumber);
    expect(await accountsFor('APP-1001')).toBe(1);
    expect(await countRows(owner, 'processed_keys')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(36);
  });

  it('Two keys for the same case at the same time', async () => {
    const [first, second] = await Promise.allSettled([
      port.createLoanAccount(request({ externalReference: 'APP-1002' })),
      port.createLoanAccount(request({ externalReference: 'APP-1002' })),
    ]);

    const fulfilled = [first, second].filter((outcome): outcome is PromiseFulfilledResult<LoanAccount> => outcome.status === 'fulfilled');
    const rejected = [first, second].filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const refusal = rejected[0]?.reason as unknown;
    expect(refusal).toBeInstanceOf(ServiceRejectedError);
    expect((refusal as ServiceRejectedError).code).toBe('ALREADY_BOOKED');
    expect((refusal as ServiceRejectedError).details.existingReference).toBe(fulfilled[0]?.value.accountNumber);
    expect(await accountsFor('APP-1002')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(36);
    expect(await countRows(owner, 'processed_keys')).toBe(1);
  });

  it('lets exactly one of ten concurrent keys for the same case create the account, and refuses the other nine', async () => {
    const outcomes = await Promise.allSettled(Array.from({ length: 10 }, () => port.createLoanAccount(request({ externalReference: 'APP-1003' }))));

    const refusals = outcomes.flatMap((outcome) => (outcome.status === 'rejected' ? [outcome.reason as unknown] : []));
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(refusals).toHaveLength(9);
    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(ServiceRejectedError);
      expect((refusal as ServiceRejectedError).code).toBe('ALREADY_BOOKED');
    }
    expect(await accountsFor('APP-1003')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(36);
  });

  it('allows the same external reference under another tenant', async () => {
    const first = await port.createLoanAccount(request({ externalReference: 'APP-1004' }));

    const second = await port.createLoanAccount({ ...request({ externalReference: 'APP-1004' }), tenantId: randomUUID() });

    expect(second.accountNumber).not.toBe(first.accountNumber);
    expect(await accountsFor('APP-1004')).toBe(2);
  });
});

describe('simulated-core-banking: A unique violation from a winner that commits later is resolved, not leaked', () => {
  useCleanStore();

  /** The terms the held account is stored with, so its numbers are consistent: 6000.00 at 1.0000 for 6 months. */
  function heldTerms(): CreateLoanAccountRequest {
    return request({ principal: '6000.00', tenorMonths: 6, monthlyAddOnRatePercent: '1.0000', processingFeeRatePercent: '2.0000' });
  }

  /** Inserts, uncommitted and as the owner, a complete account with its 6 lines and its idempotency record. Returns its account number. */
  async function plantAccount(runner: QueryRunner, held: CreateLoanAccountRequest): Promise<string> {
    const accounts: { id: string; account_number: string }[] = await runner.query(
      `INSERT INTO core_sim.loan_accounts
         (tenant_id, idempotency_key, external_reference, borrower_reference, principal, tenor_months,
          monthly_add_on_rate, processing_fee_rate, interest, total_of_payments, processing_fee, value_date, maturity_date)
       VALUES ($1, $2, $3, $4, 6000.00, 6, 1.0000, 2.0000, 360.00, 6360.00, 120.00, '2026-12-15', '2027-06-15')
       RETURNING id, account_number`,
      [held.tenantId, held.idempotencyKey, held.externalReference, held.borrowerReference],
    );
    const planted = accounts[0];
    if (planted === undefined) throw new Error('The planted account was not returned');
    await runner.query(
      `INSERT INTO core_sim.schedule_lines (loan_account_id, instalment_number, due_date, instalment, principal_part, interest_part)
       SELECT $1::uuid, n, (DATE '2026-12-15' + make_interval(months => n))::date, 1060.00, 1000.00, 60.00 FROM generate_series(1, 6) AS n`,
      [planted.id],
    );
    await runner.query(
      `INSERT INTO core_sim.processed_keys (service, tenant_id, idempotency_key, request_fingerprint, resource_reference)
       VALUES ('core_banking', $1, $2, $3, $4)`,
      [held.tenantId, held.idempotencyKey, fingerprintCreateLoanAccount(held), planted.account_number],
    );
    return planted.account_number;
  }

  it('replays the winner when the same key and the same request were committed while the call waited on the unique index', async () => {
    const given = heldTerms();
    let plantedNumber = '';

    const outcome = await settleAfterOwnerCommits(
      owner,
      async (runner) => {
        plantedNumber = await plantAccount(runner, given);
      },
      () => port.createLoanAccount(given),
    );

    expect(outcome.status).toBe('fulfilled');
    const account = (outcome as PromiseFulfilledResult<LoanAccount>).value;
    expect(account.accountNumber).toBe(plantedNumber);
    expect(account.schedule).toHaveLength(6);
    expect(await port.findLoanAccount({ tenantId, accountNumber: plantedNumber })).toEqual(account);
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
    expect(await countRows(owner, 'schedule_lines')).toBe(6);
    expect(await countRows(owner, 'processed_keys')).toBe(1);
  });

  it('refuses a different key for the same external reference as already booked when the winner commits while the call waits', async () => {
    const winner = heldTerms();
    const loser = { ...winner, idempotencyKey: randomUUID() };
    let plantedNumber = '';

    const outcome = await settleAfterOwnerCommits(
      owner,
      async (runner) => {
        plantedNumber = await plantAccount(runner, winner);
      },
      () => port.createLoanAccount(loser),
    );

    expect(outcome.status).toBe('rejected');
    const refusal = (outcome as PromiseRejectedResult).reason as unknown;
    expect(refusal).toBeInstanceOf(ServiceRejectedError);
    expect((refusal as ServiceRejectedError).code).toBe('ALREADY_BOOKED');
    expect((refusal as ServiceRejectedError).details.existingReference).toBe(plantedNumber);
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
    expect(await countRows(owner, 'processed_keys')).toBe(1);
  });

  it('refuses the same key with a different request as a reused key when the winner commits while the call waits', async () => {
    const winner = heldTerms();
    const loser = { ...winner, principal: '5000.00' };

    const outcome = await settleAfterOwnerCommits(
      owner,
      async (runner) => {
        await plantAccount(runner, winner);
      },
      () => port.createLoanAccount(loser),
    );

    expect(outcome.status).toBe('rejected');
    const refusal = (outcome as PromiseRejectedResult).reason as unknown;
    expect(refusal).toBeInstanceOf(ServiceRejectedError);
    expect((refusal as ServiceRejectedError).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
  });
});

describe('simulated-core-banking: Invalid create requests are refused without storing anything', () => {
  useCleanStore();
  it('Terms that cannot give a valid schedule', async () => {
    const refusal = await refusalOf(port.createLoanAccount(request({ principal: '1.00', tenorMonths: 36 })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['schedule']);
    await expectNothingStored();
  });

  it('Principal with three decimal places', async () => {
    const refusal = await refusalOf(port.createLoanAccount(request({ principal: '120000.001' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['principal']);
    await expectNothingStored();
  });

  it('Idempotency key that is not a UUID', async () => {
    const refusal = await refusalOf(port.createLoanAccount(request({ idempotencyKey: 'retry-1' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['idempotencyKey']);
    await expectNothingStored();
  });

  it.each<[string, Partial<CreateLoanAccountRequest>, string[]]>([
    ['a tenant that is not a UUID', { tenantId: 'tenant-1' }, ['tenantId']],
    ['an empty external reference', { externalReference: '' }, ['externalReference']],
    ['an external reference of 65 characters', { externalReference: 'x'.repeat(65) }, ['externalReference']],
    ['an empty borrower reference', { borrowerReference: '' }, ['borrowerReference']],
    ['a borrower reference of 65 characters', { borrowerReference: 'x'.repeat(65) }, ['borrowerReference']],
    ['a principal of zero', { principal: '0.00' }, ['principal']],
    ['a negative principal', { principal: '-5.00' }, ['principal']],
    ['a principal over the cap', { principal: '1000000000.01' }, ['principal']],
    ['a principal given as a number', { principal: 120000 as unknown as string }, ['principal']],
    ['a tenor of 0', { tenorMonths: 0 }, ['tenorMonths']],
    ['a tenor of 361', { tenorMonths: 361 }, ['tenorMonths']],
    ['a tenor of 12.5', { tenorMonths: 12.5 }, ['tenorMonths']],
    ['a monthly rate over 100', { monthlyAddOnRatePercent: '100.0001' }, ['monthlyAddOnRatePercent']],
    ['a monthly rate with five decimal places', { monthlyAddOnRatePercent: '1.60001' }, ['monthlyAddOnRatePercent']],
    ['a negative fee rate', { processingFeeRatePercent: '-1' }, ['processingFeeRatePercent']],
  ])('refuses %s, naming it, and stores nothing', async (_name, change, fields) => {
    const refusal = await refusalOf(port.createLoanAccount(request(change)));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(fields);
    await expectNothingStored();
  });

  it('names every invalid field at once', async () => {
    const refusal = await refusalOf(port.createLoanAccount(request({ principal: '0.00', tenorMonths: 0, idempotencyKey: 'retry-1' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect([...(refusal.details.fields ?? [])].sort()).toEqual(['idempotencyKey', 'principal', 'tenorMonths']);
    await expectNothingStored();
  });

  it.each([
    ['external reference', { externalReference: 'x'.repeat(64) }],
    ['borrower reference', { borrowerReference: 'x'.repeat(64) }],
    ['tenor of 360', { tenorMonths: 360 }],
    ['tenor of 1', { tenorMonths: 1 }],
  ] as const)('accepts the boundary %s', async (_name, change) => {
    const account = await port.createLoanAccount(request({ ...change }));

    expect(account.accountNumber).toMatch(/^SIM-LA-\d{6}$/);
  });

  it('does not put the invalid value in the refusal', async () => {
    const refusal = await refusalOf(port.createLoanAccount(request({ principal: '120000.001' })));

    expect(JSON.stringify([refusal.message, refusal.details])).not.toContain('120000.001');
  });

  it('refuses an invalid request as INVALID_REQUEST even when its idempotency key was already processed', async () => {
    const given = request();
    await port.createLoanAccount(given);

    const refusal = await refusalOf(port.createLoanAccount({ ...given, principal: '120000.001' }));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
  });
});

describe('simulated-core-banking: Core records cannot be changed or deleted', () => {
  useCleanStore();
  let created: LoanAccount;

  beforeEach(async () => {
    created = await port.createLoanAccount(request({ tenorMonths: 6 }));
  });

  async function storedAccount(): Promise<LoanAccount | null> {
    return port.findLoanAccount({ tenantId, accountNumber: created.accountNumber });
  }

  it("Update refused: an update of the account's principal, even by the database owner", async () => {
    await expect(owner.query(`UPDATE core_sim.loan_accounts SET principal = principal + 1 WHERE account_number = $1`, [created.accountNumber])).rejects.toThrow();

    expect(await storedAccount()).toEqual(created);
  });

  it("Update refused: an update of a schedule line's instalment, even by the database owner", async () => {
    await expect(owner.query(`UPDATE core_sim.schedule_lines SET instalment = instalment + 1`)).rejects.toThrow();

    expect(await storedAccount()).toEqual(created);
  });

  it.each(['loan_accounts', 'schedule_lines', 'processed_keys'] as const)(
    'refuses even an update that changes nothing in %s, so it is the immutability guard that refuses and not a value check',
    async (table) => {
      const column = { loan_accounts: 'tenant_id', schedule_lines: 'due_date', processed_keys: 'service' }[table];

      await expect(owner.query(`UPDATE core_sim.${table} SET ${column} = ${column}`)).rejects.toThrow();
    },
  );

  it.each(['loan_accounts', 'schedule_lines', 'processed_keys'] as const)('refuses a delete from %s even by the database owner and keeps every row', async (table) => {
    const before = await countRows(owner, table);

    await expect(owner.query(`DELETE FROM core_sim.${table}`)).rejects.toThrow();

    expect(await countRows(owner, table)).toBe(before);
    expect(await storedAccount()).toEqual(created);
  });

  describe('Delete refused for the API login', () => {
    it.each(['loan_accounts', 'schedule_lines', 'processed_keys'] as const)('refuses the API login a delete from %s', async (table) => {
      const before = await countRows(owner, table);

      await expect(appLogin.query(`DELETE FROM core_sim.${table}`)).rejects.toThrow(PERMISSION);

      expect(await countRows(owner, table)).toBe(before);
    });

    it.each(['loan_accounts', 'schedule_lines', 'processed_keys', 'disbursements'] as const)('refuses the API login an update of %s', async (table) => {
      const column = { loan_accounts: 'principal', schedule_lines: 'instalment', processed_keys: 'resource_reference', disbursements: 'amount' }[table];

      await expect(appLogin.query(`UPDATE core_sim.${table} SET ${column} = ${column}`)).rejects.toThrow(PERMISSION);
    });

    it('refuses the API login a truncate of the core tables', async () => {
      await expect(appLogin.query('TRUNCATE core_sim.loan_accounts CASCADE')).rejects.toThrow(PERMISSION);

      expect(await storedAccount()).toEqual(created);
    });

    it('still lets the API login read the stored account', async () => {
      const rows: unknown[] = await appLogin.query(`SELECT * FROM core_sim.loan_accounts WHERE account_number = $1`, [created.accountNumber]);

      expect(rows).toHaveLength(1);
    });
  });
});

describe('simulated-core-banking: Core banking fault modes', () => {
  useCleanStore();
  it('Outage', async () => {
    faults.setMode('core_banking', 'outage');

    const { elapsedMs, error } = await settleTime(port.createLoanAccount(request(), { signal: AbortSignal.timeout(2000) }));

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as ServiceUnavailableError).cause).toBe('outage');
    expect((error as ServiceUnavailableError).service).toBe('core_banking');
    expect(elapsedMs).toBeLessThan(1000);
    await expectNothingStored();
  });

  it('Outage fails at once without any deadline being given', async () => {
    faults.setMode('core_banking', 'outage');

    const error = await rejectionOf(port.createLoanAccount(request()));

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as ServiceUnavailableError).cause).toBe('outage');
  });

  it('Timeout', async () => {
    faults.setMode('core_banking', 'timeout');
    const options = deadline();

    const { elapsedMs, error } = await settleTime(port.createLoanAccount(request(), options));

    expect(error).toBe(options.signal.reason);
    expect((error as Error).name).toBe('TimeoutError');
    expect(options.signal.aborted).toBe(true);
    expect(elapsedMs).toBeGreaterThanOrEqual(190);
    await expectNothingStored();
  });

  it('Timeout never answers on its own before the deadline', async () => {
    faults.setMode('core_banking', 'timeout');
    const options = deadline();
    let answered = false;
    const call = port.createLoanAccount(request(), options).then(
      () => {
        answered = true;
      },
      () => undefined,
    );

    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(answered).toBe(false);
    expect(options.signal.aborted).toBe(false);
    await call;
  });

  it('Timeout after the core committed, then a safe retry', async () => {
    faults.setMode('core_banking', 'timeout_after_commit');
    const given = request({ tenorMonths: 6 });

    const options = deadline();
    const { elapsedMs, error } = await settleTime(port.createLoanAccount(given, options));

    expect(error).toBe(options.signal.reason);
    expect((error as Error).name).toBe('TimeoutError');
    expect(elapsedMs).toBeGreaterThanOrEqual(190);
    expect(await accountsFor(given.externalReference)).toBe(1);

    faults.setMode('core_banking', 'normal');
    const retry = await port.createLoanAccount(given);

    expect(retry.accountNumber).toMatch(/^SIM-LA-\d{6}$/);
    expect(await accountsFor(given.externalReference)).toBe(1);
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
    expect(await linesFor(retry.accountNumber)).toBe(6);
    expect(await countRows(owner, 'processed_keys', { column: 'idempotency_key', value: given.idempotencyKey })).toBe(1);
    const stored: { account_number: string }[] = await owner.query(`SELECT account_number FROM core_sim.loan_accounts WHERE external_reference = $1`, [given.externalReference]);
    expect(stored[0]?.account_number).toBe(retry.accountNumber);
  });

  it('after a timeout after commit, a request with a new key for the same case is refused as already booked', async () => {
    faults.setMode('core_banking', 'timeout_after_commit');
    const given = request({ tenorMonths: 6 });
    await rejectionOf(port.createLoanAccount(given, deadline()));
    faults.setMode('core_banking', 'normal');

    const refusal = await refusalOf(port.createLoanAccount({ ...given, idempotencyKey: randomUUID() }));

    expect(refusal.code).toBe('ALREADY_BOOKED');
    expect(await countRows(owner, 'loan_accounts')).toBe(1);
  });

  it('after a timeout after commit, the stored account can be read back once the core answers again', async () => {
    faults.setMode('core_banking', 'timeout_after_commit');
    const given = request({ tenorMonths: 6 });
    await rejectionOf(port.createLoanAccount(given, deadline()));
    faults.setMode('core_banking', 'normal');
    const retry = await port.createLoanAccount(given);

    expect(await port.findLoanAccount({ tenantId, accountNumber: retry.accountNumber })).toEqual(retry);
  });

  it('answers again once the mode is set back to normal after an outage', async () => {
    faults.setMode('core_banking', 'outage');
    const given = request({ tenorMonths: 6 });
    await rejectionOf(port.createLoanAccount(given));
    faults.setMode('core_banking', 'normal');

    const account = await port.createLoanAccount(given);

    expect(account.schedule).toHaveLength(6);
    expect(await accountsFor(given.externalReference)).toBe(1);
  });

  describe('Quotes follow the fault mode', () => {
    it('fails at once as unavailable with cause "outage" in outage, then fails at the deadline in timeout_after_commit, storing nothing', async () => {
      faults.setMode('core_banking', 'outage');
      const outage = await settleTime(port.quote(quoteTerms(), { signal: AbortSignal.timeout(2000) }));
      faults.setMode('core_banking', 'timeout_after_commit');
      const options = deadline();
      const timedOut = await settleTime(port.quote(quoteTerms(), options));

      expect(outage.error).toBeInstanceOf(ServiceUnavailableError);
      expect((outage.error as ServiceUnavailableError).cause).toBe('outage');
      expect((outage.error as ServiceUnavailableError).service).toBe('core_banking');
      expect(outage.elapsedMs).toBeLessThan(1000);
      expect(options.signal.aborted).toBe(true);
      expect(timedOut.elapsedMs).toBeGreaterThanOrEqual(190);
      expect(timedOut.error).toBe(options.signal.reason);
      expect((timedOut.error as Error).name).toBe('TimeoutError');
      await expectNothingStored();
    });

    it('fails at once in outage even without a deadline', async () => {
      faults.setMode('core_banking', 'outage');

      const error = await rejectionOf(port.quote(quoteTerms()));

      expect(error).toBeInstanceOf(ServiceUnavailableError);
      expect((error as ServiceUnavailableError).cause).toBe('outage');
    });

    it('fails at the deadline in timeout mode and never answers before it', async () => {
      faults.setMode('core_banking', 'timeout');
      const options = deadline();
      let answered = false;
      const started = performance.now();
      const call = port.quote(quoteTerms(), options).then(
        () => {
          answered = true;
        },
        (error: unknown) => error,
      );

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(answered).toBe(false);
      expect(options.signal.aborted).toBe(false);
      const error = await call;

      expect(performance.now() - started).toBeGreaterThanOrEqual(190);
      expect(error).toBe(options.signal.reason);
      expect((error as Error).name).toBe('TimeoutError');
      await expectNothingStored();
    });

    it('a quote in timeout_after_commit behaves as timeout: it commits nothing before or after the deadline', async () => {
      faults.setMode('core_banking', 'timeout_after_commit');
      const options = deadline();
      const call = rejectionOf(port.quote(quoteTerms(), options));

      expect(await countRows(owner, 'loan_accounts')).toBe(0);
      await call;

      await expectNothingStored();
    });

    it('answers again once the mode is set back to normal', async () => {
      faults.setMode('core_banking', 'outage');
      await rejectionOf(port.quote(quoteTerms()));
      faults.setMode('core_banking', 'normal');

      const quote = await port.quote(quoteTerms());

      expect(quote.interest).toBe('69120.00');
    });

    it('applies the fault mode before it checks the terms: invalid terms in outage fail as unavailable', async () => {
      faults.setMode('core_banking', 'outage');

      const error = await rejectionOf(port.quote(quoteTerms({ principal: '120000.001' })));

      expect(error).toBeInstanceOf(ServiceUnavailableError);
    });
  });

  describe('Reads follow the fault mode', () => {
    it('fails at once as unavailable with cause "outage" in outage, then fails at the deadline in timeout_after_commit', async () => {
      const created = await port.createLoanAccount(request({ tenorMonths: 6 }));
      const query = { tenantId, accountNumber: created.accountNumber };

      faults.setMode('core_banking', 'outage');
      const outage = await settleTime(port.findLoanAccount(query, { signal: AbortSignal.timeout(2000) }));
      faults.setMode('core_banking', 'timeout_after_commit');
      const options = deadline();
      const timedOut = await settleTime(port.findLoanAccount(query, options));

      expect(outage.error).toBeInstanceOf(ServiceUnavailableError);
      expect((outage.error as ServiceUnavailableError).cause).toBe('outage');
      expect(outage.elapsedMs).toBeLessThan(1000);
      expect(options.signal.aborted).toBe(true);
      expect(timedOut.elapsedMs).toBeGreaterThanOrEqual(190);
      expect(timedOut.error).toBe(options.signal.reason);
      expect((timedOut.error as Error).name).toBe('TimeoutError');
    });

    it('fails at the deadline in timeout mode', async () => {
      const created = await port.createLoanAccount(request({ tenorMonths: 6 }));
      faults.setMode('core_banking', 'timeout');
      const options = deadline();

      const { elapsedMs, error } = await settleTime(port.findLoanAccount({ tenantId, accountNumber: created.accountNumber }, options));

      expect(elapsedMs).toBeGreaterThanOrEqual(190);
      expect(error).toBe(options.signal.reason);
      expect((error as Error).name).toBe('TimeoutError');
    });

    it('does not answer "no account" for an unknown account in outage: it fails as unavailable', async () => {
      faults.setMode('core_banking', 'outage');

      const error = await rejectionOf(port.findLoanAccount({ tenantId, accountNumber: 'SIM-LA-999999' }, { signal: AbortSignal.timeout(2000) }));

      expect(error).toBeInstanceOf(ServiceUnavailableError);
    });

    it('a read in timeout_after_commit stores nothing and changes nothing', async () => {
      const created = await port.createLoanAccount(request({ tenorMonths: 6 }));
      faults.setMode('core_banking', 'timeout_after_commit');
      await rejectionOf(port.findLoanAccount({ tenantId, accountNumber: created.accountNumber }, deadline()));
      faults.setMode('core_banking', 'normal');

      expect(await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber })).toEqual(created);
      expect(await countRows(owner, 'loan_accounts')).toBe(1);
    });
  });
});

describe('simulated-core-banking: A create whose deadline has already passed stores nothing', () => {
  useCleanStore();

  it('Deadline already passed', async () => {
    const options = passedDeadline();
    const before = await tableCounts(owner);

    const error = await rejectionOf(port.createLoanAccount(request(), options));

    expect(options.signal.aborted).toBe(true);
    expect(error).toBe(options.signal.reason);
    expect((error as Error).name).toBe('TimeoutError');
    expect(await tableCounts(owner)).toEqual(before);
    await expectNothingStored();
  });

  it('fails with the reason of a deadline that fired for real (AbortSignal.timeout awaited until aborted)', async () => {
    const options = { signal: AbortSignal.timeout(1) };
    await new Promise<void>((resolve) => options.signal.addEventListener('abort', () => resolve(), { once: true }));
    const before = await tableCounts(owner);

    const error = await rejectionOf(port.createLoanAccount(request(), options));

    expect(error).toBe(options.signal.reason);
    expect((error as Error).name).toBe('TimeoutError');
    expect(await tableCounts(owner)).toEqual(before);
  });

  it.each(['normal', 'outage', 'timeout', 'timeout_after_commit'] as const)('in mode %s, fails with the deadline reason and stores nothing', async (mode) => {
    faults.setMode('core_banking', mode);
    const options = passedDeadline();
    const before = await tableCounts(owner);

    const error = await rejectionOf(port.createLoanAccount(request(), options));

    expect(error).toBe(options.signal.reason);
    expect(error).not.toBeInstanceOf(ServiceUnavailableError);
    expect(await tableCounts(owner)).toEqual(before);
    await expectNothingStored();
  });

  it('fails at once rather than waiting out a timeout mode', async () => {
    faults.setMode('core_banking', 'timeout');
    const options = passedDeadline();

    const { elapsedMs, error } = await settleTime(port.createLoanAccount(request(), options));

    expect(error).toBe(options.signal.reason);
    expect(elapsedMs).toBeLessThan(1000);
  });

  it('fails with the exact reason the signal was aborted with, whatever it is', async () => {
    const controller = new AbortController();
    const reason = new Error('caller gave up');
    controller.abort(reason);

    const error = await rejectionOf(port.createLoanAccount(request(), { signal: controller.signal }));

    expect(error).toBe(reason);
    await expectNothingStored();
  });

  it('fails with the signal default AbortError reason when it was aborted without one', async () => {
    const controller = new AbortController();
    controller.abort();

    const error = await rejectionOf(port.createLoanAccount(request(), { signal: controller.signal }));

    expect(error).toBe(controller.signal.reason);
    expect((error as Error).name).toBe('AbortError');
    await expectNothingStored();
  });

  it('does not fail with a raw database error', async () => {
    const error = await rejectionOf(port.createLoanAccount(request(), passedDeadline()));

    expect(error).not.toBeInstanceOf(ServiceRejectedError);
    expect(String((error as Error).message)).not.toMatch(PERMISSION);
    expect(String((error as Error).message)).not.toMatch(/relation|column|violates|syntax error/i);
  });

  it('stores no idempotency record, so the same request can be sent again and creates one account', async () => {
    const given = request({ tenorMonths: 6 });
    await rejectionOf(port.createLoanAccount(given, passedDeadline()));
    expect(await countRows(owner, 'processed_keys')).toBe(0);

    const account = await port.createLoanAccount(given);

    expect(account.schedule).toHaveLength(6);
    expect(await accountsFor(given.externalReference)).toBe(1);
    expect(await countRows(owner, 'processed_keys', { column: 'idempotency_key', value: given.idempotencyKey })).toBe(1);
  });

  it('leaves an account the tenant already holds untouched', async () => {
    const created = await port.createLoanAccount(request({ tenorMonths: 6 }));
    const before = await tableCounts(owner);

    await rejectionOf(port.createLoanAccount(request({ tenorMonths: 6 }), passedDeadline()));

    expect(await tableCounts(owner)).toEqual(before);
    expect(await port.findLoanAccount({ tenantId, accountNumber: created.accountNumber })).toEqual(created);
  });
});

describe('simulated-core-banking: The core banking fault mode is configured when the API starts', () => {
  function envWithout(...names: string[]): Record<string, string | undefined> {
    loadExampleEnv();
    const env: Record<string, string | undefined> = { ...process.env, NODE_ENV: 'test', DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test' };
    for (const name of names) {
      delete env[name];
    }
    return env;
  }

  it('Unset means normal', () => {
    const config = loadAppConfig(envWithout('SIM_CORE_BANKING_MODE'));

    expect(config.simulatedCore.coreBankingMode).toBe('normal');
  });

  it('Unset means normal: the started API holds the simulated core in normal mode', async () => {
    const started = await createTestApp({ env: { SIM_CORE_BANKING_MODE: '' } });
    try {
      expect(started.app.get(SimulatedServiceFaults).getMode('core_banking')).toBe('normal');
    } finally {
      await started.app.close();
    }
  });

  it.each(['normal', 'outage', 'timeout', 'timeout_after_commit'])('starts with SIM_CORE_BANKING_MODE=%s and holds that mode', async (mode) => {
    const started = await createTestApp({ env: { SIM_CORE_BANKING_MODE: mode } });
    try {
      expect(started.app.get(SimulatedServiceFaults).getMode('core_banking')).toBe(mode);
    } finally {
      await started.app.close();
    }
  });

  it('Invalid value', () => {
    let error: unknown;
    try {
      loadAppConfig({ ...envWithout(), SIM_CORE_BANKING_MODE: 'broken' });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).message).toContain('SIM_CORE_BANKING_MODE');
    expect((error as ConfigError).message).not.toContain('broken');
    expect((error as ConfigError).problems.join('\n')).not.toContain('broken');
  });

  it('Invalid value: the API refuses to start and the error names the variable without printing the value', async () => {
    const error = await rejectionOf(createTestApp({ env: { SIM_CORE_BANKING_MODE: 'broken' } }));

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('SIM_CORE_BANKING_MODE');
    expect((error as Error).message).not.toContain('broken');
  });

  it.each(['NORMAL', 'sideways', 'timeout-after-commit'])('refuses the value %s and does not print it', async (value) => {
    const error = await rejectionOf(createTestApp({ env: { SIM_CORE_BANKING_MODE: value } }));

    expect((error as Error).message).toContain('SIM_CORE_BANKING_MODE');
    expect((error as Error).message).not.toContain(value);
  });
});
