import type { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_ROLE_NAME } from '../database/app-role';

const TABLES = ['loan_accounts', 'schedule_lines', 'disbursements', 'processed_keys'];
const SEQUENCES = ['loan_account_number_seq', 'disbursement_reference_seq'];

/**
 * The simulated core banking system's own store (design D5). It lives in its
 * own schema, `core_sim`, and has no foreign keys to the lending tables: the
 * tenant and the external reference are opaque values, the way a real core
 * holds the bank's identifiers.
 *
 * Every table is append-only. `forbid_update_delete()` (from the initial
 * migration) refuses UPDATE and DELETE for every login, the owner included,
 * and `whitebank_app` is granted SELECT and INSERT only, so it cannot update,
 * delete or truncate. Row triggers do not fire on TRUNCATE; the missing grant
 * is what stops that. Never edit this file once committed; add a new migration
 * instead.
 */
export class AddCoreSimSchema1796083200000 implements MigrationInterface {
  name = 'AddCoreSimSchema1796083200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE SCHEMA core_sim`);
    // MAXVALUE keeps the six-digit lpad from ever truncating into a duplicate: the 1,000,000th number fails loudly.
    await queryRunner.query(`CREATE SEQUENCE core_sim.loan_account_number_seq MAXVALUE 999999`);
    await queryRunner.query(`CREATE SEQUENCE core_sim.disbursement_reference_seq MAXVALUE 999999`);

    await queryRunner.query(`
      CREATE TABLE core_sim.loan_accounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        account_number text NOT NULL
          DEFAULT 'SIM-LA-' || lpad(nextval('core_sim.loan_account_number_seq')::text, 6, '0'),
        tenant_id uuid NOT NULL,
        idempotency_key uuid NOT NULL,
        external_reference text NOT NULL CHECK (length(external_reference) BETWEEN 1 AND 64),
        borrower_reference text NOT NULL CHECK (length(borrower_reference) BETWEEN 1 AND 64),
        principal numeric(15,2) NOT NULL CHECK (principal > 0),
        tenor_months integer NOT NULL CHECK (tenor_months BETWEEN 1 AND 360),
        monthly_add_on_rate numeric(7,4) NOT NULL CHECK (monthly_add_on_rate BETWEEN 0 AND 100),
        processing_fee_rate numeric(7,4) NOT NULL CHECK (processing_fee_rate BETWEEN 0 AND 100),
        interest numeric(15,2) NOT NULL CHECK (interest >= 0),
        total_of_payments numeric(15,2) NOT NULL CHECK (total_of_payments >= 0),
        processing_fee numeric(15,2) NOT NULL CHECK (processing_fee >= 0),
        value_date date NOT NULL,
        maturity_date date NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT loan_accounts_id_tenant_key UNIQUE (id, tenant_id),
        CONSTRAINT loan_accounts_account_number_key UNIQUE (account_number),
        CONSTRAINT loan_accounts_tenant_idempotency_key UNIQUE (tenant_id, idempotency_key),
        CONSTRAINT loan_accounts_tenant_external_reference_key UNIQUE (tenant_id, external_reference),
        CONSTRAINT loan_accounts_total_of_payments_sum_check CHECK (total_of_payments = principal + interest)
      )`);

    await queryRunner.query(`
      CREATE TABLE core_sim.schedule_lines (
        loan_account_id uuid NOT NULL REFERENCES core_sim.loan_accounts(id),
        instalment_number integer NOT NULL CHECK (instalment_number >= 1),
        due_date date NOT NULL,
        instalment numeric(15,2) NOT NULL CHECK (instalment >= 0),
        principal_part numeric(15,2) NOT NULL CHECK (principal_part >= 0),
        interest_part numeric(15,2) NOT NULL CHECK (interest_part >= 0),
        PRIMARY KEY (loan_account_id, instalment_number),
        CONSTRAINT schedule_lines_instalment_sum_check CHECK (instalment = principal_part + interest_part)
      )`);

    await queryRunner.query(`
      CREATE TABLE core_sim.disbursements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reference text NOT NULL
          DEFAULT 'SIM-DB-' || lpad(nextval('core_sim.disbursement_reference_seq')::text, 6, '0'),
        tenant_id uuid NOT NULL,
        idempotency_key uuid NOT NULL,
        loan_account_id uuid NOT NULL,
        amount numeric(15,2) NOT NULL CHECK (amount > 0),
        disbursed_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT disbursements_reference_key UNIQUE (reference),
        CONSTRAINT disbursements_tenant_idempotency_key UNIQUE (tenant_id, idempotency_key),
        CONSTRAINT disbursements_loan_account_id_key UNIQUE (loan_account_id),
        CONSTRAINT disbursements_loan_account_tenant_fkey
          FOREIGN KEY (loan_account_id, tenant_id) REFERENCES core_sim.loan_accounts (id, tenant_id)
      )`);

    // A CHECK cannot read another table, so the amount rule is a trigger. A missing account gives NULL here
    // and is left to the foreign key. The message names the rule, never the amounts.
    await queryRunner.query(`
      CREATE FUNCTION core_sim.refuse_disbursement_over_principal() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.amount > (SELECT principal FROM core_sim.loan_accounts WHERE id = NEW.loan_account_id) THEN
          RAISE EXCEPTION 'A disbursement cannot exceed the principal of its loan account'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER disbursements_within_principal BEFORE INSERT ON core_sim.disbursements
      FOR EACH ROW EXECUTE FUNCTION core_sim.refuse_disbursement_over_principal()`);

    await queryRunner.query(`
      CREATE TABLE core_sim.processed_keys (
        service text NOT NULL CHECK (service IN ('core_banking', 'disbursement')),
        tenant_id uuid NOT NULL,
        idempotency_key uuid NOT NULL,
        request_fingerprint text NOT NULL CHECK (length(request_fingerprint) = 64),
        resource_reference text NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (service, tenant_id, idempotency_key)
      )`);

    for (const table of TABLES) {
      await queryRunner.query(
        `CREATE TRIGGER ${table}_immutable BEFORE UPDATE OR DELETE ON core_sim.${table}
         FOR EACH ROW EXECUTE FUNCTION forbid_update_delete()`,
      );
    }

    // Same guard as GrantAppRoleReadAccess: the grants cannot fail when this runs before the login exists.
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE_NAME}') THEN
          CREATE ROLE ${APP_ROLE_NAME} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
        END IF;
      END $$`);
    await queryRunner.query(`GRANT USAGE ON SCHEMA core_sim TO ${APP_ROLE_NAME}`);
    await queryRunner.query(
      `GRANT SELECT, INSERT ON ${TABLES.map((table) => `core_sim.${table}`).join(', ')} TO ${APP_ROLE_NAME}`,
    );
    await queryRunner.query(
      `GRANT USAGE ON SEQUENCE ${SEQUENCES.map((sequence) => `core_sim.${sequence}`).join(', ')} TO ${APP_ROLE_NAME}`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP SCHEMA core_sim CASCADE`);
  }
}
