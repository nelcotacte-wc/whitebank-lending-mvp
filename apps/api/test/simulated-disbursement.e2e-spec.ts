import { randomUUID } from 'node:crypto';
import { buildDataSourceOptions } from '@whitebank-lending-mvp/base';
import { loadExampleEnv, testAppDatabaseConfig } from '@whitebank-lending-mvp/base/testing';
import {
  CORE_BANKING_PORT,
  type CoreBankingPort,
  type CreateLoanAccountRequest,
  DISBURSEMENT_PORT,
  type DisburseRequest,
  type DisbursementPort,
  type Disbursement,
  type LoanAccount,
  ServiceRejectedError,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { DataSource, type QueryRunner } from 'typeorm';
import { fingerprintDisburse } from '../src/adapters/core-sim/request-fingerprint';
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

const AMOUNT_NET = '117600.00';
/** A synthetic settlement account (10 to 16 digits); task 2.1 makes the simulator validate and store it. */
const DESTINATION = '100200300401';
/** The destination the net and gross proceeds Scenarios, and the destination-changed replay Scenario, name. */
const DESTINATION_OTHER = '100200300402';

let testApp: TestApp;
let owner: DataSource;
let appLogin: DataSource;
let core: CoreBankingPort;
let port: DisbursementPort;
let faults: SimulatedServiceFaults;
let tenantId: string;

beforeAll(async () => {
  testApp = await createTestApp();
  owner = await ownerConnection(testApp.app);
  appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
  core = testApp.app.get<CoreBankingPort>(CORE_BANKING_PORT);
  port = testApp.app.get<DisbursementPort>(DISBURSEMENT_PORT);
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
    faults.setMode('disbursement', 'normal');
    setClockTo(testApp.clock, '2026-12-15T02:00:00Z');
    tenantId = randomUUID();
  });
}

/** A simulated loan account with principal 120000.00, created through the core banking port. */
async function openAccount(overrides: Partial<CreateLoanAccountRequest> = {}): Promise<LoanAccount> {
  return core.createLoanAccount(createRequest(tenantId, { tenorMonths: 6, ...overrides }));
}

function disburseRequest(account: LoanAccount, overrides: Partial<DisburseRequest> = {}): DisburseRequest {
  return { tenantId, idempotencyKey: randomUUID(), accountNumber: account.accountNumber, amount: AMOUNT_NET, destinationAccount: DESTINATION, ...overrides };
}

async function disbursementsFor(accountNumber: string): Promise<number> {
  const rows: { count: string }[] = await owner.query(
    `SELECT count(*)::text AS count FROM core_sim.disbursements d
       JOIN core_sim.loan_accounts a ON a.id = d.loan_account_id WHERE a.account_number = $1`,
    [accountNumber],
  );
  return Number(rows[0]?.count);
}

async function storedAmounts(): Promise<string[]> {
  const rows: { amount: string }[] = await owner.query('SELECT amount::text AS amount FROM core_sim.disbursements ORDER BY amount');
  return rows.map((row) => row.amount);
}

async function storedDestinations(): Promise<string[]> {
  const rows: { destination_account: string }[] = await owner.query('SELECT destination_account FROM core_sim.disbursements ORDER BY destination_account');
  return rows.map((row) => row.destination_account);
}

async function disbursementKeys(): Promise<number> {
  return countRows(owner, 'processed_keys', { column: 'service', value: 'disbursement' });
}

describe('simulated-disbursement: A disbursement pays the given amount against a simulated loan account', () => {
  useCleanStore();
  it('Disbursing net proceeds', async () => {
    const account = await openAccount();
    expect(account.principal).toBe('120000.00');

    const result = await port.disburse(disburseRequest(account, { amount: '117600.00', destinationAccount: DESTINATION_OTHER }));

    expect(result.reference).toMatch(/^SIM-DB-\d{6}$/);
    expect(result.accountNumber).toBe(account.accountNumber);
    expect(result.amount).toBe('117600.00');
    expect(result.destinationAccount).toBe('100200300402');
  });

  it('Disbursing gross proceeds', async () => {
    const account = await openAccount();
    expect(account.principal).toBe('120000.00');

    await port.disburse(disburseRequest(account, { amount: '120000.00', destinationAccount: DESTINATION_OTHER }));

    expect(await storedAmounts()).toEqual(['120000.00']);
  });

  it('The destination account is stored', async () => {
    const account = await openAccount({ principal: '150000.00' });
    expect(account.principal).toBe('150000.00');

    const result = await port.disburse(disburseRequest(account, { amount: '147000.00', destinationAccount: '100200300401' }));

    expect(await storedDestinations()).toEqual(['100200300401']);
    expect(result.destinationAccount).toBe('100200300401');
  });

  it('stores exactly the amount given and returns the time it was made', async () => {
    const account = await openAccount();

    const result = await port.disburse(disburseRequest(account, { amount: '117600.00' }));

    expect(await storedAmounts()).toEqual(['117600.00']);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
    expect(Number.isNaN(Date.parse(result.disbursedAt))).toBe(false);
  });

  it('pays the given amount even when it is the smallest centavo', async () => {
    const account = await openAccount();

    const result = await port.disburse(disburseRequest(account, { amount: '0.01' }));

    expect(result.amount).toBe('0.01');
    expect(await storedAmounts()).toEqual(['0.01']);
  });

  it('gives two disbursements different references', async () => {
    const first = await port.disburse(disburseRequest(await openAccount()));
    const second = await port.disburse(disburseRequest(await openAccount()));

    expect(second.reference).not.toBe(first.reference);
  });
});

