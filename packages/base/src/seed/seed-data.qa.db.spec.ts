import { compare } from 'bcryptjs';
import type { DataSource } from 'typeorm';
import { connectTestDatabase, loadExampleEnv, truncateAll } from '../testing/test-database';
import { runSeed, SeedRefusedError } from './run-seed';

/**
 * Independent checks of the seed-data capability, written from the spec
 * Scenarios. Everything is read back with plain SQL, so the assertions do not
 * depend on the entity mappings the seed itself uses.
 */

jest.setTimeout(60_000);

const SEEDED_TABLES: readonly { name: string; orderBy: string }[] = [
  { name: 'tenants', orderBy: 'id' },
  { name: 'staff_users', orderBy: 'id' },
  { name: 'approval_authorities', orderBy: 'id' },
  { name: 'applicants', orderBy: 'id' },
  { name: 'loan_products', orderBy: 'id' },
  { name: 'loan_product_grade_rates', orderBy: 'loan_product_id, grade' },
  { name: 'rule_sets', orderBy: 'id' },
];

const TENANT_SCOPED_TABLES = SEEDED_TABLES.map((table) => table.name).filter((name) => name !== 'tenants');

const STAFF_EXPECTED = [
  { name: 'Paolo Tan', email: 'paolo.tan@whitebank.test', role: 'loan_officer' },
  { name: 'Rina Aquino', email: 'rina.aquino@whitebank.test', role: 'approver' },
  { name: 'Ben Castro', email: 'ben.castro@whitebank.test', role: 'approver' },
  { name: 'Marco Bautista', email: 'marco.bautista@whitebank.test', role: 'loan_operations' },
  { name: 'Ella Reyes', email: 'ella.reyes@whitebank.test', role: 'loan_operations_supervisor' },
  { name: 'Leo Santiago', email: 'leo.santiago@whitebank.test', role: 'tenant_admin' },
];

const APPLICANT_NAMES = ['Maria Santos', 'Joel Reyes', 'Ramon Cruz', 'Liza Navarro', 'Nico Villareal', 'Rafael Gomez'];

// A bcrypt-shaped string so inserts reach the constraint under test, not the hash check.
const FIXTURE_HASH = '$2b$12$fixturefixturefixturefixuOfixturefixturefixturefixturefix';

let dataSource: DataSource;
let demoPassword: string;

type Row = Record<string, unknown>;

async function rows<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  const result: T[] = await dataSource.query(sql, params);
  return result;
}

async function count(table: string): Promise<number> {
  const result = await rows<{ n: string }>(`SELECT count(*) AS n FROM ${table}`);
  return Number(result[0]?.n);
}

async function counts(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of SEEDED_TABLES) {
    result[table.name] = await count(table.name);
  }
  return result;
}

/** Every seeded table as JSON rows, including created_at and password hashes. */
async function snapshot(): Promise<Record<string, Row[]>> {
  const result: Record<string, Row[]> = {};
  for (const table of SEEDED_TABLES) {
    const found = await rows<{ row: Row }>(`SELECT to_jsonb(t) AS row FROM ${table.name} t ORDER BY ${table.orderBy}`);
    result[table.name] = found.map((entry) => entry.row);
  }
  return result;
}

interface Refusal {
  readonly code: string | undefined;
  readonly column: string | undefined;
  readonly message: string;
}

/** Runs a statement that must be refused and reports why. Fails if it succeeds. */
async function refusalOf(statement: Promise<unknown>): Promise<Refusal> {
  let caught: unknown;
  try {
    await statement;
  } catch (error) {
    caught = error;
  }
  if (caught === undefined) {
    throw new Error('Expected the database to refuse the statement, but it was accepted');
  }
  const driver = (caught as { driverError?: { code?: string; column?: string } }).driverError;
  return {
    code: driver?.code,
    column: driver?.column,
    message: caught instanceof Error ? caught.message : JSON.stringify(caught),
  };
}

async function tenantId(): Promise<string> {
  const found = await rows<{ id: string }>(`SELECT id FROM tenants`);
  expect(found).toHaveLength(1);
  return (found[0] as { id: string }).id;
}

async function personalLoanV1Id(): Promise<string> {
  const found = await rows<{ id: string }>(`SELECT id FROM loan_products WHERE version = 1`);
  expect(found).toHaveLength(1);
  return (found[0] as { id: string }).id;
}

