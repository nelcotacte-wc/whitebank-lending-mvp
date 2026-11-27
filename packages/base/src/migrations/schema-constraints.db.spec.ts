import type { DataSource } from 'typeorm';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';

describe('schema constraints (seed-data spec)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('Record without a tenant is refused', async () => {
    await expect(
      dataSource.query(
        `INSERT INTO applicants (customer_ref, full_name, date_of_birth, employment_type)
         VALUES ('SYN-9999', 'No Tenant', '1990-01-01', 'employed')`,
      ),
    ).rejects.toThrow(/null value in column "tenant_id"/);
  });

  it('Editing rule set v1 is refused', async () => {
    await expect(
      dataSource.query(`UPDATE rule_sets SET definition = '{}'::jsonb WHERE id = $1`, [SEED_IDS.ruleSetV1]),
    ).rejects.toThrow(/immutable/);

    const [{ version, knockouts }] = await dataSource.query(
      `SELECT version, jsonb_array_length(definition->'knockouts') AS knockouts FROM rule_sets WHERE id = $1`,
      [SEED_IDS.ruleSetV1],
    );
    expect({ version, knockouts }).toEqual({ version: 'v1', knockouts: 3 });
  });

  it('Deleting the product version is refused', async () => {
    await expect(dataSource.query('DELETE FROM loan_products WHERE id = $1', [SEED_IDS.personalLoanV1])).rejects.toThrow(
      /immutable/,
    );
  });

  it('refuses changing a grade rate', async () => {
    await expect(dataSource.query(`UPDATE loan_product_grade_rates SET monthly_add_on_rate = 9`)).rejects.toThrow(
      /immutable/,
    );
  });

  it.each([
    [
      'an unknown role',
      `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash)
       VALUES ('${SEED_IDS.tenant}', 'x@whitebank.test', 'X', 'superuser', '$2b$12$abc')`,
    ],
    [
      'an unknown grade',
      `INSERT INTO approval_authorities (tenant_id, staff_user_id, max_amount, grades)
       VALUES ('${SEED_IDS.tenant}', '${SEED_IDS.staff.paoloTan}', 1000.00, ARRAY['Z'])`,
    ],
    [
      'a customer reference without SYN-',
      `INSERT INTO applicants (tenant_id, customer_ref, full_name, date_of_birth, employment_type)
       VALUES ('${SEED_IDS.tenant}', 'CUST-1', 'Real Name', '1990-01-01', 'employed')`,
    ],
    [
      'a minimum amount above the maximum',
      `INSERT INTO loan_products (tenant_id, code, version, name, min_amount, max_amount, auto_approval_limit,
                                  min_tenor_months, max_tenor_months, processing_fee_rate)
       VALUES ('${SEED_IDS.tenant}', 'PL', 2, 'Bad', 500000.00, 20000.00, 30000.00, 6, 36, 2.0000)`,
    ],
    [
      'a plain-text password',
      `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash)
       VALUES ('${SEED_IDS.tenant}', 'y@whitebank.test', 'Y', 'approver', 'WhiteBank-Demo-2026')`,
    ],
    [
      'a mixed-case email',
      `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash)
       VALUES ('${SEED_IDS.tenant}', 'Z@WhiteBank.test', 'Z', 'approver', '$2b$12$abc')`,
    ],
  ])('refuses %s', async (_case, sql) => {
    await expect(dataSource.query(sql)).rejects.toThrow(/violates check constraint/);
  });

  it('refuses a second user with the same email in a different case', async () => {
    await expect(
      dataSource.query(
        `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash)
         VALUES ('${SEED_IDS.tenant}', 'paolo.tan@whitebank.test', 'Copy', 'approver', '$2b$12$abc')`,
      ),
    ).rejects.toThrow(/staff_users_email_key/);
  });
});