describe('simulated-disbursement: Every disbursement result is labelled as simulated', () => {
  useCleanStore();
  it('Result labels', async () => {
    const account = await openAccount();

    const result: Disbursement = await port.disburse(disburseRequest(account));

    expect(result.simulated).toBe(true);
    expect(result.provider).toBe('Simulated disbursement');
    expect(result.reference).toMatch(/^SIM-DB-\d{6}$/);
  });
});

describe('simulated-disbursement: The amount must be positive, exact and no more than the principal', () => {
  useCleanStore();
  it('More than the principal', async () => {
    const account = await openAccount();

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { amount: '120000.01' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['amount']);
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await disbursementKeys()).toBe(0);
  });

  describe('Zero or too many decimal places', () => {
    it.each(['0.00', '117600.005'])('refuses "%s", naming the amount, and stores nothing', async (amount) => {
      const account = await openAccount();

      const refusal = await refusalOf(port.disburse(disburseRequest(account, { amount })));

      expect(refusal.code).toBe('INVALID_REQUEST');
      expect(refusal.details.fields).toEqual(['amount']);
      expect(await countRows(owner, 'disbursements')).toBe(0);
      expect(await disbursementKeys()).toBe(0);
    });

    it.each(['0', '-1.00', '-0.01', '', ' 100.00', '1e5', '1,000.00', 'abc', '100.'])('refuses the malformed amount "%s"', async (amount) => {
      const account = await openAccount();

      const refusal = await refusalOf(port.disburse(disburseRequest(account, { amount })));

      expect(refusal.code).toBe('INVALID_REQUEST');
      expect(refusal.details.fields).toEqual(['amount']);
      expect(await countRows(owner, 'disbursements')).toBe(0);
    });

    it('refuses an amount given as a number rather than a decimal string', async () => {
      const account = await openAccount();

      const refusal = await refusalOf(port.disburse(disburseRequest(account, { amount: 117600 as unknown as string })));

      expect(refusal.code).toBe('INVALID_REQUEST');
      expect(refusal.details.fields).toEqual(['amount']);
    });
  });

  it('accepts an amount equal to the principal and refuses one a centavo more, for a principal that is not round', async () => {
    const account = await openAccount({ principal: '20001.25' });

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { amount: '20001.26' })));
    const result = await port.disburse(disburseRequest(account, { amount: '20001.25' }));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(result.amount).toBe('20001.25');
  });

  it('a refused amount leaves the account free to be disbursed afterwards', async () => {
    const account = await openAccount();
    await refusalOf(port.disburse(disburseRequest(account, { amount: '120000.01' })));

    const result = await port.disburse(disburseRequest(account));

    expect(result.amount).toBe(AMOUNT_NET);
    expect(await countRows(owner, 'disbursements')).toBe(1);
  });

  it('does not put the refused amount in the refusal', async () => {
    const account = await openAccount();

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { amount: '117600.005' })));

    expect(JSON.stringify([refusal.message, refusal.details])).not.toContain('117600.005');
  });

  it.each<[string, Partial<DisburseRequest>, string]>([
    ['a tenant that is not a UUID', { tenantId: 'tenant-1' }, 'tenantId'],
    ['an idempotency key that is not a UUID', { idempotencyKey: 'retry-1' }, 'idempotencyKey'],
    ['an account number of 65 characters', { accountNumber: 'x'.repeat(65) }, 'accountNumber'],
    ['an empty account number', { accountNumber: '' }, 'accountNumber'],
  ])('refuses %s as INVALID_REQUEST naming it', async (_name, change, field) => {
    const account = await openAccount();

    const refusal = await refusalOf(port.disburse(disburseRequest(account, change)));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toContain(field);
    expect(await countRows(owner, 'disbursements')).toBe(0);
  });
});

