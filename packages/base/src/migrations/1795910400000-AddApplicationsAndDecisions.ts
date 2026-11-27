import type { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_ROLE_NAME } from '../database/app-role';

/*
 * The lists below are copied, not imported, so this migration keeps meaning
 * what it meant on the day it was written even if the application code changes.
 */
const STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'AUTO_APPROVED',
  'AUTO_DECLINED',
  'REFERRED',
  'RECOMMENDED',
  'APPROVED',
  'DECLINED',
  'OFFER_ACCEPTED',
  'BOOKING_PENDING_CHECK',
  'BOOKED',
  'BOOKING_FAILED',
  'DISBURSED',
];
/** Statuses that end an application for "one open application per applicant and product" (A-31). */
const CLOSED_STATUSES = ['AUTO_DECLINED', 'DECLINED', 'BOOKED', 'DISBURSED'];
const ROLES = ['loan_officer', 'approver', 'loan_operations', 'loan_operations_supervisor', 'tenant_admin'];

const list = (values: readonly string[]): string => values.map((value) => `'${value}'`).join(', ');

/** Append-only tables: the row trigger refuses UPDATE and DELETE (forbid_update_delete, AIM-1). */
const APPEND_ONLY_TABLES = ['scorecards', 'application_consents', 'case_events', 'decision_records'];

/** Dropped children first. */
const TABLES_NEWEST_FIRST = ['decision_records', 'case_events', 'application_consents', 'applications', 'scorecards'];

/**
 * AIM-2 and AIM-3: scorecards, applications with their consents, case history
 * and decision records (design D3). Never edit this file once committed; add a
 * new migration instead.
 *
 * Grants to the API login (APP_ROLE_NAME) are only what the feature needs: it
 * can read scorecards, add consents, history and decision records, and add an
 * application and move its status and version. It cannot rewrite an amount, a
 * key or a pinned version, and it cannot delete or truncate anything here.
 * The triggers do not fire on TRUNCATE, so withholding that privilege is what
 * protects append-only tables from the API login.
 */
