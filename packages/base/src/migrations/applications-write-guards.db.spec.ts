import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';

/** Task 10.4: the API login can insert an application only as DRAFT v1 and update it only with version + 1. */
describe('ApplicationsWriteGuards (design D3)', () => {
  let owner: DataSource;
  let appLogin: DataSource;

  beforeAll(async () => {
    owner = await connectTestDatabase();
    appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
    await truncateAll(owner);
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });
  });

  afterAll(async () => {
    await appLogin.destroy();
    await owner.destroy();
  });

  beforeEach(async () => {
    await owner.query('TRUNCATE applications CASCADE');
  });

  /** Inserts through the given connection; version is left to the column default unless given. */
  async function insertAs(connection: DataSource, status: string, version?: number): Promise<string> {
    const rows: { id: string }[] = await connection.query(
      `INSERT INTO applications (tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id,
                                 amount, tenor_months, declared_monthly_income, verified_monthly_income, status,
                                 version, submission_key, submission_fingerprint, created_by)
       VALUES ($1, $2, $3, 'PL', $4, $5, 150000.00, 24, 85000.00, 85000.00, $6,
               COALESCE($7::int, 1), gen_random_uuid(), 'synthetic-fingerprint', $8)
       RETURNING id`,
      [
        SEED_IDS.tenant,
        SEED_IDS.applicants.mariaSantos,
        SEED_IDS.personalLoanV1,
        SEED_IDS.ruleSetV1,
        SEED_IDS.scorecardV1,
        status,
        version ?? null,
        SEED_IDS.staff.paoloTan,
      ],
    );
    const [first] = rows;
    if (!first) {
      throw new Error('Expected the insert to return a row');
    }
    return first.id;
  }

  async function versionOf(id: string): Promise<number> {
    const rows: { version: number }[] = await owner.query('SELECT version FROM applications WHERE id = $1', [id]);
    return rows[0]?.version ?? -1;
  }

  describe('insert as the API login', () => {
    it('allows a new application at DRAFT version 1', async () => {
      const id = await insertAs(appLogin, 'DRAFT', 1);

      expect(await versionOf(id)).toBe(1);
    });

    it.each(['SUBMITTED', 'AUTO_APPROVED', 'APPROVED', 'BOOKED', 'DISBURSED'])('refuses a new application at %s', async (status) => {
      await expect(insertAs(appLogin, status, 1)).rejects.toThrow(/inserted as DRAFT at version 1/);

      expect(await owner.query('SELECT 1 FROM applications')).toEqual([]);
    });

    it.each([0, 2, 7])('refuses a new DRAFT application at version %d', async (version) => {
      await expect(insertAs(appLogin, 'DRAFT', version)).rejects.toThrow(/inserted as DRAFT at version 1/);

      expect(await owner.query('SELECT 1 FROM applications')).toEqual([]);
    });
  });

  describe('update as the API login', () => {
    it('allows an update that raises the version by one', async () => {
      const id = await insertAs(appLogin, 'DRAFT', 1);

      await appLogin.query(`UPDATE applications SET status = 'SUBMITTED', version = version + 1 WHERE id = $1`, [id]);

      expect(await versionOf(id)).toBe(2);
    });

    it.each([
      ['lowers the version by one', 'version - 1'],
      ['raises the version by two', 'version + 2'],
      ['leaves the version unchanged', 'version'],
    ])('refuses an update that %s', async (_label, expression) => {
      const id = await insertAs(appLogin, 'DRAFT', 1);
      await owner.query('UPDATE applications SET version = 5 WHERE id = $1', [id]);

      await expect(
        appLogin.query(`UPDATE applications SET status = 'SUBMITTED', version = ${expression} WHERE id = $1`, [id]),
      ).rejects.toThrow(/raise the version by exactly one/);

      expect(await versionOf(id)).toBe(5);
      const rows: { status: string }[] = await owner.query('SELECT status FROM applications WHERE id = $1', [id]);
      expect(rows).toEqual([{ status: 'DRAFT' }]);
    });
  });

  describe('the owner is not bound', () => {
    it('inserts at any status (seed and test set-up) and updates without the version rule', async () => {
      const id = await insertAs(owner, 'REFERRED', 3);

      await owner.query('UPDATE applications SET version = 1 WHERE id = $1', [id]);

      expect(await versionOf(id)).toBe(1);
    });
  });
});