describe('simulated-disbursement: Invalid disbursement requests are refused without storing anything', () => {
  useCleanStore();

  it('Account number with a control character', async () => {
    const account = await openAccount();
    faults.setMode('disbursement', 'normal');
    const before = await tableCounts(owner);

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { accountNumber: 'SIM-LA-\u0000' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['accountNumber']);
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await tableCounts(owner)).toEqual(before);
  });

  it.each<[string, (accountNumber: string) => string]>([
    ['NUL at the start', (n) => `\u0000${n}`],
    ['NUL in the middle', (n) => `${n.slice(0, 4)}\u0000${n.slice(4)}`],
    ['NUL after the number of the account being paid', (n) => `${n}\u0000`],
    ['a line feed', (n) => `${n}\n`],
    ['a carriage return', (n) => `${n}\r`],
    ['a tab', (n) => `${n.slice(0, 4)}\t${n.slice(4)}`],
    ['start of heading (0x01)', (n) => `${n}\u0001`],
    ['unit separator (0x1f)', (n) => `${n}\u001f`],
    ['delete (0x7f)', (n) => `${n}\u007f`],
    ['a space', (n) => `${n} `],
  ])('refuses an account number with %s as INVALID_REQUEST naming it, and stores nothing', async (_name, corrupt) => {
    const account = await openAccount();
    const before = await tableCounts(owner);

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { accountNumber: corrupt(account.accountNumber) })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['accountNumber']);
    expect(await tableCounts(owner)).toEqual(before);
  });

  it('refuses a NUL inside an otherwise 64-character account number rather than failing in the database', async () => {
    const account = await openAccount();
    const before = await tableCounts(owner);

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { accountNumber: `${'x'.repeat(31)}\u0000${'x'.repeat(32)}` })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['accountNumber']);
    expect(await tableCounts(owner)).toEqual(before);
  });

  it('names the account number alongside any other invalid field', async () => {
    const account = await openAccount();

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { accountNumber: 'SIM-LA-\u0000', amount: '0.00' })));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect([...(refusal.details.fields ?? [])].sort()).toEqual(['accountNumber', 'amount']);
  });

  it('does not put the control character in the refusal', async () => {
    const account = await openAccount();

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { accountNumber: 'SIM-LA-\u0000' })));

    expect(refusal.message).not.toContain('\u0000');
    expect(JSON.stringify(refusal.details)).not.toContain('SIM-LA-');
  });

  it('leaves the account free to be disbursed afterwards, with the same key', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);
    await refusalOf(port.disburse({ ...given, accountNumber: 'SIM-LA-\u0000' }));

    const result = await port.disburse(given);

    expect(result.accountNumber).toBe(account.accountNumber);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
  });
});

describe('simulated-disbursement: Invalid disbursement requests are refused without storing anything (destination account)', () => {
  useCleanStore();

  it('Destination account missing', async () => {
    const account = await openAccount();
    faults.setMode('disbursement', 'normal');
    const given: Record<string, unknown> = { ...disburseRequest(account) };
    delete given['destinationAccount'];
    const before = await tableCounts(owner);

    const refusal = await refusalOf(port.disburse(given as unknown as DisburseRequest));

    expect(refusal.code).toBe('INVALID_REQUEST');
    expect(refusal.details.fields).toEqual(['destinationAccount']);
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await tableCounts(owner)).toEqual(before);
  });

  it.each(['123456789', '12345678901234567', '10020030040A', '1002-0030-0401', ''])(
    'Destination account of the wrong length or with other characters: refuses "%s", naming destinationAccount, and stores nothing',
    async (destinationAccount) => {
      const account = await openAccount();
      faults.setMode('disbursement', 'normal');
      const before = await tableCounts(owner);

      const refusal = await refusalOf(port.disburse(disburseRequest(account, { destinationAccount })));

      expect(refusal.code).toBe('INVALID_REQUEST');
      expect(refusal.details.fields).toEqual(['destinationAccount']);
      expect(await countRows(owner, 'disbursements')).toBe(0);
      expect(await tableCounts(owner)).toEqual(before);
    },
  );

  it('Destination accounts at the length limits', async () => {
    const shortest = await openAccount();
    const longest = await openAccount();
    faults.setMode('disbursement', 'normal');

    const first = await port.disburse(disburseRequest(shortest, { destinationAccount: '1234567890' }));
    const second = await port.disburse(disburseRequest(longest, { destinationAccount: '1234567890123456' }));

    expect(first.destinationAccount).toBe('1234567890');
    expect(second.destinationAccount).toBe('1234567890123456');
    expect(await storedDestinations()).toEqual(['1234567890', '1234567890123456']);
  });
});

