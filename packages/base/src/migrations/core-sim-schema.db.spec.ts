import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { connectTestDatabase, testAppDatabaseConfig } from '../testing/test-database';

const TENANT = '00000000-0000-4000-8000-0000000000c1';
const FINGERPRINT = 'a'.repeat(64);
const DESTINATION = '100200300401';

interface AccountOverrides {
  tenantId?: string;
  idempotencyKey?: string;
  externalReference?: string;
  principal?: string;
  interest?: string;
  totalOfPayments?: string;
}

describe('core_sim schema (simulated-core-banking and simulated-disbursement specs)', () => {
  let owner: DataSource;
  let app: DataSource;

  /** Inserts a valid account through raw parameterised SQL and returns its id. */
  const insertAccount = async (db: DataSource, overrides: AccountOverrides = {}): Promise<string> => {
    const rows: { id: string }[] = await db.query(
      `INSERT INTO core_sim.loan_accounts
         (tenant_id, idempotency_key, external_reference, borrower_reference, principal, tenor_months,
          monthly_add_on_rate, processing_fee_rate, interest, total_of_payments, processing_fee,
          value_date, maturity_date)
       VALUES ($1, $2, $3, 'SYN-0001', $4, 12, 1.5000, 2.0000, $5, $6, 400.00, '2026-01-15', '2027-01-15')
       RETURNING id`,
      [
        overrides.tenantId ?? TENANT,
        overrides.idempotencyKey ?? randomUUID(),
        overrides.externalReference ?? `CASE-${randomUUID()}`,
        overrides.principal ?? '20000.00',
        overrides.interest ?? '3600.00',
        overrides.totalOfPayments ?? '23600.00',
      ],
    );
    const [row] = rows;
    if (row === undefined) throw new Error('The account was not returned');
    return row.id;
  };

  /** Amounts are decimal strings, never computed in JS (ADR-001): the caller names each part. */
  const insertLine = (
    db: DataSource,
    accountId: string,
    parts: { instalment: string; principalPart: string; interestPart: string } = {
      instalment: '1966.67',
      principalPart: '1666.67',
      interestPart: '300.00',
    },
  ): Promise<unknown> =>
    db.query(
      `INSERT INTO core_sim.schedule_lines
         (loan_account_id, instalment_number, due_date, instalment, principal_part, interest_part)
       VALUES ($1, 1, '2026-02-15', $2, $3, $4)`,
      [accountId, parts.instalment, parts.principalPart, parts.interestPart],
    );

  const insertDisbursement = (
    db: DataSource,
    accountId: string,
    options: { idempotencyKey?: string; tenantId?: string; amount?: string; destination?: string | null } = {},
  ): Promise<unknown> =>
    db.query(
      `INSERT INTO core_sim.disbursements (tenant_id, idempotency_key, loan_account_id, amount, destination_account)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        options.tenantId ?? TENANT,
        options.idempotencyKey ?? randomUUID(),
        accountId,
        options.amount ?? '20000.00',
        options.destination === undefined ? DESTINATION : options.destination,
      ],
    );

  const insertKey = (db: DataSource, service = 'core_banking', idempotencyKey = randomUUID(), fingerprint = FINGERPRINT): Promise<unknown> =>
    db.query(
      `INSERT INTO core_sim.processed_keys (service, tenant_id, idempotency_key, request_fingerprint, resource_reference)
       VALUES ($1, $2, $3, $4, 'SIM-LA-000001')`,
      [service, TENANT, idempotencyKey, fingerprint],
    );

  const clean = (): Promise<unknown> =>
    owner.query('TRUNCATE core_sim.processed_keys, core_sim.disbursements, core_sim.schedule_lines, core_sim.loan_accounts');

  beforeAll(async () => {
    owner = await connectTestDatabase();
    app = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
    await clean();
  });

  afterAll(async () => {
    await clean();
    await app.destroy();
    await owner.destroy();
  });

  beforeEach(clean);

  describe('unique keys', () => {
    it('refuses a second account for the same tenant and idempotency key', async () => {
      const key = randomUUID();
      await insertAccount(owner, { idempotencyKey: key });

      await expect(insertAccount(owner, { idempotencyKey: key })).rejects.toThrow(/loan_accounts_tenant_idempotency_key/);
    });

    it('refuses a second account for the same tenant and external reference', async () => {
      await insertAccount(owner, { externalReference: 'CASE-1' });

      await expect(insertAccount(owner, { externalReference: 'CASE-1' })).rejects.toThrow(
        /loan_accounts_tenant_external_reference_key/,
      );
    });

    it('allows the same key and external reference for another tenant', async () => {
      const key = randomUUID();
      await insertAccount(owner, { idempotencyKey: key, externalReference: 'CASE-1' });

      await expect(
        insertAccount(owner, { tenantId: randomUUID(), idempotencyKey: key, externalReference: 'CASE-1' }),
      ).resolves.toEqual(expect.any(String));
    });

    it('refuses a second disbursement for the same account', async () => {
      const accountId = await insertAccount(owner);
      await insertDisbursement(owner, accountId);

      await expect(insertDisbursement(owner, accountId)).rejects.toThrow(/disbursements_loan_account_id_key/);
    });

    it('refuses a second disbursement with the same tenant and idempotency key', async () => {
      const key = randomUUID();
      await insertDisbursement(owner, await insertAccount(owner), { idempotencyKey: key });

      await expect(insertDisbursement(owner, await insertAccount(owner), { idempotencyKey: key })).rejects.toThrow(
        /disbursements_tenant_idempotency_key/,
      );
    });

    it('refuses a second ledger row for the same service, tenant and key, but allows the other service', async () => {
      const key = randomUUID();
      await insertKey(owner, 'core_banking', key);

      await expect(insertKey(owner, 'core_banking', key)).rejects.toThrow(/processed_keys_pkey/);
      await expect(insertKey(owner, 'disbursement', key)).resolves.toBeDefined();
    });

    it('refuses two schedule lines with the same number on one account', async () => {
      const accountId = await insertAccount(owner);
      await insertLine(owner, accountId);

      await expect(insertLine(owner, accountId)).rejects.toThrow(/schedule_lines_pkey/);
    });
  });

  describe('checks', () => {
    it('refuses total_of_payments that is not principal plus interest', async () => {
      await expect(insertAccount(owner, { totalOfPayments: '23600.01' })).rejects.toThrow(
        /loan_accounts_total_of_payments_sum_check/,
      );
    });

    it('refuses a negative interest part', async () => {
      const accountId = await insertAccount(owner);

      await expect(
        insertLine(owner, accountId, { instalment: '1966.62', principalPart: '1966.67', interestPart: '-0.05' }),
      ).rejects.toThrow(/violates check constraint/);
    });

    it('refuses an instalment that is not principal part plus interest part', async () => {
      const accountId = await insertAccount(owner);

      await expect(
        owner.query(
          `INSERT INTO core_sim.schedule_lines
             (loan_account_id, instalment_number, due_date, instalment, principal_part, interest_part)
           VALUES ($1, 1, '2026-02-15', 1966.67, 1666.67, 300.01)`,
          [accountId],
        ),
      ).rejects.toThrow(/schedule_lines_instalment_sum_check/);
    });

    it.each([
      ['a zero principal', { principal: '0.00', interest: '0.00', totalOfPayments: '0.00' }],
      ['a negative principal', { principal: '-1.00', interest: '0.00', totalOfPayments: '-1.00' }],
      ['an empty external reference', { externalReference: '' }],
      ['an external reference over 64 characters', { externalReference: 'x'.repeat(65) }],
    ])('refuses %s', async (_case, overrides) => {
      await expect(insertAccount(owner, overrides)).rejects.toThrow(/violates check constraint/);
    });

    it('refuses a disbursement of zero', async () => {
      const accountId = await insertAccount(owner);

      await expect(
        owner.query(
          `INSERT INTO core_sim.disbursements (tenant_id, idempotency_key, loan_account_id, amount, destination_account)
           VALUES ($1, $2, $3, 0.00, $4)`,
          [TENANT, randomUUID(), accountId, DESTINATION],
        ),
      ).rejects.toThrow(/violates check constraint "disbursements_amount/);
    });

    it('refuses an unknown service and a fingerprint that is not 64 characters in the ledger', async () => {
      await expect(insertKey(owner, 'credit_bureau')).rejects.toThrow(/violates check constraint/);
      await expect(insertKey(owner, 'core_banking', randomUUID(), 'abc')).rejects.toThrow(/violates check constraint/);
    });

    it('refuses a schedule line for an account that does not exist', async () => {
      await expect(insertLine(owner, randomUUID())).rejects.toThrow(/violates foreign key constraint/);
    });

    it('refuses a disbursement whose tenant differs from the tenant of its account', async () => {
      const accountId = await insertAccount(owner);

      await expect(insertDisbursement(owner, accountId, { tenantId: randomUUID() })).rejects.toMatchObject({
        driverError: { code: '23503' },
      });
    });

    it('refuses a disbursement above the principal of its account, whoever inserts it', async () => {
      const accountId = await insertAccount(owner);

      await expect(insertDisbursement(owner, accountId, { amount: '20000.01' })).rejects.toThrow(
        /cannot exceed the principal/,
      );
    });

    it.each([
      ['a destination of 3 digits', '123'],
      ['a missing destination', null],
    ])('refuses %s, whoever inserts it', async (_case, destination) => {
      const accountId = await insertAccount(owner);

      await expect(insertDisbursement(owner, accountId, { destination })).rejects.toThrow(
        /violates check constraint "disbursements_destination_account_check"/,
      );
    });

    it('refuses a disbursement for an account that does not exist', async () => {
      await expect(insertDisbursement(owner, randomUUID())).rejects.toMatchObject({ driverError: { code: '23503' } });
    });
  });

  describe('append only, even for the owner', () => {
    it.each([
      ['loan_accounts', 'UPDATE core_sim.loan_accounts SET principal = 1.00', 'DELETE FROM core_sim.loan_accounts'],
      ['schedule_lines', 'UPDATE core_sim.schedule_lines SET interest_part = 0.00', 'DELETE FROM core_sim.schedule_lines'],
      ['disbursements', 'UPDATE core_sim.disbursements SET amount = 1.00', 'DELETE FROM core_sim.disbursements'],
      ['processed_keys', `UPDATE core_sim.processed_keys SET resource_reference = 'X'`, 'DELETE FROM core_sim.processed_keys'],
    ])('refuses an update and a delete on %s', async (table, update, remove) => {
      const accountId = await insertAccount(owner);
      await insertLine(owner, accountId);
      await insertDisbursement(owner, accountId);
      await insertKey(owner);

      await expect(owner.query(update)).rejects.toThrow(/immutable/);
      await expect(owner.query(remove)).rejects.toThrow(/immutable/);

      const counted: { n: string }[] = await owner.query(`SELECT count(*) AS n FROM core_sim.${table}`);
      expect(counted[0]?.n).toBe('1');
    });
  });

  describe('the whitebank_app login', () => {
    it('can read and insert in every table', async () => {
      const accountId = await insertAccount(app);
      await insertLine(app, accountId);
      await insertDisbursement(app, accountId);
      await insertKey(app);

      for (const table of ['loan_accounts', 'schedule_lines', 'disbursements', 'processed_keys']) {
        const counted: { n: string }[] = await app.query(`SELECT count(*) AS n FROM core_sim.${table}`);
        expect(counted[0]?.n).toBe('1');
      }
    });

    it('gets an account number and a disbursement reference from the sequences', async () => {
      const accountId = await insertAccount(app);
      await insertDisbursement(app, accountId);

      const [account]: { account_number: string }[] = await app.query(
        'SELECT account_number FROM core_sim.loan_accounts WHERE id = $1',
        [accountId],
      );
      const [disbursement]: { reference: string }[] = await app.query(
        'SELECT reference FROM core_sim.disbursements WHERE loan_account_id = $1',
        [accountId],
      );
      expect(account?.account_number).toMatch(/^SIM-LA-\d{6}$/);
      expect(disbursement?.reference).toMatch(/^SIM-DB-\d{6}$/);

      const [next]: { account: string; disbursement: string }[] = await app.query(
        `SELECT nextval('core_sim.loan_account_number_seq')::text AS account,
                nextval('core_sim.disbursement_reference_seq')::text AS disbursement`,
      );
      expect(Number(next?.account)).toBeGreaterThan(Number(account?.account_number.slice(-6)));
      expect(Number(next?.disbursement)).toBeGreaterThan(Number(disbursement?.reference.slice(-6)));
    });

    it('has a maximum value on both sequences, so a six-digit number can never wrap into a duplicate', async () => {
      const rows: { sequencename: string; max_value: string }[] = await app.query(
        `SELECT sequencename, max_value::text AS max_value FROM pg_sequences
         WHERE schemaname = 'core_sim' ORDER BY sequencename`,
      );

      expect(rows).toEqual([
        { sequencename: 'disbursement_reference_seq', max_value: '999999' },
        { sequencename: 'loan_account_number_seq', max_value: '999999' },
      ]);
    });

    it('is refused a direct INSERT of a disbursement above the principal', async () => {
      const accountId = await insertAccount(app);

      await expect(insertDisbursement(app, accountId, { amount: '20000.01' })).rejects.toThrow(
        /cannot exceed the principal/,
      );
    });

    it('is refused UPDATE, DELETE and TRUNCATE on every table', async () => {
      // schedule_lines has no tenant_id, so each table updates a column it does have.
      const columnOf: Record<string, string> = {
        loan_accounts: 'tenant_id',
        schedule_lines: 'instalment',
        disbursements: 'tenant_id',
        processed_keys: 'tenant_id',
      };
      for (const [table, column] of Object.entries(columnOf)) {
        await expect(app.query(`UPDATE core_sim.${table} SET ${column} = ${column}`)).rejects.toThrow(/permission denied/);
        await expect(app.query(`DELETE FROM core_sim.${table}`)).rejects.toThrow(/permission denied/);
        await expect(app.query(`TRUNCATE core_sim.${table}`)).rejects.toThrow(/permission denied/);
      }
    });
  });
});
