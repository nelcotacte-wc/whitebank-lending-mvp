import type { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_ROLE_NAME } from '../database/app-role';

const TABLES = [
  'tenants',
  'staff_users',
  'approval_authorities',
  'applicants',
  'loan_products',
  'loan_product_grade_rates',
  'rule_sets',
];

/**
 * The API connects as `whitebank_app` (APP_ROLE_NAME), which owns nothing (design D13). In AIM-1
 * it reads these tables only; it has no INSERT, UPDATE, DELETE or TRUNCATE, so
 * it cannot change a published product or rule set version even by mistake.
 * Every later migration grants what its own feature needs.
 *
 * `prepare-database` normally creates the login first (ensureAppRole). The
 * guard below creates it without a password when this runs alone, so the grant
 * cannot fail; ensureAppRole then gives it LOGIN and the password.
 */
export class GrantAppRoleReadAccess1795824000000 implements MigrationInterface {
  name = 'GrantAppRoleReadAccess1795824000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE_NAME}') THEN
          CREATE ROLE ${APP_ROLE_NAME} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
        END IF;
      END $$`);
    await queryRunner.query(`GRANT SELECT ON ${TABLES.join(', ')} TO ${APP_ROLE_NAME}`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE_NAME}') THEN
          REVOKE SELECT ON ${TABLES.join(', ')} FROM ${APP_ROLE_NAME};
        END IF;
      END $$`);
  }
}