describe('simulated-disbursement: The account must exist in the simulated core for the same tenant', () => {
  useCleanStore();
  it('Unknown account', async () => {
    const refusal = await refusalOf(port.disburse({ tenantId, idempotencyKey: randomUUID(), accountNumber: 'SIM-LA-999999', amount: AMOUNT_NET, destinationAccount: DESTINATION }));

    expect(refusal.code).toBe('ACCOUNT_NOT_FOUND');
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await disbursementKeys()).toBe(0);
  });

  it("Another tenant's account", async () => {
    const account = await openAccount();

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { tenantId: randomUUID() })));

    expect(refusal.code).toBe('ACCOUNT_NOT_FOUND');
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await disbursementKeys()).toBe(0);
  });

  it("a refusal for another tenant's account leaves the account free for its own tenant", async () => {
    const account = await openAccount();
    await refusalOf(port.disburse(disburseRequest(account, { tenantId: randomUUID() })));

    const result = await port.disburse(disburseRequest(account));

    expect(result.accountNumber).toBe(account.accountNumber);
  });

  it('does not tell a caller whether an account exists under another tenant: the refusal is the same as for an unknown account', async () => {
    const account = await openAccount();

    const other = await refusalOf(port.disburse(disburseRequest(account, { tenantId: randomUUID() })));
    const unknown = await refusalOf(port.disburse({ tenantId, idempotencyKey: randomUUID(), accountNumber: 'SIM-LA-999999', amount: AMOUNT_NET, destinationAccount: DESTINATION }));

    expect({ code: other.code, details: other.details }).toEqual({ code: unknown.code, details: unknown.details });
  });
});

describe('simulated-disbursement: The same idempotency key returns the same disbursement', () => {
  useCleanStore();
  it('Retry with the same key', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);

    const first = await port.disburse(given);
    const second = await port.disburse(given);

    expect(second.reference).toBe(first.reference);
    expect(second).toEqual(first);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
    expect(await disbursementKeys()).toBe(1);
  });

  it('A replay returns the destination account', async () => {
    const account = await openAccount();
    const given = disburseRequest(account, { destinationAccount: '100200300401' });
    const first = await port.disburse(given);

    const replay = await port.disburse(given);

    expect(replay.reference).toBe(first.reference);
    expect(replay.destinationAccount).toBe('100200300401');
  });

  it('Two identical requests at the same time', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);

    const [first, second] = await Promise.all([port.disburse(given), port.disburse(given)]);

    expect(second.reference).toBe(first.reference);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
    expect(await countRows(owner, 'disbursements')).toBe(1);
  });

  it('answers ten identical concurrent requests with one reference and stores one disbursement', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);

    const results = await Promise.all(Array.from({ length: 10 }, () => port.disburse(given)));

    expect(new Set(results.map((result) => result.reference)).size).toBe(1);
    expect(await countRows(owner, 'disbursements')).toBe(1);
    expect(await disbursementKeys()).toBe(1);
  });

  it('keeps a core banking key and a disbursement key apart: the same UUID can open an account and disburse against it', async () => {
    const key = randomUUID();
    const account = await openAccount({ idempotencyKey: key });

    const result = await port.disburse(disburseRequest(account, { idempotencyKey: key }));

    expect(result.accountNumber).toBe(account.accountNumber);
    expect(await countRows(owner, 'processed_keys')).toBe(2);
  });
});