export class AddApplicationsAndDecisions1795910400000 implements MigrationInterface {
  name = 'AddApplicationsAndDecisions1795910400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE scorecards (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        loan_product_id uuid NOT NULL REFERENCES loan_products(id),
        version text NOT NULL CHECK (version ~ '^v[0-9]+$'),
        definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (loan_product_id, version)
      )`);

    await queryRunner.query(`CREATE SEQUENCE application_reference_seq START WITH 1001 MINVALUE 1001`);
    await queryRunner.query(`
      CREATE TABLE applications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        reference text NOT NULL UNIQUE DEFAULT ('APP-' || nextval('application_reference_seq')),
        applicant_id uuid NOT NULL REFERENCES applicants(id),
        loan_product_id uuid NOT NULL REFERENCES loan_products(id),
        product_code text NOT NULL CHECK (length(product_code) > 0),
        rule_set_id uuid NOT NULL REFERENCES rule_sets(id),
        scorecard_id uuid NOT NULL REFERENCES scorecards(id),
        amount numeric(15,2) NOT NULL CHECK (amount > 0),
        tenor_months integer NOT NULL CHECK (tenor_months > 0),
        declared_monthly_income numeric(15,2) NOT NULL CHECK (declared_monthly_income > 0),
        verified_monthly_income numeric(15,2) NOT NULL CHECK (verified_monthly_income > 0),
        status text NOT NULL CHECK (status IN (${list(STATUSES)})),
        version integer NOT NULL DEFAULT 1 CHECK (version > 0),
        submission_key uuid NOT NULL,
        submission_fingerprint text NOT NULL CHECK (length(submission_fingerprint) > 0),
        created_by uuid NOT NULL REFERENCES staff_users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, submission_key)
      )`);
    // The sequence goes when the table goes, and RESTART IDENTITY resets it for tests.
    await queryRunner.query(`ALTER SEQUENCE application_reference_seq OWNED BY applications.reference`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX applications_one_open_per_applicant
        ON applications (tenant_id, applicant_id, product_code)
        WHERE status NOT IN (${list(CLOSED_STATUSES)})`);
    await queryRunner.query(`CREATE INDEX applications_tenant_status_idx ON applications (tenant_id, status, created_at DESC)`);

    await queryRunner.query(`
      CREATE TABLE application_consents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL REFERENCES applications(id),
        consent_type text NOT NULL CHECK (consent_type IN ('credit_bureau_check', 'data_processing', 'terms_and_conditions')),
        text_version text NOT NULL CHECK (length(text_version) > 0),
        channel text NOT NULL CHECK (channel = 'branch_assisted'),
        recorded_by uuid NOT NULL REFERENCES staff_users(id),
        given_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (application_id, consent_type)
      )`);

    await queryRunner.query(`
      CREATE TABLE case_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL REFERENCES applications(id),
        sequence integer NOT NULL CHECK (sequence > 0),
        actor_type text NOT NULL CHECK (actor_type IN ('staff', 'system')),
        actor_user_id uuid REFERENCES staff_users(id),
        actor_role text CHECK (actor_role IN (${list(ROLES)})),
        from_status text CHECK (from_status IN (${list(STATUSES)})),
        to_status text NOT NULL CHECK (to_status IN (${list(STATUSES)})),
        reason text NOT NULL CHECK (length(reason) > 0),
        changes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(changes) = 'object'),
        occurred_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (application_id, sequence),
        CHECK (
          (actor_type = 'staff' AND actor_user_id IS NOT NULL AND actor_role IS NOT NULL)
          OR (actor_type = 'system' AND actor_user_id IS NULL AND actor_role IS NULL)
        )
      )`);

    await queryRunner.query(`
      CREATE TABLE decision_records (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL UNIQUE REFERENCES applications(id),
        outcome text NOT NULL CHECK (outcome IN ('AUTO_APPROVED', 'REFERRED', 'AUTO_DECLINED')),
        score integer,
        grade text CHECK (grade IN ('A', 'B', 'C', 'D', 'E')),
        reason_codes text[] NOT NULL DEFAULT '{}',
        loan_product_id uuid NOT NULL REFERENCES loan_products(id),
        rule_set_id uuid NOT NULL REFERENCES rule_sets(id),
        scorecard_id uuid NOT NULL REFERENCES scorecards(id),
        engine_version text NOT NULL CHECK (length(engine_version) > 0),
        inputs jsonb NOT NULL CHECK (jsonb_typeof(inputs) = 'object'),
        service_results jsonb NOT NULL CHECK (jsonb_typeof(service_results) = 'object'),
        evaluation jsonb NOT NULL CHECK (jsonb_typeof(evaluation) = 'object'),
        recorded_at timestamptz NOT NULL DEFAULT now(),
        CHECK (
          (outcome = 'AUTO_APPROVED' AND cardinality(reason_codes) = 0)
          OR (outcome <> 'AUTO_APPROVED' AND cardinality(reason_codes) > 0)
        )
      )`);

    for (const table of TABLES_NEWEST_FIRST) {
      await queryRunner.query(`CREATE INDEX ${table}_tenant_id_idx ON ${table} (tenant_id)`);
    }
    await queryRunner.query(`CREATE INDEX application_consents_application_id_idx ON application_consents (application_id)`);

    for (const table of APPEND_ONLY_TABLES) {
      await queryRunner.query(
        `CREATE TRIGGER ${table}_immutable BEFORE UPDATE OR DELETE ON ${table}
         FOR EACH ROW EXECUTE FUNCTION forbid_update_delete()`,
      );
    }

    // The role is normally created by prepare-database first; this guard keeps a
    // lone migration run from failing, as in GrantAppRoleReadAccess.
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE_NAME}') THEN
          CREATE ROLE ${APP_ROLE_NAME} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
        END IF;
      END $$`);
    await queryRunner.query(`GRANT SELECT ON scorecards TO ${APP_ROLE_NAME}`);
    await queryRunner.query(`GRANT SELECT, INSERT ON application_consents, case_events, decision_records TO ${APP_ROLE_NAME}`);
    await queryRunner.query(`GRANT SELECT, INSERT ON applications TO ${APP_ROLE_NAME}`);
    await queryRunner.query(`GRANT UPDATE (status, version, updated_at) ON applications TO ${APP_ROLE_NAME}`);
    await queryRunner.query(`GRANT USAGE ON SEQUENCE application_reference_seq TO ${APP_ROLE_NAME}`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Dropping a table also drops its triggers, indexes and privileges.
    for (const table of TABLES_NEWEST_FIRST) {
      await queryRunner.query(`DROP TABLE ${table}`);
    }
    await queryRunner.query(`DROP SEQUENCE IF EXISTS application_reference_seq`);
  }
}
