import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';
import { AddSimulatedServiceModeChanges1796515200000 } from './1796515200000-AddSimulatedServiceModeChanges';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const PERMISSION = /permission denied|must be owner|insufficient privilege/i;
const IMMUTABLE = /rows are immutable/i;
const CHECK_VIOLATION = /violates check constraint/i;
const NOT_NULL_VIOLATION = /violates not-null constraint/i;
const TABLE = 'simulated_service_mode_changes';

type Row = Record<string, unknown>;

/** The first row of a query result; fails the test if the query returned none. */
function firstRow<T>(rows: readonly T[]): T {
  const [first] = rows;
  if (first === undefined) {
    throw new Error('Expected the query to return a row');
  }
  return first;
}

describe('simulated service mode changes (simulated-service-modes spec)', () => {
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
    // TRUNCATE bypasses the immutability trigger.
    await owner.query(`TRUNCATE ${TABLE}`);
  });

  /** A valid administrator's change of the credit bureau, with any column overridden. */
  const adminChange = (overrides: Row = {}): Row => ({
    service: 'credit_bureau',
    from_mode: 'normal',
    to_mode: 'outage',
    source: 'tenant_admin',
    changed_by_user_id: SEED_IDS.staff.leoSantiago,
    changed_by_role: 'tenant_admin',
    tenant_id: SEED_IDS.tenant,
    ...overrides,
  });

  /** A valid start-up reset of the credit bureau, with any column overridden. */
  const startUpChange = (overrides: Row = {}): Row => ({
    service: 'credit_bureau',
    from_mode: 'outage',
    to_mode: 'normal',
    source: 'start_up',
    changed_by_user_id: null,
    changed_by_role: null,
    tenant_id: SEED_IDS.tenant,
    ...overrides,
  });

  async function insertRow(db: Pick<DataSource, 'query'>, values: Row): Promise<Row & { id: string }> {
    const columns = Object.keys(values);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    const rows: (Row & { id: string })[] = await db.query(
      `INSERT INTO ${TABLE} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
      columns.map((column) => values[column]),
    );
    return firstRow(rows);
  }

  async function count(): Promise<number> {
    const rows: { count: string }[] = await owner.query(`SELECT count(*) FROM ${TABLE}`);
    return Number(firstRow(rows).count);
  }

  describe('a valid entry', () => {
    it('stores an administrator change with the user, the role, the tenant and a time, through the API login', async () => {
      const row = await insertRow(appLogin, adminChange());

      expect(row).toMatchObject({
        service: 'credit_bureau',
        from_mode: 'normal',
        to_mode: 'outage',
        source: 'tenant_admin',
        changed_by_user_id: SEED_IDS.staff.leoSantiago,
        changed_by_role: 'tenant_admin',
        tenant_id: SEED_IDS.tenant,
      });
      expect(row.changed_at).toBeInstanceOf(Date);
    });

    it('stores a start-up reset with no user and no role', async () => {
      const row = await insertRow(appLogin, startUpChange());

      expect(row).toMatchObject({ source: 'start_up', changed_by_user_id: null, changed_by_role: null, tenant_id: SEED_IDS.tenant });
    });

    it('stores a timeout after commit on core banking, in either direction', async () => {
      await insertRow(owner, adminChange({ service: 'core_banking', from_mode: 'normal', to_mode: 'timeout_after_commit' }));
      await insertRow(owner, adminChange({ service: 'core_banking', from_mode: 'timeout_after_commit', to_mode: 'normal' }));

      expect(await count()).toBe(2);
    });
  });

  describe('the checks refuse a bad entry', () => {
    it.each([
      ['a service that does not exist', adminChange({ service: 'payroll' })],
      ['an unknown from mode', adminChange({ from_mode: 'broken' })],
      ['an unknown to mode', adminChange({ to_mode: 'broken' })],
      ['a from mode equal to the to mode', adminChange({ from_mode: 'outage', to_mode: 'outage' })],
      ['an unknown source', adminChange({ source: 'api' })],
      ['a timeout after commit to a service other than core banking', adminChange({ service: 'credit_bureau', to_mode: 'timeout_after_commit' })],
      ['a timeout after commit from a service other than core banking', adminChange({ service: 'e_signature', from_mode: 'timeout_after_commit', to_mode: 'normal' })],
      ['an administrator change with no user', adminChange({ changed_by_user_id: null })],
      ['an administrator change with no role', adminChange({ changed_by_role: null })],
      ['a start-up reset with a user', startUpChange({ changed_by_user_id: SEED_IDS.staff.leoSantiago })],
      ['a start-up reset with a role', startUpChange({ changed_by_role: 'tenant_admin' })],
    ])('refuses %s, through the API login', async (_name, values) => {
      await expect(insertRow(appLogin, values)).rejects.toThrow(CHECK_VIOLATION);

      expect(await count()).toBe(0);
    });

    it.each([
      ['an administrator change', adminChange({ tenant_id: null })],
      ['a start-up reset', startUpChange({ tenant_id: null })],
    ])('refuses %s with no tenant', async (_name, values) => {
      await expect(insertRow(appLogin, values)).rejects.toThrow(NOT_NULL_VIOLATION);

      expect(await count()).toBe(0);
    });

    it('refuses a tenant that does not exist', async () => {
      await expect(insertRow(appLogin, adminChange({ tenant_id: crypto.randomUUID() }))).rejects.toThrow(/foreign key/i);
    });

    it('refuses a user that does not exist', async () => {
      await expect(insertRow(appLogin, adminChange({ changed_by_user_id: crypto.randomUUID() }))).rejects.toThrow(/foreign key/i);
    });
  });

  describe('the record cannot be altered (simulated-service-modes › The record cannot be altered)', () => {
    it('refuses an update from the API login with a permission error and leaves the entry unchanged', async () => {
      const stored = await insertRow(owner, adminChange());

      await expect(appLogin.query(`UPDATE ${TABLE} SET to_mode = 'timeout' WHERE id = $1`, [stored.id])).rejects.toThrow(PERMISSION);

      expect(firstRow(await owner.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [stored.id]))).toEqual(stored);
    });

    it('refuses a delete from the API login with a permission error and keeps the entry', async () => {
      const stored = await insertRow(owner, adminChange());

      await expect(appLogin.query(`DELETE FROM ${TABLE} WHERE id = $1`, [stored.id])).rejects.toThrow(PERMISSION);

      expect(await count()).toBe(1);
    });

    it('refuses a truncate from the API login and keeps the entry', async () => {
      await insertRow(owner, adminChange());

      await expect(appLogin.query(`TRUNCATE ${TABLE}`)).rejects.toThrow(PERMISSION);

      expect(await count()).toBe(1);
    });

    it('refuses an update from the owner login: the row trigger binds every login', async () => {
      const stored = await insertRow(owner, adminChange());

      await expect(owner.query(`UPDATE ${TABLE} SET to_mode = 'timeout' WHERE id = $1`, [stored.id])).rejects.toThrow(IMMUTABLE);

      expect(firstRow(await owner.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [stored.id]))).toEqual(stored);
    });

    it('refuses a delete from the owner login: the row trigger binds every login', async () => {
      const stored = await insertRow(owner, adminChange());

      await expect(owner.query(`DELETE FROM ${TABLE} WHERE id = $1`, [stored.id])).rejects.toThrow(IMMUTABLE);

      expect(await count()).toBe(1);
    });

    it('lets the API login read the entries', async () => {
      await insertRow(owner, adminChange());

      const rows: unknown[] = await appLogin.query(`SELECT * FROM ${TABLE}`);

      expect(rows).toHaveLength(1);
    });
  });

  describe('the migration', () => {
    it('goes down to no table and up again, inside one rolled-back transaction', async () => {
      const migration = new AddSimulatedServiceModeChanges1796515200000();
      const runner = owner.createQueryRunner();
      await runner.connect();
      try {
        await runner.startTransaction();
        await migration.down(runner);
        const afterDown: { name: string | null }[] = await runner.query(`SELECT to_regclass('${TABLE}')::text AS name`);
        expect(firstRow(afterDown).name).toBeNull();

        await migration.up(runner);
        const afterUp: { name: string | null }[] = await runner.query(`SELECT to_regclass('${TABLE}')::text AS name`);
        expect(firstRow(afterUp).name).toBe(TABLE);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
      expect(await count()).toBe(0);
    });

    it('indexes the record by tenant and by service, newest first', async () => {
      const indexes: { indexdef: string }[] = await owner.query(`SELECT indexdef FROM pg_indexes WHERE tablename = '${TABLE}'`);
      const definitions = indexes.map((index) => index.indexdef);

      expect(definitions).toEqual(expect.arrayContaining([expect.stringContaining('(tenant_id, changed_at DESC)'), expect.stringContaining('(service, changed_at DESC)')]));
    });
  });
});