describe('simulated-disbursement: An idempotency key cannot be reused for a different disbursement', () => {
  useCleanStore();
  it('Same key, different amount', async () => {
    const account = await openAccount();
    const given = disburseRequest(account, { amount: '117600.00' });
    await port.disburse(given);

    const refusal = await refusalOf(port.disburse({ ...given, amount: '120000.00' }));

    expect(refusal.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await storedAmounts()).toEqual(['117600.00']);
  });

  it('Same key, different destination account', async () => {
    const account = await openAccount();
    const given = disburseRequest(account, { amount: '117600.00', destinationAccount: '100200300402' });
    await port.disburse(given);

    const refusal = await refusalOf(port.disburse({ ...given, destinationAccount: '100200300499' }));

    expect(refusal.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await countRows(owner, 'disbursements')).toBe(1);
    expect(await storedDestinations()).toEqual(['100200300402']);
  });

  it('refuses the same key with a different account number and stores nothing more', async () => {
    const first = await openAccount();
    const second = await openAccount();
    const given = disburseRequest(first);
    await port.disburse(given);

    const refusal = await refusalOf(port.disburse({ ...given, accountNumber: second.accountNumber }));

    expect(refusal.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await disbursementsFor(second.accountNumber)).toBe(0);
    expect(await countRows(owner, 'disbursements')).toBe(1);
  });

  it.each(['117600', '117600.0'])('compares amounts by value: "%s" is the same request as "117600.00" and returns the first disbursement', async (written) => {
    const account = await openAccount();
    const given = disburseRequest(account, { amount: '117600.00' });
    const first = await port.disburse(given);

    const second = await port.disburse({ ...given, amount: written });

    expect(second).toEqual(first);
    expect(await countRows(owner, 'disbursements')).toBe(1);
  });

  it('does not put a stored amount in the refusal', async () => {
    const account = await openAccount();
    const given = disburseRequest(account, { amount: '117600.00' });
    await port.disburse(given);

    const refusal = await refusalOf(port.disburse({ ...given, amount: '120000.00' }));

    expect(JSON.stringify([refusal.message, refusal.details])).not.toMatch(/117600|120000/);
  });
});

describe('simulated-disbursement: One disbursement per loan account', () => {
  useCleanStore();
  it('A second key for the same account', async () => {
    const account = await openAccount();
    const first = await port.disburse(disburseRequest(account));

    const refusal = await refusalOf(port.disburse(disburseRequest(account)));

    expect(refusal.code).toBe('ALREADY_DISBURSED');
    expect(refusal.details.existingReference).toBe(first.reference);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
    expect(await disbursementKeys()).toBe(1);
  });

  it('refuses a second disbursement of a different amount for the same account', async () => {
    const account = await openAccount();
    const first = await port.disburse(disburseRequest(account, { amount: '117600.00' }));

    const refusal = await refusalOf(port.disburse(disburseRequest(account, { amount: '2400.00' })));

    expect(refusal.code).toBe('ALREADY_DISBURSED');
    expect(refusal.details.existingReference).toBe(first.reference);
    expect(await storedAmounts()).toEqual(['117600.00']);
  });

  it('Two keys for the same account at the same time', async () => {
    const account = await openAccount();

    const outcomes = await Promise.allSettled([port.disburse(disburseRequest(account)), port.disburse(disburseRequest(account))]);

    const fulfilled = outcomes.filter((outcome): outcome is PromiseFulfilledResult<Disbursement> => outcome.status === 'fulfilled');
    const rejected = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const refusal = rejected[0]?.reason as unknown;
    expect(refusal).toBeInstanceOf(ServiceRejectedError);
    expect((refusal as ServiceRejectedError).code).toBe('ALREADY_DISBURSED');
    expect((refusal as ServiceRejectedError).details.existingReference).toBe(fulfilled[0]?.value.reference);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
    expect(await disbursementKeys()).toBe(1);
  });

  it('lets exactly one of ten concurrent keys disburse the account, and refuses the other nine', async () => {
    const account = await openAccount();

    const outcomes = await Promise.allSettled(Array.from({ length: 10 }, () => port.disburse(disburseRequest(account))));

    const refusals = outcomes.flatMap((outcome) => (outcome.status === 'rejected' ? [outcome.reason as unknown] : []));
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(refusals).toHaveLength(9);
    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(ServiceRejectedError);
      expect((refusal as ServiceRejectedError).code).toBe('ALREADY_DISBURSED');
    }
    expect(await countRows(owner, 'disbursements')).toBe(1);
  });

  it('disburses a different account of the same tenant independently', async () => {
    const first = await openAccount();
    const second = await openAccount();
    await port.disburse(disburseRequest(first));

    const result = await port.disburse(disburseRequest(second));

    expect(result.accountNumber).toBe(second.accountNumber);
    expect(await countRows(owner, 'disbursements')).toBe(2);
  });
});

