import { buildDataSourceOptions, SEED_IDS } from '@whitebank-lending-mvp/base';
import { connectTestDatabase, testAppDatabaseConfig, testAppRoleCredentials } from '@whitebank-lending-mvp/base/testing';
import { DataSource } from 'typeorm';
import { v1 } from './support/api-paths';
import { bearer } from './support/tokens';
import { createTestApp, DEMO_PASSWORD, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

const PERMISSION = /permission denied|must be owner of|must be superuser|insufficient privilege/i;

let owner: DataSource;
let appLogin: DataSource;

beforeAll(async () => {
  owner = await connectTestDatabase();
  appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
});

afterAll(async () => {
  await appLogin.destroy();
  await owner.destroy();
});

async function expectRefused(sql: string): Promise<void> {
  await expect(appLogin.query(sql)).rejects.toThrow(PERMISSION);
}

async function triggerNames(table: string): Promise<string[]> {
  const rows: { tgname: string }[] = await owner.query(
    `SELECT tgname FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal ORDER BY tgname`,
    [table],
  );
  return rows.map((row) => row.tgname);
}

async function schemaFingerprint(): Promise<unknown> {
  return {
    columns: await owner.query(
      `SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`,
    ),
    tables: await owner.query(`SELECT tablename, tableowner FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`),
    triggers: await owner.query(
      `SELECT tgrelid::regclass::text AS tbl, tgname, tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`,
    ),
  };
}

/** Insert-only booking tables (AIM-7, AIM-8): the API login may only read and insert. */
const BOOKING_TABLES = ['bookings', 'booking_checks', 'booking_request_outcomes', 'booking_attempts'] as const;
const PUBLISHED_VERSION_TABLES = ['loan_products', 'loan_product_grade_rates', 'rule_sets'] as const;

describe('local-stack: API login cannot change the schema', () => {
  it('the API login is the configured limited login, not the owner', async () => {
    const rows: { current_user: string }[] = await appLogin.query('SELECT current_user');

    expect(rows[0]?.current_user).toBe(testAppRoleCredentials().username);
    expect(rows[0]?.current_user).not.toBe(process.env.DB_USER);
  });

  it('the API login is not a superuser and cannot create databases or roles', async () => {
    const rows: { rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean; rolreplication: boolean; rolbypassrls: boolean }[] =
      await owner.query(
        'SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = $1',
        [testAppRoleCredentials().username],
      );

    expect(rows[0]).toEqual({ rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false });
  });

  it('the API login owns no table, schema or database object', async () => {
    const name = testAppRoleCredentials().username;
    const tables: unknown[] = await owner.query('SELECT 1 FROM pg_tables WHERE tableowner = $1', [name]);
    const classes: unknown[] = await owner.query(
      `SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = $1`,
      [name],
    );
    const schemas: unknown[] = await owner.query(
      `SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner WHERE r.rolname = $1`,
      [name],
    );

    expect([tables.length, classes.length, schemas.length]).toEqual([0, 0, 0]);
  });

  it('API login cannot create a table', async () => {
    await expectRefused('CREATE TABLE qa_schema_probe (id int)');
    expect(await owner.query(`SELECT 1 FROM pg_tables WHERE tablename = 'qa_schema_probe'`)).toEqual([]);
  });

  it('API login cannot create a table in a new schema or create a schema', async () => {
    await expectRefused('CREATE SCHEMA qa_schema_probe');
  });

  it.each([
    'staff_users',
    'loan_products',
    'loan_product_grade_rates',
    'rule_sets',
    'tenants',
    'applicants',
    'approval_authorities',
    ...BOOKING_TABLES,
  ])(
    'API login cannot alter table %s',
    async (table) => {
      await expectRefused(`ALTER TABLE ${table} ADD COLUMN qa_probe int`);
      await expectRefused(`ALTER TABLE ${table} RENAME TO ${table}_qa`);
    },
  );

  it('API login cannot drop a table', async () => {
    await expectRefused('DROP TABLE staff_users');
    await expectRefused('DROP TABLE loan_products CASCADE');
  });

  it('API login cannot disable the triggers that protect published versions', async () => {
    for (const table of [...PUBLISHED_VERSION_TABLES, ...BOOKING_TABLES]) {
      const triggers = await triggerNames(table);
      expect(triggers.length).toBeGreaterThan(0);
      await expectRefused(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await expectRefused(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
      for (const trigger of triggers) {
        await expectRefused(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
      }
    }
  });

  it('API login cannot drop a trigger', async () => {
    for (const table of [...PUBLISHED_VERSION_TABLES, ...BOOKING_TABLES]) {
      for (const trigger of await triggerNames(table)) {
        await expectRefused(`DROP TRIGGER ${trigger} ON ${table}`);
      }
    }
  });

  it('API login cannot use the session-replication trick to skip triggers', async () => {
    await expectRefused(`SET session_replication_role = replica`);
  });

  it('API login cannot widen its own privileges', async () => {
    const name = testAppRoleCredentials().username;
    await expectRefused(`ALTER ROLE ${name} SUPERUSER`);
    // Postgres answers a GRANT from a login without grant option with a warning, not an error: check the outcome instead.
    await appLogin.query(`GRANT ALL ON staff_users TO ${name}`);
    const privileges: { can_update: boolean; can_insert: boolean; can_delete: boolean; can_truncate: boolean }[] = await owner.query(
      `SELECT has_table_privilege($1, 'staff_users', 'UPDATE') AS can_update, has_table_privilege($1, 'staff_users', 'INSERT') AS can_insert,
              has_table_privilege($1, 'staff_users', 'DELETE') AS can_delete, has_table_privilege($1, 'staff_users', 'TRUNCATE') AS can_truncate`,
      [name],
    );
    expect(privileges[0]).toEqual({ can_update: false, can_insert: false, can_delete: false, can_truncate: false });
    await expectRefused('CREATE ROLE qa_probe_role');
  });

  it('after every refused attempt the schema is exactly as it was', async () => {
    const before = await schemaFingerprint();
    await expectRefused('CREATE TABLE qa_schema_probe (id int)');
    await expectRefused('ALTER TABLE loan_products DISABLE TRIGGER ALL');
    await expectRefused('ALTER TABLE staff_users ADD COLUMN qa_probe int');

    expect(await schemaFingerprint()).toEqual(before);
    const enabled: { tgenabled: string }[] = await owner.query(
      `SELECT tgenabled FROM pg_trigger WHERE tgrelid IN ('loan_products'::regclass, 'rule_sets'::regclass, 'loan_product_grade_rates'::regclass) AND NOT tgisinternal`,
    );
    expect(enabled.every((row) => row.tgenabled === 'O')).toBe(true);
  });
});

describe('local-stack: API login reads what it needs', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
    await resetAndSeed(testApp.app);
  });

  beforeEach(() => {
    testApp.clock.advanceSeconds(61);
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it('the running API is connected as the limited login', async () => {
    const rows: { current_user: string }[] = await testApp.app.get(DataSource).query('SELECT current_user');

    expect(rows[0]?.current_user).toBe(testAppRoleCredentials().username);
    expect(testApp.config.database.username).toBe(testAppRoleCredentials().username);
  });

  it('the API signs in a seeded user and serves their console landing data', async () => {
    const session = await signIn(testApp, STAFF.paolo.email, 'backoffice');
    const home = await testApp.http().get(v1('/backoffice/home')).set(bearer(session.accessToken));

    expect(session.user.id).toBe(SEED_IDS.staff.paoloTan);
    expect(home.status).toBe(200);
    expect(home.body.user.displayName).toBe('Paolo Tan');
  });

  it('the admin console works for the tenant administrator with the same login', async () => {
    const session = await signIn(testApp, STAFF.leo.email, 'admin');
    const home = await testApp.http().get(v1('/admin/home')).set(bearer(session.accessToken));

    expect(home.status).toBe(200);
    expect(home.body.user.displayName).toBe('Leo Santiago');
  });

  it('the health check works through the limited login', async () => {
    expect((await testApp.http().get('/api/health')).status).toBe(200);
  });

  it.each(['tenants', 'staff_users', 'approval_authorities', 'applicants', 'loan_products', 'loan_product_grade_rates', 'rule_sets'])(
    'the API login can read %s',
    async (table) => {
      const rows: unknown[] = await testApp.app.get(DataSource).query(`SELECT * FROM ${table} LIMIT 1`);

      expect(rows.length).toBeGreaterThanOrEqual(1);
    },
  );

  it('the API login has no write privilege it does not need: an update of a user through the API connection is refused', async () => {
    await expect(
      testApp.app.get(DataSource).query(`UPDATE staff_users SET is_active = false WHERE id = $1`, [SEED_IDS.staff.paoloTan]),
    ).rejects.toThrow(PERMISSION);
    const session = await signIn(testApp, STAFF.paolo.email, 'backoffice');
    expect(session.user.id).toBe(SEED_IDS.staff.paoloTan);
  });

  it('the demo password hash column is readable only as stored: sign-in still verifies the seeded password', async () => {
    const response = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .send({ email: STAFF.rina.email, password: DEMO_PASSWORD(), console: 'backoffice' });

    expect(response.status).toBe(200);
  });
});

describe("seed-data: The API's database login cannot change published versions", () => {
  const TABLES = ['loan_products', 'loan_product_grade_rates', 'rule_sets'] as const;

  beforeAll(async () => {
    const seeding = await createTestApp();
    try {
      await resetAndSeed(seeding.app);
    } finally {
      await seeding.app.close();
    }
  });

  async function snapshot(): Promise<Record<string, unknown[]>> {
    const result: Record<string, unknown[]> = {};
    for (const table of TABLES) {
      result[table] = await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`);
    }
    return result;
  }

  it.each(TABLES)('update of %s is refused with a permission error and rows are unchanged', async (table) => {
    const before = await snapshot();
    expect(before[table]?.length).toBeGreaterThan(0);
    const column: Record<(typeof TABLES)[number], string> = {
      loan_products: 'name',
      loan_product_grade_rates: 'monthly_add_on_rate',
      rule_sets: 'version',
    };

    await expect(appLogin.query(`UPDATE ${table} SET ${column[table]} = ${column[table]}`)).rejects.toThrow(PERMISSION);

    expect(await snapshot()).toEqual(before);
  });

  it.each(TABLES)('delete from %s is refused with a permission error and rows are unchanged', async (table) => {
    const before = await snapshot();

    await expect(appLogin.query(`DELETE FROM ${table}`)).rejects.toThrow(PERMISSION);

    expect(await snapshot()).toEqual(before);
  });

  it.each(TABLES)('truncate of %s is refused with a permission error and rows are unchanged', async (table) => {
    const before = await snapshot();

    await expect(appLogin.query(`TRUNCATE ${table} CASCADE`)).rejects.toThrow(PERMISSION);

    expect(await snapshot()).toEqual(before);
  });

  it('truncating the tenant (which cascades to every version) is refused', async () => {
    const before = await snapshot();

    await expect(appLogin.query('TRUNCATE tenants CASCADE')).rejects.toThrow(PERMISSION);

    expect(await snapshot()).toEqual(before);
  });

  it('a targeted update of rule set v1 by id is refused', async () => {
    const before = await snapshot();

    await expect(appLogin.query(`UPDATE rule_sets SET definition = '{}'::jsonb WHERE id = $1`, [SEED_IDS.ruleSetV1])).rejects.toThrow(PERMISSION);
    await expect(appLogin.query(`DELETE FROM loan_products WHERE id = $1`, [SEED_IDS.personalLoanV1])).rejects.toThrow(PERMISSION);

    expect(await snapshot()).toEqual(before);
  });

  it('the versions are still readable by the API login', async () => {
    for (const table of TABLES) {
      const rows: unknown[] = await appLogin.query(`SELECT * FROM ${table}`);
      expect(rows.length).toBeGreaterThan(0);
    }
  });
});
