import { compare } from 'bcryptjs';
import type { Environment } from '@whitebank-lending-mvp/core';import type { DataSource } from 'typeorm';
import type { RuleSetDefinition } from '../rule-sets/rule-set-definition';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { runSeed, SeedRefusedError } from './run-seed';
import { SEED_IDS } from './seed-ids';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const SEEDED_TABLES = [
  'tenants',
  'staff_users',
  'approval_authorities',
  'applicants',
  'loan_products',
  'loan_product_grade_rates',
  'rule_sets',
] as const;

describe('seed (seed-data spec)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
  });

  async function seed(environment: Environment = 'development'): Promise<void> {
    await runSeed(dataSource, { demoPassword: DEMO_PASSWORD, environment });
  }

  it('Seeded staff exist with their roles', async () => {
    await seed();

    const staff = await dataSource.query(
      'SELECT display_name, email, role, is_active FROM staff_users ORDER BY email',
    );
    expect(staff).toEqual([
      { display_name: 'Ben Castro', email: 'ben.castro@whitebank.test', role: 'approver', is_active: true },
      { display_name: 'Ella Reyes', email: 'ella.reyes@whitebank.test', role: 'loan_operations_supervisor', is_active: true },
      { display_name: 'Leo Santiago', email: 'leo.santiago@whitebank.test', role: 'tenant_admin', is_active: true },
      { display_name: 'Marco Bautista', email: 'marco.bautista@whitebank.test', role: 'loan_operations', is_active: true },
      { display_name: 'Paolo Tan', email: 'paolo.tan@whitebank.test', role: 'loan_officer', is_active: true },
      { display_name: 'Rina Aquino', email: 'rina.aquino@whitebank.test', role: 'approver', is_active: true },
    ]);
    expect(await dataSource.query('SELECT name FROM tenants')).toEqual([{ name: 'WhiteBank' }]);
  });

  it('Seeded passwords are stored only as hashes', async () => {
    await seed();

    const rows: { password_hash: string }[] = await dataSource.query('SELECT password_hash FROM staff_users');
    expect(rows).toHaveLength(6);
    for (const { password_hash } of rows) {
      expect(password_hash).not.toContain(DEMO_PASSWORD);
      expect(password_hash).toMatch(/^\$2[aby]\$12\$/);
      await expect(compare(DEMO_PASSWORD, password_hash)).resolves.toBe(true);
    }
  });

  it('Approver authorities', async () => {
    await seed();

    const authorities = await dataSource.query(
      `SELECT u.display_name, a.max_amount, a.grades
         FROM approval_authorities a JOIN staff_users u ON u.id = a.staff_user_id
        ORDER BY u.display_name`,
    );
    expect(authorities).toEqual([
      { display_name: 'Ben Castro', max_amount: '250000.00', grades: ['A', 'B', 'C'] },
      { display_name: 'Rina Aquino', max_amount: '1000000.00', grades: ['A', 'B', 'C'] },
    ]);
  });

  it('Applicants exist', async () => {
    await seed();

    const applicants: { full_name: string; customer_ref: string }[] = await dataSource.query(
      'SELECT full_name, customer_ref FROM applicants ORDER BY customer_ref',
    );
    expect(applicants.map((row) => row.full_name)).toEqual([
      'Maria Santos',
      'Joel Reyes',
      'Ramon Cruz',
      'Liza Navarro',
      'Nico Villareal',
      'Rafael Gomez',
    ]);
    for (const row of applicants) {
      expect(row.customer_ref.startsWith('SYN-')).toBe(true);
    }
  });

  it('Product limits and pricing', async () => {
    await seed();

    const [product] = await dataSource.query(
      `SELECT code, version, min_amount, max_amount, min_tenor_months, max_tenor_months,
              auto_approval_limit, processing_fee_rate
         FROM loan_products`,
    );
    expect(product).toEqual({
      code: 'PL',
      version: 1,
      min_amount: '20000.00',
      max_amount: '500000.00',
      min_tenor_months: 6,
      max_tenor_months: 36,
      auto_approval_limit: '300000.00',
      processing_fee_rate: '2.0000',
    });
    const rates = await dataSource.query('SELECT grade, monthly_add_on_rate FROM loan_product_grade_rates ORDER BY grade');
    expect(rates).toEqual([
      { grade: 'A', monthly_add_on_rate: '1.2000' },
      { grade: 'B', monthly_add_on_rate: '1.4000' },
      { grade: 'C', monthly_add_on_rate: '1.6000' },
      { grade: 'D', monthly_add_on_rate: '1.8000' },
      { grade: 'E', monthly_add_on_rate: '2.0000' },
    ]);
  });

  it('Rule set v1 content', async () => {
    await seed();

    const [ruleSet]: { loan_product_id: string; version: string; definition: RuleSetDefinition }[] = await dataSource.query(
      'SELECT loan_product_id, version, definition FROM rule_sets',
    );
    expect(ruleSet?.loan_product_id).toBe(SEED_IDS.personalLoanV1);
    expect(ruleSet?.version).toBe('v1');
    expect(ruleSet?.definition.knockouts.map((rule) => rule.id)).toEqual([
      'age',
      'sanctions',
      'existing_default',
    ]);
    expect(ruleSet?.definition.knockouts[0]).toEqual({ id: 'age', minAge: 21, maxAge: 65 });
    expect(ruleSet?.definition.referralTriggers).toEqual([
      { id: 'dti', maxRatio: '0.40' },
      { id: 'income_mismatch', maxVariance: '0.15' },
      { id: 'thin_file' },
      { id: 'above_auto_limit' },
      { id: 'refer_band' },
    ]);
    expect(ruleSet?.definition.bands).toEqual({ approveMinScore: 700, referMinScore: 600 });
    expect(ruleSet?.definition.grades).toEqual([
      { grade: 'A', minScore: 740 },
      { grade: 'B', minScore: 700 },
      { grade: 'C', minScore: 600 },
      { grade: 'D', minScore: 560 },
      { grade: 'E', minScore: 0 },
    ]);
  });

  it('Tenant id on every record', async () => {
    await seed();

    for (const table of SEEDED_TABLES.filter((name) => name !== 'tenants')) {
      const rows: { tenant_id: string }[] = await dataSource.query(`SELECT DISTINCT tenant_id FROM ${table}`);
      expect({ table, tenants: rows.map((row) => row.tenant_id) }).toEqual({ table, tenants: [SEED_IDS.tenant] });
    }
  });

  it('Second run is a no-op', async () => {
    await seed();
    const first = await snapshot();

    await seed();

    expect(await snapshot()).toEqual(first);
  });

  it('Seed in production mode', async () => {
    await expect(seed('production')).rejects.toThrow(SeedRefusedError);
    await expect(seed('production')).rejects.toThrow('Seeding is disabled in production.');

    for (const table of SEEDED_TABLES) {
      const [{ count }] = await dataSource.query(`SELECT count(*)::int AS count FROM ${table}`);
      expect({ table, count }).toEqual({ table, count: 0 });
    }
  });

  async function snapshot(): Promise<Record<string, unknown[]>> {
    const result: Record<string, unknown[]> = {};
    for (const table of SEEDED_TABLES) {
      result[table] = await dataSource.query(`SELECT * FROM ${table} ORDER BY 1, 2`);
    }
    return result;
  }
});