describe('simulated-disbursement: A unique violation from a winner that commits later is resolved, not leaked', () => {
  useCleanStore();

  /** Inserts, uncommitted and as the owner, a disbursement of the net amount for the account and its idempotency record. Returns its reference. */
  async function plantDisbursement(runner: QueryRunner, held: DisburseRequest): Promise<string> {
    const disbursements: { reference: string }[] = await runner.query(
      `INSERT INTO core_sim.disbursements (tenant_id, idempotency_key, loan_account_id, amount, destination_account)
       SELECT $1::uuid, $2::uuid, a.id, ${AMOUNT_NET}, $4 FROM core_sim.loan_accounts a WHERE a.tenant_id = $1::uuid AND a.account_number = $3
       RETURNING reference`,
      [held.tenantId, held.idempotencyKey, held.accountNumber, held.destinationAccount],
    );
    const planted = disbursements[0];
    if (planted === undefined) throw new Error('The planted disbursement was not returned');
    await runner.query(
      `INSERT INTO core_sim.processed_keys (service, tenant_id, idempotency_key, request_fingerprint, resource_reference)
       VALUES ('disbursement', $1, $2, $3, $4)`,
      [held.tenantId, held.idempotencyKey, fingerprintDisburse(held), planted.reference],
    );
    return planted.reference;
  }

  it('replays the winner when the same key and the same request were committed while the call waited on the unique index', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);
    let plantedReference = '';

    const outcome = await settleAfterOwnerCommits(
      owner,
      async (runner) => {
        plantedReference = await plantDisbursement(runner, given);
      },
      () => port.disburse(given),
    );

    expect(outcome.status).toBe('fulfilled');
    const result = (outcome as PromiseFulfilledResult<Disbursement>).value;
    expect(result.reference).toBe(plantedReference);
    expect(result.accountNumber).toBe(account.accountNumber);
    expect(result.amount).toBe(AMOUNT_NET);
    expect(await countRows(owner, 'disbursements')).toBe(1);
    expect(await disbursementKeys()).toBe(1);
  });

  it('refuses a different key for the same account as already disbursed when the winner commits while the call waits', async () => {
    const account = await openAccount();
    const winner = disburseRequest(account);
    let plantedReference = '';

    const outcome = await settleAfterOwnerCommits(
      owner,
      async (runner) => {
        plantedReference = await plantDisbursement(runner, winner);
      },
      () => port.disburse(disburseRequest(account)),
    );

    expect(outcome.status).toBe('rejected');
    const refusal = (outcome as PromiseRejectedResult).reason as unknown;
    expect(refusal).toBeInstanceOf(ServiceRejectedError);
    expect((refusal as ServiceRejectedError).code).toBe('ALREADY_DISBURSED');
    expect((refusal as ServiceRejectedError).details.existingReference).toBe(plantedReference);
    expect(await countRows(owner, 'disbursements')).toBe(1);
    expect(await disbursementKeys()).toBe(1);
  });

  it('refuses the same key with a different amount as a reused key when the winner commits while the call waits', async () => {
    const account = await openAccount();
    const winner = disburseRequest(account);

    const outcome = await settleAfterOwnerCommits(
      owner,
      async (runner) => {
        await plantDisbursement(runner, winner);
      },
      () => port.disburse({ ...winner, amount: '120000.00' }),
    );

    expect(outcome.status).toBe('rejected');
    const refusal = (outcome as PromiseRejectedResult).reason as unknown;
    expect(refusal).toBeInstanceOf(ServiceRejectedError);
    expect((refusal as ServiceRejectedError).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await storedAmounts()).toEqual([AMOUNT_NET]);
  });
});

describe('simulated-disbursement: Disbursement records cannot be changed or deleted', () => {
  useCleanStore();
  let made: Disbursement;

  beforeEach(async () => {
    made = await port.disburse(disburseRequest(await openAccount()));
  });

  it('Update refused: an update of the amount, even by the database owner, leaves the amount unchanged', async () => {
    await expect(owner.query(`UPDATE core_sim.disbursements SET amount = 1.00`)).rejects.toThrow();

    expect(await storedAmounts()).toEqual([AMOUNT_NET]);
  });

  it.each(['disbursements', 'processed_keys'] as const)('refuses even an update that changes nothing in %s, so it is the immutability guard that refuses', async (table) => {
    const column = table === 'disbursements' ? 'amount' : 'service';

    await expect(owner.query(`UPDATE core_sim.${table} SET ${column} = ${column}`)).rejects.toThrow();
  });

  it.each(['disbursements', 'processed_keys'] as const)('refuses a delete from %s even by the database owner and keeps every row', async (table) => {
    await expect(owner.query(`DELETE FROM core_sim.${table}`)).rejects.toThrow();

    expect(await countRows(owner, table)).toBeGreaterThanOrEqual(1);
    expect(await storedAmounts()).toEqual([AMOUNT_NET]);
  });

  describe('Delete refused for the API login', () => {
    it.each(['disbursements', 'processed_keys'] as const)('refuses the API login a delete from %s', async (table) => {
      const before = await countRows(owner, table);

      await expect(appLogin.query(`DELETE FROM core_sim.${table}`)).rejects.toThrow(PERMISSION);

      expect(await countRows(owner, table)).toBe(before);
    });

    it('refuses the API login an update of the amount', async () => {
      await expect(appLogin.query('UPDATE core_sim.disbursements SET amount = 1.00')).rejects.toThrow(PERMISSION);

      expect(await storedAmounts()).toEqual([AMOUNT_NET]);
    });

    it('refuses the API login a truncate of the disbursements', async () => {
      await expect(appLogin.query('TRUNCATE core_sim.disbursements')).rejects.toThrow(PERMISSION);

      expect(await countRows(owner, 'disbursements')).toBe(1);
    });

    it('still lets the API login read the stored disbursement', async () => {
      const rows: { reference: string }[] = await appLogin.query('SELECT reference FROM core_sim.disbursements');

      expect(rows.map((row) => row.reference)).toEqual([made.reference]);
    });
  });
});

