import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * AIM-1: tenants, staff and approval authorities, applicants, versioned loan
 * products with grade rates, and versioned rule sets (design D7). Never edit
 * this file once committed; add a new migration instead.
 */
export class InitialSchema1795737600000 implements MigrationInterface {
  name = 'InitialSchema1795737600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE tenants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code text NOT NULL UNIQUE,
        name text NOT NULL CHECK (length(name) > 0),
        created_at timestamptz NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE staff_users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        email text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
        display_name text NOT NULL CHECK (length(display_name) > 0),
        role text NOT NULL CHECK (role IN (
          'loan_officer', 'approver', 'loan_operations', 'loan_operations_supervisor', 'tenant_admin'
        )),
        password_hash text NOT NULL CHECK (password_hash LIKE '$2%'),
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX staff_users_email_key ON staff_users (lower(email))`);
    await queryRunner.query(`CREATE INDEX staff_users_tenant_id_idx ON staff_users (tenant_id)`);

    await queryRunner.query(`
      CREATE TABLE approval_authorities (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        staff_user_id uuid NOT NULL UNIQUE REFERENCES staff_users(id),
        max_amount numeric(15,2) NOT NULL CHECK (max_amount > 0),
        grades text[] NOT NULL CHECK (
          cardinality(grades) > 0 AND grades <@ ARRAY['A', 'B', 'C', 'D', 'E']::text[]
        ),
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE INDEX approval_authorities_tenant_id_idx ON approval_authorities (tenant_id)`);

    await queryRunner.query(`
      CREATE TABLE applicants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        customer_ref text NOT NULL CHECK (customer_ref LIKE 'SYN-%'),
        full_name text NOT NULL CHECK (length(full_name) > 0),
        date_of_birth date NOT NULL,
        employment_type text NOT NULL CHECK (employment_type IN ('employed', 'self_employed')),
        employer_name text,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, customer_ref)
      )`);

    await queryRunner.query(`
      CREATE TABLE loan_products (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        code text NOT NULL,
        version integer NOT NULL CHECK (version > 0),
        name text NOT NULL,
        min_amount numeric(15,2) NOT NULL,
        max_amount numeric(15,2) NOT NULL,
        auto_approval_limit numeric(15,2) NOT NULL,
        min_tenor_months integer NOT NULL,
        max_tenor_months integer NOT NULL,
        processing_fee_rate numeric(7,4) NOT NULL CHECK (processing_fee_rate >= 0 AND processing_fee_rate < 100),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, code, version),
        CHECK (min_amount > 0 AND min_amount <= max_amount),
        CHECK (auto_approval_limit BETWEEN min_amount AND max_amount),
        CHECK (min_tenor_months >= 1 AND min_tenor_months <= max_tenor_months AND max_tenor_months <= 360)
      )`);

    await queryRunner.query(`
      CREATE TABLE loan_product_grade_rates (
        loan_product_id uuid NOT NULL REFERENCES loan_products(id),
        grade text NOT NULL CHECK (grade IN ('A', 'B', 'C', 'D', 'E')),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        monthly_add_on_rate numeric(7,4) NOT NULL CHECK (monthly_add_on_rate > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (loan_product_id, grade)
      )`);

    await queryRunner.query(`
      CREATE TABLE rule_sets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        loan_product_id uuid NOT NULL REFERENCES loan_products(id),
        version text NOT NULL CHECK (version ~ '^v[0-9]+$'),
        definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (loan_product_id, version)
      )`);

    for (const table of ['applicants', 'loan_products', 'loan_product_grade_rates', 'rule_sets']) {
      await queryRunner.query(`CREATE INDEX ${table}_tenant_id_idx ON ${table} (tenant_id)`);
    }

    // Published versions never change, so a decision can be reproduced against
    // exactly the version it used. Row triggers do not fire on TRUNCATE.
    await queryRunner.query(`
      CREATE FUNCTION forbid_update_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION '% rows are immutable; add a new version instead', TG_TABLE_NAME
          USING ERRCODE = 'restrict_violation';
      END;
      $$`);
    for (const table of ['loan_products', 'loan_product_grade_rates', 'rule_sets']) {
      await queryRunner.query(
        `CREATE TRIGGER ${table}_immutable BEFORE UPDATE OR DELETE ON ${table}
         FOR EACH ROW EXECUTE FUNCTION forbid_update_delete()`,
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'rule_sets',
      'loan_product_grade_rates',
      'loan_products',
      'applicants',
      'approval_authorities',
      'staff_users',
      'tenants',
    ]) {
      await queryRunner.query(`DROP TABLE ${table}`);
    }
    await queryRunner.query(`DROP FUNCTION forbid_update_delete()`);
  }
}