async function seedFresh(): Promise<void> {
  await truncateAll(dataSource);
  await runSeed(dataSource, { demoPassword, environment: 'test' });
}

beforeAll(async () => {
  loadExampleEnv();
  const configured = process.env.SEED_DEMO_PASSWORD;
  if (!configured) {
    throw new Error('SEED_DEMO_PASSWORD is not set in .env.example');
  }
  demoPassword = configured;
  dataSource = await connectTestDatabase();
});

afterAll(async () => {
  await dataSource.destroy();
});

describe('seed-data: tenant and staff', () => {
  beforeAll(seedFresh);

  it('creates exactly one tenant, WhiteBank', async () => {
    const tenants = await rows<{ name: string }>(`SELECT name FROM tenants`);
    expect(tenants.map((tenant) => tenant.name)).toEqual(['WhiteBank']);
  });

  it('creates exactly the six staff users with their names, emails and roles', async () => {
    const staff = await rows<{ display_name: string; email: string; role: string }>(
      `SELECT display_name, email, role FROM staff_users ORDER BY email`,
    );
    const expected = STAFF_EXPECTED.map((user) => ({ display_name: user.name, email: user.email, role: user.role })).sort(
      (a, b) => a.email.localeCompare(b.email),
    );
    expect(staff).toEqual(expected);
  });

  it('creates every staff user active', async () => {
    const inactive = await rows(`SELECT id FROM staff_users WHERE is_active IS NOT TRUE`);
    expect(inactive).toEqual([]);
  });

  it('puts every staff email on the reserved .test domain, in lower case', async () => {
    const emails = (await rows<{ email: string }>(`SELECT email FROM staff_users`)).map((user) => user.email);
    for (const email of emails) {
      expect(email).toMatch(/^[a-z.]+@whitebank\.test$/);
    }
  });

  it('gives the MVP exactly two approvers and one user for every other role', async () => {
    const byRole = await rows<{ role: string; n: string }>(`SELECT role, count(*) AS n FROM staff_users GROUP BY role ORDER BY role`);
    expect(byRole).toEqual([
      { role: 'approver', n: '2' },
      { role: 'loan_officer', n: '1' },
      { role: 'loan_operations', n: '1' },
      { role: 'loan_operations_supervisor', n: '1' },
      { role: 'tenant_admin', n: '1' },
    ]);
  });
});

describe('seed-data: passwords are stored only as hashes', () => {
  beforeAll(seedFresh);

  it('does not hold the demo password as plain text in any column of any staff record', async () => {
    const staff = await rows(`SELECT * FROM staff_users`);
    expect(staff).toHaveLength(6);
    for (const record of staff) {
      for (const [column, value] of Object.entries(record)) {
        expect({ column, leaksPassword: String(value).includes(demoPassword) }).toEqual({ column, leaksPassword: false });
      }
    }
  });

  it('does not hold the demo password as plain text anywhere in the seeded tables', async () => {
    const dump = JSON.stringify(await snapshot());
    expect(dump).not.toContain(demoPassword);
  });

  it('stores a bcrypt hash for every staff user', async () => {
    const hashes = (await rows<{ password_hash: string }>(`SELECT password_hash FROM staff_users`)).map((user) => user.password_hash);
    for (const hash of hashes) {
      expect(hash).toMatch(/^\$2[aby]\$\d{2}\$.{53}$/);
    }
  });

  it('salts each hash, so no two users share the same stored hash', async () => {
    const hashes = (await rows<{ password_hash: string }>(`SELECT password_hash FROM staff_users`)).map((user) => user.password_hash);
    expect(new Set(hashes).size).toBe(6);
  });

  it('lets every seeded user sign in with the demo password', async () => {
    const staff = await rows<{ email: string; password_hash: string }>(`SELECT email, password_hash FROM staff_users`);
    const matches = await Promise.all(staff.map(async (user) => [user.email, await compare(demoPassword, user.password_hash)] as const));
    expect(Object.fromEntries(matches)).toEqual(Object.fromEntries(STAFF_EXPECTED.map((user) => [user.email, true])));
  });

  it('rejects a wrong password for every seeded user', async () => {
    const staff = await rows<{ email: string; password_hash: string }>(`SELECT email, password_hash FROM staff_users`);
    const matches = await Promise.all(staff.map(async (user) => compare(`${demoPassword}x`, user.password_hash)));
    expect(matches).toEqual([false, false, false, false, false, false]);
  });
});