describe('simulated-disbursement: Disbursement fault modes', () => {
  useCleanStore();
  it('Outage', async () => {
    const account = await openAccount();
    faults.setMode('disbursement', 'outage');

    const { elapsedMs, error } = await settleTime(port.disburse(disburseRequest(account), { signal: AbortSignal.timeout(2000) }));

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as ServiceUnavailableError).cause).toBe('outage');
    expect((error as ServiceUnavailableError).service).toBe('disbursement');
    expect(elapsedMs).toBeLessThan(1000);
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await disbursementKeys()).toBe(0);
  });

  it('Timeout', async () => {
    const account = await openAccount();
    faults.setMode('disbursement', 'timeout');
    const options = deadline();

    const { elapsedMs, error } = await settleTime(port.disburse(disburseRequest(account), options));

    expect(error).toBe(options.signal.reason);
    expect((error as Error).name).toBe('TimeoutError');
    expect(options.signal.aborted).toBe(true);
    expect(elapsedMs).toBeGreaterThanOrEqual(190);
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await disbursementKeys()).toBe(0);
  });

  it('a timed-out disbursement can be sent again with the same key once the service answers, and pays once', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);
    faults.setMode('disbursement', 'timeout');
    await rejectionOf(port.disburse(given, deadline()));
    faults.setMode('disbursement', 'normal');

    const result = await port.disburse(given);

    expect(result.amount).toBe(AMOUNT_NET);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
  });

  it('a disbursement during an outage can be sent again with the same key afterwards, and pays once', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);
    faults.setMode('disbursement', 'outage');
    await rejectionOf(port.disburse(given));
    faults.setMode('disbursement', 'normal');

    const result = await port.disburse(given);

    expect(result.accountNumber).toBe(account.accountNumber);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
  });

  it('has no timeout_after_commit mode: the fault switch refuses to set it for disbursement', () => {
    expect(() => faults.setMode('disbursement', 'timeout_after_commit')).toThrow();
    expect(faults.getMode('disbursement')).toBe('normal');
  });

  it('a disbursement fault mode does not change the core banking mode', async () => {
    faults.setMode('disbursement', 'outage');

    expect(faults.getMode('core_banking')).toBe('normal');
    expect((await openAccount()).accountNumber).toMatch(/^SIM-LA-\d{6}$/);
  });
});

