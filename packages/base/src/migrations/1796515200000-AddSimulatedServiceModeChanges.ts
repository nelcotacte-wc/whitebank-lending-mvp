import type { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_ROLE_NAME } from '../database/app-role';

/*
 * The lists below are copied, not imported, so this migration keeps meaning
 * what it meant on the day it was written even if the application code changes.
 */
const SERVICES = ['credit_bureau', 'kyc_aml', 'core_banking', 'disbursement', 'e_signature'];
const MODES = ['normal', 'outage', 'timeout', 'timeout_after_commit'];
const SOURCES = ['tenant_admin', 'start_up'];

const list = (values: readonly string[]): string => values.map((value) => `'${value}'`).join(', ');

/**
 * AIM-9: the record of every change to a simulated service's fault mode
 * (ADR-006 R3, R4, R5; design D6). Never edit this file once committed; add a
 * new migration instead.
 *
 * The record never drives the mode, which lives in memory. The API login
 * (APP_ROLE_NAME) gets SELECT and INSERT only, so it cannot update, delete or
 * truncate the table (the row trigger does not fire on TRUNCATE, so withholding
 * that privilege is what protects it from the API login). The row trigger binds
 * every login, the owner included.
 *
 * Every entry carries a tenant (LND-NFR-007), whatever its source.
 */
export class AddSimulatedServiceModeChanges1796515200000 implements MigrationInterface {
  name = 'AddSimulatedServiceModeChanges1796515200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE simulated_service_mode_changes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        service text NOT NULL CHECK (service IN (${list(SERVICES)})),
        from_mode text NOT NULL CHECK (from_mode IN (${list(MODES)})),
        to_mode text NOT NULL CHECK (to_mode IN (${list(MODES)})),
        source text NOT NULL CHECK (source IN (${list(SOURCES)})),
        changed_by_user_id uuid REFERENCES staff_users(id),
        changed_by_role text CHECK (char_length(changed_by_role) > 0),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        changed_at timestamptz NOT NULL DEFAULT now(),
        CHECK (from_mode <> to_mode),
        -- Only core banking stores work before it times out, so only it has this mode.
        CHECK (service = 'core_banking' OR (from_mode <> 'timeout_after_commit' AND to_mode <> 'timeout_after_commit')),
        -- An administrator's change names who made it; a start-up reset names no one.
        CHECK (
          (source = 'tenant_admin' AND changed_by_user_id IS NOT NULL AND changed_by_role IS NOT NULL)
          OR (source = 'start_up' AND changed_by_user_id IS NULL AND changed_by_role IS NULL)
        )
      )`);
    await queryRunner.query(
      'CREATE INDEX simulated_service_mode_changes_tenant_changed_at ON simulated_service_mode_changes (tenant_id, changed_at DESC)',
    );
    await queryRunner.query(
      'CREATE INDEX simulated_service_mode_changes_service_changed_at ON simulated_service_mode_changes (service, changed_at DESC)',
    );
    await queryRunner.query(
      `CREATE TRIGGER simulated_service_mode_changes_immutable BEFORE UPDATE OR DELETE ON simulated_service_mode_changes
       FOR EACH ROW EXECUTE FUNCTION forbid_update_delete()`,
    );

    // The role is normally created by prepare-database first; this guard keeps a
    // lone migration run from failing, as in GrantAppRoleReadAccess.
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE_NAME}') THEN
          CREATE ROLE ${APP_ROLE_NAME} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
        END IF;
      END $$`);
    await queryRunner.query(`GRANT SELECT, INSERT ON simulated_service_mode_changes TO ${APP_ROLE_NAME}`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Dropping a table also drops its triggers, indexes and privileges.
    await queryRunner.query('DROP TABLE simulated_service_mode_changes');
  }
}