describe('seed-data: the demo password is the configured one', () => {
  it('uses the password given to the seed, not a fixed default', async () => {
    await truncateAll(dataSource);
    const custom = 'Qa-Custom-Seed-Password-1';
    await runSeed(dataSource, { demoPassword: custom, environment: 'test' });
    const staff = await rows<{ password_hash: string }>(`SELECT password_hash FROM staff_users`);
    expect(staff).toHaveLength(6);
    const customWorks = await Promise.all(staff.map((user) => compare(custom, user.password_hash)));
    const defaultWorks = await Promise.all(staff.map((user) => compare(demoPassword, user.password_hash)));
    expect({ customWorks, defaultWorks }).toEqual({
      customWorks: [true, true, true, true, true, true],
      defaultWorks: [false, false, false, false, false, false],
    });
  });
});

describe('seed-data: approval authorities', () => {
  beforeAll(seedFresh);

  it('reads Rina Aquino exactly 1000000.00 for grades A, B and C', async () => {
    const found = await rows<{ max_amount: string; grades: string[] }>(
      `SELECT a.max_amount, a.grades FROM approval_authorities a JOIN staff_users u ON u.id = a.staff_user_id WHERE u.email = 'rina.aquino@whitebank.test'`,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.max_amount).toBe('1000000.00');
    expect([...(found[0]?.grades ?? [])].sort()).toEqual(['A', 'B', 'C']);
  });

  it('reads Ben Castro exactly 250000.00 for grades A, B and C', async () => {
    const found = await rows<{ max_amount: string; grades: string[] }>(
      `SELECT a.max_amount, a.grades FROM approval_authorities a JOIN staff_users u ON u.id = a.staff_user_id WHERE u.email = 'ben.castro@whitebank.test'`,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.max_amount).toBe('250000.00');
    expect([...(found[0]?.grades ?? [])].sort()).toEqual(['A', 'B', 'C']);
  });

  it('records exactly two authorities and none for any other user', async () => {
    const holders = await rows<{ email: string }>(
      `SELECT u.email FROM approval_authorities a JOIN staff_users u ON u.id = a.staff_user_id ORDER BY u.email`,
    );
    expect(holders.map((holder) => holder.email)).toEqual(['ben.castro@whitebank.test', 'rina.aquino@whitebank.test']);
  });

  it('gives no authority to any user who is not an approver', async () => {
    const found = await rows(
      `SELECT a.id FROM approval_authorities a JOIN staff_users u ON u.id = a.staff_user_id WHERE u.role <> 'approver'`,
    );
    expect(found).toEqual([]);
  });

  it('gives neither approver authority over grades D or E', async () => {
    const found = await rows(`SELECT id FROM approval_authorities WHERE grades && ARRAY['D', 'E']::text[]`);
    expect(found).toEqual([]);
  });
});

describe('seed-data: applicants', () => {
  beforeAll(seedFresh);

  it('creates exactly the six synthetic applicants', async () => {
    const applicants = await rows<{ full_name: string }>(`SELECT full_name FROM applicants ORDER BY full_name`);
    expect(applicants.map((applicant) => applicant.full_name)).toEqual([...APPLICANT_NAMES].sort());
  });

  it('gives each applicant a unique customer reference that starts with SYN-', async () => {
    const refs = (await rows<{ customer_ref: string }>(`SELECT customer_ref FROM applicants`)).map((applicant) => applicant.customer_ref);
    expect(refs).toHaveLength(6);
    expect(new Set(refs).size).toBe(6);
    for (const ref of refs) {
      expect(ref.startsWith('SYN-')).toBe(true);
    }
  });

  it('refuses an applicant whose customer reference is not synthetic', async () => {
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO applicants (tenant_id, customer_ref, full_name, date_of_birth, employment_type)
         VALUES ($1, 'CUST-123456', 'Real Looking', '1990-01-01', 'employed')`,
        [await tenantId()],
      ),
    );
    expect(refusal.code).toBe('23514');
    expect(await count('applicants')).toBe(6);
  });

  it('refuses a second applicant with an existing customer reference', async () => {
    const [existing] = await rows<{ customer_ref: string }>(`SELECT customer_ref FROM applicants LIMIT 1`);
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO applicants (tenant_id, customer_ref, full_name, date_of_birth, employment_type)
         VALUES ($1, $2, 'Duplicate Ref', '1990-01-01', 'employed')`,
        [await tenantId(), existing?.customer_ref],
      ),
    );
    expect(refusal.code).toBe('23505');
    expect(await count('applicants')).toBe(6);
  });
});