describe('simulated-disbursement: A disbursement whose deadline has already passed stores nothing', () => {
  useCleanStore();

  it('Deadline already passed', async () => {
    const account = await openAccount();
    const options = passedDeadline();
    const before = await tableCounts(owner);

    const error = await rejectionOf(port.disburse(disburseRequest(account), options));

    expect(options.signal.aborted).toBe(true);
    expect(error).toBe(options.signal.reason);
    expect((error as Error).name).toBe('TimeoutError');
    expect(await countRows(owner, 'disbursements')).toBe(0);
    expect(await disbursementKeys()).toBe(0);
    expect(await tableCounts(owner)).toEqual(before);
  });

  it('fails with the reason of a deadline that fired for real (AbortSignal.timeout awaited until aborted)', async () => {
    const account = await openAccount();
    const options = { signal: AbortSignal.timeout(1) };
    await new Promise<void>((resolve) => options.signal.addEventListener('abort', () => resolve(), { once: true }));
    const before = await tableCounts(owner);

    const error = await rejectionOf(port.disburse(disburseRequest(account), options));

    expect(error).toBe(options.signal.reason);
    expect((error as Error).name).toBe('TimeoutError');
    expect(await tableCounts(owner)).toEqual(before);
  });

  it.each(['normal', 'outage', 'timeout'] as const)('in mode %s, fails with the deadline reason and stores nothing', async (mode) => {
    const account = await openAccount();
    faults.setMode('disbursement', mode);
    const options = passedDeadline();
    const before = await tableCounts(owner);

    const error = await rejectionOf(port.disburse(disburseRequest(account), options));

    expect(error).toBe(options.signal.reason);
    expect(error).not.toBeInstanceOf(ServiceUnavailableError);
    expect(await tableCounts(owner)).toEqual(before);
    expect(await countRows(owner, 'disbursements')).toBe(0);
  });

  it('fails at once rather than waiting out a timeout mode', async () => {
    const account = await openAccount();
    faults.setMode('disbursement', 'timeout');
    const options = passedDeadline();

    const { elapsedMs, error } = await settleTime(port.disburse(disburseRequest(account), options));

    expect(error).toBe(options.signal.reason);
    expect(elapsedMs).toBeLessThan(1000);
  });

  it('fails with the exact reason the signal was aborted with, whatever it is', async () => {
    const account = await openAccount();
    const controller = new AbortController();
    const reason = new Error('caller gave up');
    controller.abort(reason);

    const error = await rejectionOf(port.disburse(disburseRequest(account), { signal: controller.signal }));

    expect(error).toBe(reason);
    expect(await countRows(owner, 'disbursements')).toBe(0);
  });

  it('fails with the signal default AbortError reason when it was aborted without one', async () => {
    const account = await openAccount();
    const controller = new AbortController();
    controller.abort();

    const error = await rejectionOf(port.disburse(disburseRequest(account), { signal: controller.signal }));

    expect(error).toBe(controller.signal.reason);
    expect((error as Error).name).toBe('AbortError');
    expect(await countRows(owner, 'disbursements')).toBe(0);
  });

  it('does not fail with a raw database error', async () => {
    const account = await openAccount();

    const error = await rejectionOf(port.disburse(disburseRequest(account), passedDeadline()));

    expect(error).not.toBeInstanceOf(ServiceRejectedError);
    expect(String((error as Error).message)).not.toMatch(PERMISSION);
    expect(String((error as Error).message)).not.toMatch(/relation|column|violates|syntax error/i);
  });

  it('stores no idempotency record, so the same request can be sent again and pays once', async () => {
    const account = await openAccount();
    const given = disburseRequest(account);
    await rejectionOf(port.disburse(given, passedDeadline()));
    expect(await disbursementKeys()).toBe(0);

    const result = await port.disburse(given);

    expect(result.amount).toBe(AMOUNT_NET);
    expect(await disbursementsFor(account.accountNumber)).toBe(1);
    expect(await disbursementKeys()).toBe(1);
  });
});

describe('simulated-disbursement: The disbursement fault mode is configured when the API starts', () => {
  function baseEnv(): Record<string, string | undefined> {
    loadExampleEnv();
    return { ...process.env, NODE_ENV: 'test', DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test' };
  }

  it('Unset means normal', () => {
    const env = baseEnv();
    delete env.SIM_DISBURSEMENT_MODE;

    expect(loadAppConfig(env).simulatedCore.disbursementMode).toBe('normal');
  });

  it('Unset means normal: the started API holds the simulated disbursement service in normal mode', async () => {
    const started = await createTestApp({ env: { SIM_DISBURSEMENT_MODE: '' } });
    try {
      expect(started.app.get(SimulatedServiceFaults).getMode('disbursement')).toBe('normal');
    } finally {
      await started.app.close();
    }
  });

  it.each(['normal', 'outage', 'timeout'])('starts with SIM_DISBURSEMENT_MODE=%s and holds that mode', async (mode) => {
    const started = await createTestApp({ env: { SIM_DISBURSEMENT_MODE: mode } });
    try {
      expect(started.app.get(SimulatedServiceFaults).getMode('disbursement')).toBe(mode);
    } finally {
      await started.app.close();
    }
  });

  it('Mode only core banking has', async () => {
    const error = await rejectionOf(createTestApp({ env: { SIM_DISBURSEMENT_MODE: 'timeout_after_commit' } }));

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).message).toContain('SIM_DISBURSEMENT_MODE');
  });

  it('refuses an unknown value, names the variable and does not print the value', async () => {
    const error = await rejectionOf(createTestApp({ env: { SIM_DISBURSEMENT_MODE: 'broken' } }));

    expect((error as Error).message).toContain('SIM_DISBURSEMENT_MODE');
    expect((error as Error).message).not.toContain('broken');
  });

  it('refuses timeout_after_commit through loadAppConfig, naming the variable', () => {
    expect(() => loadAppConfig({ ...baseEnv(), SIM_DISBURSEMENT_MODE: 'timeout_after_commit' })).toThrow(/SIM_DISBURSEMENT_MODE/);
  });
});
