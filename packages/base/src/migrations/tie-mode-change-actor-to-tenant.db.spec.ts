import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';
import { TieModeChangeActorToTenant1796601600000 } from './1796601600000-TieModeChangeActorToTenant';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const FOREIGN_KEY_VIOLATION = /violates foreign key constraint/i;
const TABLE = 'simulated_service_mode_changes';

type Row = Record<string, unknown>;

function firstRow<T>(rows: readonly T[]): T {
  const [first] = rows;
  if (first === undefined) {
    throw new Error('Expected the query to return a row');
  }
  return first;
}

/**
 * AIM-9, design D11: the database ties a mode-change entry's administrator to the entry's tenant.
 * Scenario "An entry's administrator must belong to its tenant" (simulated-service-modes spec).
 */
describe('mode-change actor tied to the tenant (simulated-service-modes spec)', () => {
  let owner: DataSource;
  let appLogin: DataSource;
  let otherTenantId: string;
  let otherTenantUserId: string;
  let otherTenantAdminId: string;

  beforeAll(async () => {
    owner = await connectTestDatabase();
    appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
    await truncateAll(owner);
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });

    otherTenantId = firstRow<{ id: string }>(
      await owner.query(`INSERT INTO tenants (code, name) VALUES ($1, 'Other synthetic tenant') RETURNING id`, [`OTHER-${crypto.randomUUID()}`]),
    ).id;
    otherTenantUserId = await insertStaffUser(otherTenantId, 'loan_officer');
    otherTenantAdminId = await insertStaffUser(otherTenantId, 'tenant_admin');
  });

  afterAll(async () => {
    await owner.query(`TRUNCATE ${TABLE}`);
    await owner.query('DELETE FROM staff_users WHERE tenant_id = $1', [otherTenantId]);
    await owner.query('DELETE FROM tenants WHERE id = $1', [otherTenantId]);
    await appLogin.destroy();
    await owner.destroy();
  });

  beforeEach(async () => {
    // TRUNCATE bypasses the immutability trigger.
    await owner.query(`TRUNCATE ${TABLE}`);
  });

  async function insertStaffUser(tenantId: string, role: string): Promise<string> {
    const email = `synthetic-${crypto.randomUUID()}@whitebank.test`;
    const rows: { id: string }[] = await owner.query(
      `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash)
       VALUES ($1, $2, 'Synthetic Staff', $3, '$2b$04$syntheticsyntheticsyntheticsyntheticsyntheticsyntheticsy') RETURNING id`,
      [tenantId, email, role],
    );
    return firstRow(rows).id;
  }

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

  async function insertRow(db: Pick<DataSource, 'query'>, values: Row): Promise<Row> {
    const columns = Object.keys(values);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    const rows: Row[] = await db.query(
      `INSERT INTO ${TABLE} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
      columns.map((column) => values[column]),
    );
    return firstRow(rows);
  }

  async function count(): Promise<number> {
    const rows: { count: string }[] = await owner.query(`SELECT count(*) FROM ${TABLE}`);
    return Number(firstRow(rows).count);
  }

  describe('an entry naming another tenant’s staff user', () => {
    it('is refused by the database through the API login, and nothing is stored', async () => {
      await expect(
        insertRow(appLogin, adminChange({ changed_by_user_id: otherTenantAdminId, tenant_id: SEED_IDS.tenant })),
      ).rejects.toThrow(FOREIGN_KEY_VIOLATION);

      expect(await count()).toBe(0);
    });

    it('is refused for a non-administrator user of the other tenant too', async () => {
      await expect(insertRow(appLogin, adminChange({ changed_by_user_id: otherTenantUserId }))).rejects.toThrow(FOREIGN_KEY_VIOLATION);

      expect(await count()).toBe(0);
    });

    it('is refused for the owner login as well', async () => {
      await expect(insertRow(owner, adminChange({ changed_by_user_id: otherTenantAdminId }))).rejects.toThrow(FOREIGN_KEY_VIOLATION);

      expect(await count()).toBe(0);
    });

    it('is refused when the entry is for the other tenant but names a WhiteBank administrator', async () => {
      await expect(insertRow(appLogin, adminChange({ tenant_id: otherTenantId }))).rejects.toThrow(FOREIGN_KEY_VIOLATION);

      expect(await count()).toBe(0);
    });
  });

  describe('an entry that matches its tenant', () => {
    it('stores a same-tenant tenant_admin entry', async () => {
      const row = await insertRow(appLogin, adminChange());

      expect(row).toMatchObject({ source: 'tenant_admin', changed_by_user_id: SEED_IDS.staff.leoSantiago, tenant_id: SEED_IDS.tenant });
    });

    it('stores a tenant_admin entry of the other tenant naming that tenant’s own administrator', async () => {
      const row = await insertRow(appLogin, adminChange({ changed_by_user_id: otherTenantAdminId, tenant_id: otherTenantId }));

      expect(row).toMatchObject({ changed_by_user_id: otherTenantAdminId, tenant_id: otherTenantId });
    });

    it('stores a start_up entry, which names no user', async () => {
      const row = await insertRow(appLogin, startUpChange());

      expect(row).toMatchObject({ source: 'start_up', changed_by_user_id: null, changed_by_role: null, tenant_id: SEED_IDS.tenant });
    });
  });

  describe('the migration', () => {
    async function constraintNames(db: Pick<DataSource, 'query'>, table: string): Promise<string[]> {
      const rows: { conname: string }[] = await db.query(`SELECT conname FROM pg_constraint WHERE conrelid = '${table}'::regclass`);
      return rows.map((row) => row.conname);
    }

    /**
     * The foreign keys from the mode-change table to staff_users, read from their definition (column names in key order),
     * never by name: Postgres truncates a generated name to 63 bytes, so the composite key's name is not the one written.
     */
    async function staffUserForeignKeys(db: Pick<DataSource, 'query'>): Promise<{ columns: string[]; referenced: string[] }[]> {
      return db.query(
        `SELECT
           ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k (attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.ord) AS columns,
           ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k (attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum ORDER BY k.ord) AS referenced
         FROM pg_constraint c
         WHERE c.contype = 'f' AND c.conrelid = '${TABLE}'::regclass AND c.confrelid = 'staff_users'::regclass`,
      );
    }

    const sameList = (actual: readonly string[], expected: readonly string[]): boolean =>
      actual.length === expected.length && actual.every((name, index) => name === expected[index]);

    async function compositeKeyCount(db: Pick<DataSource, 'query'>): Promise<number> {
      const keys = await staffUserForeignKeys(db);
      return keys.filter((key) => sameList(key.columns, ['changed_by_user_id', 'tenant_id']) && sameList(key.referenced, ['id', 'tenant_id'])).length;
    }

    async function singleColumnKeyCount(db: Pick<DataSource, 'query'>): Promise<number> {
      const keys = await staffUserForeignKeys(db);
      return keys.filter((key) => key.columns.includes('changed_by_user_id') && key.columns.length === 1).length;
    }

    it('adds the unique key on staff users and the composite foreign key', async () => {
      expect(await constraintNames(owner, 'staff_users')).toContain('staff_users_id_tenant_key');
      expect(await compositeKeyCount(owner)).toBe(1);
      expect(await singleColumnKeyCount(owner)).toBe(0);
    });

    it('goes down to the single-column key and up again, inside one rolled-back transaction', async () => {
      const migration = new TieModeChangeActorToTenant1796601600000();
      const runner = owner.createQueryRunner();
      await runner.connect();
      try {
        await runner.startTransaction();

        await migration.down(runner);
        expect(await constraintNames(runner, 'staff_users')).not.toContain('staff_users_id_tenant_key');
        expect(await singleColumnKeyCount(runner)).toBe(1);
        expect(await compositeKeyCount(runner)).toBe(0);
        // With the single-column key restored, the other tenant's user is accepted again.
        await insertRow(runner, adminChange({ changed_by_user_id: otherTenantAdminId }));

        await runner.query(`TRUNCATE ${TABLE}`);
        await migration.up(runner);
        expect(await constraintNames(runner, 'staff_users')).toContain('staff_users_id_tenant_key');
        expect(await compositeKeyCount(runner)).toBe(1);
        expect(await singleColumnKeyCount(runner)).toBe(0);
        await expect(insertRow(runner, adminChange({ changed_by_user_id: otherTenantAdminId }))).rejects.toThrow(FOREIGN_KEY_VIOLATION);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }

      // The rollback left the migrated schema as it was.
      expect(await compositeKeyCount(owner)).toBe(1);
      expect(await singleColumnKeyCount(owner)).toBe(0);
      expect(await count()).toBe(0);
    });
  });
});