describe('seed-data: personal loan product version 1', () => {
  beforeAll(seedFresh);

  it('creates exactly one product, version 1', async () => {
    const products = await rows<{ version: number }>(`SELECT version FROM loan_products`);
    expect(products).toEqual([{ version: 1 }]);
  });

  it('stores amounts, limits and tenor exactly as stored strings', async () => {
    const [product] = await rows<Row>(
      `SELECT min_amount, max_amount, min_tenor_months, max_tenor_months, auto_approval_limit FROM loan_products WHERE version = 1`,
    );
    expect(product).toEqual({
      min_amount: '20000.00',
      max_amount: '500000.00',
      min_tenor_months: 6,
      max_tenor_months: 36,
      auto_approval_limit: '300000.00',
    });
  });

  it('stores the processing fee as 2.0000 percent', async () => {
    const [product] = await rows<{ processing_fee_rate: string }>(`SELECT processing_fee_rate FROM loan_products WHERE version = 1`);
    expect(product?.processing_fee_rate).toBe('2.0000');
  });

  it('stores monthly add-on rates A 1.2000, B 1.4000, C 1.6000, D 1.8000, E 2.0000 percent', async () => {
    const rates = await rows<{ grade: string; monthly_add_on_rate: string }>(
      `SELECT grade, monthly_add_on_rate FROM loan_product_grade_rates WHERE loan_product_id = $1 ORDER BY grade`,
      [await personalLoanV1Id()],
    );
    expect(rates).toEqual([
      { grade: 'A', monthly_add_on_rate: '1.2000' },
      { grade: 'B', monthly_add_on_rate: '1.4000' },
      { grade: 'C', monthly_add_on_rate: '1.6000' },
      { grade: 'D', monthly_add_on_rate: '1.8000' },
      { grade: 'E', monthly_add_on_rate: '2.0000' },
    ]);
  });

  it('creates no grade rate rows beyond the five grades', async () => {
    expect(await count('loan_product_grade_rates')).toBe(5);
  });

  it('keeps the auto-approval limit within the amount range, as the product allows', async () => {
    const outside = await rows(
      `SELECT id FROM loan_products WHERE auto_approval_limit < min_amount OR auto_approval_limit > max_amount`,
    );
    expect(outside).toEqual([]);
  });

  it('refuses a grade rate of zero or less', async () => {
    const productId = await personalLoanV1Id();
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO loan_product_grade_rates (loan_product_id, grade, tenant_id, monthly_add_on_rate) VALUES ($1, 'A', $2, 0)`,
        [productId, await tenantId()],
      ),
    );
    expect(refusal.code).toBe('23514');
  });

  it('refuses a grade outside A to E', async () => {
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO loan_product_grade_rates (loan_product_id, grade, tenant_id, monthly_add_on_rate) VALUES ($1, 'F', $2, 1.0000)`,
        [await personalLoanV1Id(), await tenantId()],
      ),
    );
    expect(refusal.code).toBe('23514');
    expect(await count('loan_product_grade_rates')).toBe(5);
  });

  it('refuses a product whose minimum amount is above its maximum', async () => {
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO loan_products (tenant_id, code, version, name, min_amount, max_amount, auto_approval_limit, min_tenor_months, max_tenor_months, processing_fee_rate)
         VALUES ($1, 'QA', 1, 'Bad range', 500000.00, 20000.00, 20000.00, 6, 36, 2.0000)`,
        [await tenantId()],
      ),
    );
    expect(refusal.code).toBe('23514');
    expect(await count('loan_products')).toBe(1);
  });

  it('refuses a product whose tenor range is inverted', async () => {
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO loan_products (tenant_id, code, version, name, min_amount, max_amount, auto_approval_limit, min_tenor_months, max_tenor_months, processing_fee_rate)
         VALUES ($1, 'QA', 1, 'Bad tenor', 20000.00, 500000.00, 300000.00, 36, 6, 2.0000)`,
        [await tenantId()],
      ),
    );
    expect(refusal.code).toBe('23514');
    expect(await count('loan_products')).toBe(1);
  });
});

describe('seed-data: rule set v1', () => {
  beforeAll(seedFresh);

  async function definition(): Promise<Row> {
    const found = await rows<{ version: string; definition: Row }>(
      `SELECT version, definition FROM rule_sets WHERE loan_product_id = $1`,
      [await personalLoanV1Id()],
    );
    expect(found.map((ruleSet) => ruleSet.version)).toEqual(['v1']);
    return (found[0] as { definition: Row }).definition;
  }

  it('creates exactly one rule set, "v1", for personal loan version 1', async () => {
    const found = await rows<{ version: string; loan_product_id: string }>(`SELECT version, loan_product_id FROM rule_sets`);
    expect(found).toEqual([{ version: 'v1', loan_product_id: await personalLoanV1Id() }]);
  });

  it('lists the three knockouts: age 21 to 65, sanctions match, existing default', async () => {
    const knockouts = (await definition()).knockouts;
    expect(knockouts).toEqual([
      { id: 'age', minAge: 21, maxAge: 65 },
      { id: 'sanctions' },
      { id: 'existing_default' },
    ]);
  });

  it('lists the five referral triggers with debt-to-income 40% and income variance 15%', async () => {
    const triggers = (await definition()).referralTriggers;
    expect(triggers).toEqual([
      { id: 'dti', maxRatio: '0.40' },
      { id: 'income_mismatch', maxVariance: '0.15' },
      { id: 'thin_file' },
      { id: 'above_auto_limit' },
      { id: 'refer_band' },
    ]);
  });

  it('sets the bands: approve at 700 or above, refer from 600', async () => {
    expect((await definition()).bands).toEqual({ approveMinScore: 700, referMinScore: 600 });
  });

  it('sets the grade cut-offs A 740, B 700, C 600, D 560 and E below 560', async () => {
    const grades = (await definition()).grades as { grade: string; minScore: number }[];
    expect(grades.map((entry) => entry.grade)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(grades.slice(0, 4)).toEqual([
      { grade: 'A', minScore: 740 },
      { grade: 'B', minScore: 700 },
      { grade: 'C', minScore: 600 },
      { grade: 'D', minScore: 560 },
    ]);
    expect(grades[4]?.minScore ?? 0).toBeLessThan(560);
  });

  it('refuses a second rule set "v1" for the same product', async () => {
    const refusal = await refusalOf(
      dataSource.query(`INSERT INTO rule_sets (tenant_id, loan_product_id, version, definition) VALUES ($1, $2, 'v1', '{}'::jsonb)`, [
        await tenantId(),
        await personalLoanV1Id(),
      ]),
    );
    expect(refusal.code).toBe('23505');
  });

  it('refuses a rule set whose definition is not a JSON object', async () => {
    const refusal = await refusalOf(
      dataSource.query(`INSERT INTO rule_sets (tenant_id, loan_product_id, version, definition) VALUES ($1, $2, 'v9', '[]'::jsonb)`, [
        await tenantId(),
        await personalLoanV1Id(),
      ]),
    );
    expect(refusal.code).toBe('23514');
  });
});

describe('seed-data: every seeded record carries the tenant id', () => {
  beforeAll(seedFresh);

  it.each(SEEDED_TABLES.filter((table) => table.name !== 'tenants').map((table) => [table.name]))(
    'puts the WhiteBank tenant id on every row of %s',
    async (table) => {
      const id = await tenantId();
      const total = await count(table);
      const withTenant = await rows<{ n: string }>(`SELECT count(*) AS n FROM ${table} WHERE tenant_id = $1`, [id]);
      expect(total).toBeGreaterThan(0);
      expect(Number(withTenant[0]?.n)).toBe(total);
    },
  );

  it('has exactly one tenant id across all seeded rows', async () => {
    const distinct = new Set<string>();
    for (const table of TENANT_SCOPED_TABLES) {
      for (const row of await rows<{ tenant_id: string }>(`SELECT DISTINCT tenant_id FROM ${table}`)) {
        distinct.add(row.tenant_id);
      }
    }
    expect([...distinct]).toEqual([await tenantId()]);
  });

  it('refuses an applicant record without a tenant id', async () => {
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO applicants (tenant_id, customer_ref, full_name, date_of_birth, employment_type)
         VALUES (NULL, 'SYN-9001', 'No Tenant', '1990-01-01', 'employed')`,
      ),
    );
    expect(refusal).toMatchObject({ code: '23502', column: 'tenant_id' });
    expect(await count('applicants')).toBe(6);
  });

  it('refuses an applicant record that leaves the tenant id out of the insert', async () => {
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO applicants (customer_ref, full_name, date_of_birth, employment_type)
         VALUES ('SYN-9002', 'No Tenant', '1990-01-01', 'employed')`,
      ),
    );
    expect(refusal).toMatchObject({ code: '23502', column: 'tenant_id' });
  });

  it('accepts the same applicant record once it carries the tenant id', async () => {
    await dataSource.query(
      `INSERT INTO applicants (tenant_id, customer_ref, full_name, date_of_birth, employment_type)
       VALUES ($1, 'SYN-9003', 'With Tenant', '1990-01-01', 'employed')`,
      [await tenantId()],
    );
    expect(await count('applicants')).toBe(7);
    await dataSource.query(`DELETE FROM applicants WHERE customer_ref = 'SYN-9003'`);
  });

  it('refuses an applicant record for a tenant that does not exist', async () => {
    const refusal = await refusalOf(
      dataSource.query(
        `INSERT INTO applicants (tenant_id, customer_ref, full_name, date_of_birth, employment_type)
         VALUES ('00000000-0000-4000-8000-00000000dead', 'SYN-9004', 'Ghost Tenant', '1990-01-01', 'employed')`,
      ),
    );
    expect(refusal.code).toBe('23503');
  });

  const NO_TENANT_INSERTS: readonly (readonly [string, () => Promise<unknown>])[] = [
    [
      'staff_users',
      async (): Promise<unknown> =>
        dataSource.query(
          `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash)
           VALUES (NULL, 'no.tenant@whitebank.test', 'No Tenant', 'loan_officer', $1)`,
          [FIXTURE_HASH],
        ),
    ],
    [
      'approval_authorities',
      async (): Promise<unknown> => {
        const [user] = await rows<{ id: string }>(`SELECT id FROM staff_users WHERE role = 'loan_officer'`);
        return await dataSource.query(
          `INSERT INTO approval_authorities (tenant_id, staff_user_id, max_amount, grades) VALUES (NULL, $1, 1000.00, ARRAY['A']::text[])`,
          [user?.id],
        );
      },
    ],
    [
      'loan_products',
      async (): Promise<unknown> =>
        dataSource.query(
          `INSERT INTO loan_products (tenant_id, code, version, name, min_amount, max_amount, auto_approval_limit, min_tenor_months, max_tenor_months, processing_fee_rate)
           VALUES (NULL, 'QA', 2, 'No Tenant', 20000.00, 500000.00, 300000.00, 6, 36, 2.0000)`,
        ),
    ],
    [
      'loan_product_grade_rates',
      async (): Promise<unknown> =>
        dataSource.query(
          `INSERT INTO loan_product_grade_rates (loan_product_id, grade, tenant_id, monthly_add_on_rate) VALUES ($1, 'A', NULL, 1.0000)`,
          [await personalLoanV1Id()],
        ),
    ],
    [
      'rule_sets',
      async (): Promise<unknown> =>
        dataSource.query(`INSERT INTO rule_sets (tenant_id, loan_product_id, version, definition) VALUES (NULL, $1, 'v2', '{}'::jsonb)`, [
          await personalLoanV1Id(),
        ]),
    ],
  ];

  it.each(NO_TENANT_INSERTS.map(([table, insert]) => [table, insert] as const))(
    'refuses a %s record without a tenant id',
    async (table, insert) => {
      const before = await count(table);
      const refusal = await refusalOf(insert());
      expect(refusal).toMatchObject({ code: '23502', column: 'tenant_id' });
      expect(await count(table)).toBe(before);
    },
  );
});

describe('seed-data: running the seed again', () => {
  beforeEach(seedFresh);

  it('keeps the count of records in every seeded table the same', async () => {
    const first = await counts();
    await runSeed(dataSource, { demoPassword, environment: 'test' });
    expect(await counts()).toEqual(first);
  });

  it('leaves every seeded record identical, including password hashes and created_at', async () => {
    const first = await snapshot();
    await runSeed(dataSource, { demoPassword, environment: 'test' });
    expect(await snapshot()).toEqual(first);
  });

  it('settles on the same totals after many runs', async () => {
    const first = await counts();
    for (let run = 0; run < 3; run += 1) {
      await runSeed(dataSource, { demoPassword, environment: 'test' });
    }
    expect(await counts()).toEqual(first);
    expect(first).toMatchObject({ tenants: 1, staff_users: 6, approval_authorities: 2, applicants: 6, loan_products: 1, loan_product_grade_rates: 5, rule_sets: 1 });
  });

  it('keeps existing password hashes even when the demo password has changed', async () => {
    const before = await rows<{ id: string; password_hash: string }>(`SELECT id, password_hash FROM staff_users ORDER BY id`);
    await runSeed(dataSource, { demoPassword: 'Qa-Different-Password-2', environment: 'test' });
    const after = await rows<{ id: string; password_hash: string }>(`SELECT id, password_hash FROM staff_users ORDER BY id`);
    expect(after).toEqual(before);
    expect(await compare(demoPassword, after[0]?.password_hash ?? '')).toBe(true);
  });

  it('does not overwrite a staff record that was changed after the first run', async () => {
    await dataSource.query(`UPDATE staff_users SET is_active = false, display_name = 'Changed Name' WHERE email = 'paolo.tan@whitebank.test'`);
    const changed = await snapshot();
    await runSeed(dataSource, { demoPassword, environment: 'test' });
    expect(await snapshot()).toEqual(changed);
  });

  it('does not overwrite an approval authority that was changed after the first run', async () => {
    await dataSource.query(`UPDATE approval_authorities SET max_amount = 1.00`);
    const changed = await snapshot();
    await runSeed(dataSource, { demoPassword, environment: 'test' });
    expect(await snapshot()).toEqual(changed);
  });

  it('creates no duplicates when two seed runs start at the same time on an empty database', async () => {
    await truncateAll(dataSource);
    await Promise.all([
      runSeed(dataSource, { demoPassword, environment: 'test' }),
      runSeed(dataSource, { demoPassword, environment: 'test' }),
    ]);
    expect(await counts()).toEqual({
      tenants: 1,
      staff_users: 6,
      approval_authorities: 2,
      applicants: 6,
      loan_products: 1,
      loan_product_grade_rates: 5,
      rule_sets: 1,
    });
  });
});

describe('seed-data: published versions cannot be changed', () => {
  beforeEach(seedFresh);

  const UPDATES: readonly (readonly [string, string])[] = [
    ['loan_products', `UPDATE loan_products SET max_amount = 999999999.00`],
    ['loan_products', `UPDATE loan_products SET name = 'Renamed'`],
    ['loan_products', `UPDATE loan_products SET name = name`],
    ['loan_product_grade_rates', `UPDATE loan_product_grade_rates SET monthly_add_on_rate = 0.0001 WHERE grade = 'A'`],
    ['loan_product_grade_rates', `UPDATE loan_product_grade_rates SET monthly_add_on_rate = monthly_add_on_rate`],
    ['rule_sets', `UPDATE rule_sets SET definition = '{"knockouts": []}'::jsonb`],
    ['rule_sets', `UPDATE rule_sets SET version = 'v9'`],
  ];

  const DELETES: readonly (readonly [string, string])[] = [
    ['loan_products', `DELETE FROM loan_products`],
    ['loan_product_grade_rates', `DELETE FROM loan_product_grade_rates`],
    ['loan_product_grade_rates', `DELETE FROM loan_product_grade_rates WHERE grade = 'E'`],
    ['rule_sets', `DELETE FROM rule_sets`],
  ];

  it.each(UPDATES)('refuses an update on %s: %s', async (table, statement) => {
    const before = await snapshot();
    const refusal = await refusalOf(dataSource.query(statement));
    expect(refusal.code).toBe('23001');
    expect(refusal.message).toContain('immutable');
    expect(refusal.message).toContain(table);
    expect(await snapshot()).toEqual(before);
  });

  it.each(DELETES)('refuses a delete on %s: %s', async (table, statement) => {
    const before = await snapshot();
    const refusal = await refusalOf(dataSource.query(statement));
    expect(refusal.code).toBe('23001');
    expect(refusal.message).toContain('immutable');
    expect(refusal.message).toContain(table);
    expect(await snapshot()).toEqual(before);
  });

  it('leaves rule set "v1" content unchanged after a refused edit', async () => {
    const [before] = await rows<{ definition: Row }>(`SELECT definition FROM rule_sets WHERE version = 'v1'`);
    await refusalOf(dataSource.query(`UPDATE rule_sets SET definition = '{}'::jsonb WHERE version = 'v1'`));
    const [after] = await rows<{ definition: Row }>(`SELECT definition FROM rule_sets WHERE version = 'v1'`);
    expect(after?.definition).toEqual(before?.definition);
  });

  it('keeps personal loan version 1 after a refused delete', async () => {
    await refusalOf(dataSource.query(`DELETE FROM loan_products WHERE version = 1`));
    expect(await count('loan_products')).toBe(1);
  });

  it('refuses a transaction that tries to edit the product after changing something else', async () => {
    const before = await snapshot();
    const refusal = await refusalOf(
      dataSource.transaction(async (manager) => {
        await manager.query(`UPDATE staff_users SET is_active = false`);
        await manager.query(`UPDATE loan_products SET max_amount = 1.00`);
      }),
    );
    expect(refusal.code).toBe('23001');
    expect(await snapshot()).toEqual(before);
  });

  it('still allows a new product version, added by insert', async () => {
    const tenant = await tenantId();
    await dataSource.query(
      `INSERT INTO loan_products (tenant_id, code, version, name, min_amount, max_amount, auto_approval_limit, min_tenor_months, max_tenor_months, processing_fee_rate)
       SELECT tenant_id, code, 2, name, min_amount, max_amount, auto_approval_limit, min_tenor_months, max_tenor_months, processing_fee_rate
       FROM loan_products WHERE version = 1`,
    );
    const [v2] = await rows<{ id: string }>(`SELECT id FROM loan_products WHERE version = 2`);
    await dataSource.query(
      `INSERT INTO loan_product_grade_rates (loan_product_id, grade, tenant_id, monthly_add_on_rate) VALUES ($1, 'A', $2, 1.1000)`,
      [v2?.id, tenant],
    );
    expect(await count('loan_products')).toBe(2);
    expect(await count('loan_product_grade_rates')).toBe(6);
  });

  it('still allows a new rule set version, added by insert, and leaves v1 as it was', async () => {
    const productId = await personalLoanV1Id();
    const [before] = await rows<{ definition: Row }>(`SELECT definition FROM rule_sets WHERE version = 'v1'`);
    await dataSource.query(
      `INSERT INTO rule_sets (tenant_id, loan_product_id, version, definition) VALUES ($1, $2, 'v2', '{"note": "next"}'::jsonb)`,
      [await tenantId(), productId],
    );
    const versions = await rows<{ version: string }>(`SELECT version FROM rule_sets ORDER BY version`);
    expect(versions.map((ruleSet) => ruleSet.version)).toEqual(['v1', 'v2']);
    const [after] = await rows<{ definition: Row }>(`SELECT definition FROM rule_sets WHERE version = 'v1'`);
    expect(after?.definition).toEqual(before?.definition);
  });
});

describe('seed-data: the seed does not run in production mode', () => {
  it('refuses with an error that says seeding is disabled in production', async () => {
    await truncateAll(dataSource);
    const attempt = runSeed(dataSource, { demoPassword, environment: 'production' });
    await expect(attempt).rejects.toBeInstanceOf(SeedRefusedError);
    await expect(runSeed(dataSource, { demoPassword, environment: 'production' })).rejects.toThrow(/seeding is disabled in production/i);
  });

  it('writes nothing to any table on an empty database', async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword, environment: 'production' }).catch(() => undefined);
    expect(await counts()).toEqual({
      tenants: 0,
      staff_users: 0,
      approval_authorities: 0,
      applicants: 0,
      loan_products: 0,
      loan_product_grade_rates: 0,
      rule_sets: 0,
    });
  });

  it('writes nothing even when a record that the seed would add is missing', async () => {
    await seedFresh();
    await dataSource.query(`DELETE FROM approval_authorities WHERE max_amount = 250000.00`);
    const before = await snapshot();
    await runSeed(dataSource, { demoPassword, environment: 'production' }).catch(() => undefined);
    expect(await snapshot()).toEqual(before);
  });

  it('does not change an already seeded database', async () => {
    await seedFresh();
    const before = await snapshot();
    await expect(runSeed(dataSource, { demoPassword, environment: 'production' })).rejects.toThrow(SeedRefusedError);
    expect(await snapshot()).toEqual(before);
  });

  it('runs normally in development mode', async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword, environment: 'development' });
    expect(await count('staff_users')).toBe(6);
  });
});
