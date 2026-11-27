import type { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_ROLE_NAME } from '../database/app-role';

/**
 * Write guards on `applications` for the API login (design D3, security
 * review). The column-level UPDATE grant already stops the API rewriting an
 * amount or a key; these triggers stop it from inserting a case that skipped
 * the lifecycle, or moving a version backwards or by more than one:
 *
 * - INSERT: only `status = 'DRAFT'` and `version = 1`. A case reaches every
 *   later status through a recorded transition.
 * - UPDATE: only `version = OLD.version + 1`, so every change bumps the version
 *   by exactly one and a stale writer cannot overwrite a newer row.
 *
 * Who is bound: the guards apply only when `current_user` is the API login
 * (APP_ROLE_NAME). The owner (migrations, seed, test set-up, a future
 * back-fill) is not bound, because it legitimately inserts cases at any status
 * and the owner is never reachable from a request. The API login is the
 * principal the guards exist for. The transition table itself stays in code.
 *
 * The messages name the rule and never include row values.
 * Never edit this file once committed; add a new migration instead.
 */
export class ApplicationsWriteGuards1795996800000 implements MigrationInterface {
  name = 'ApplicationsWriteGuards1795996800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE FUNCTION applications_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF current_user = '${APP_ROLE_NAME}' AND (NEW.status <> 'DRAFT' OR NEW.version <> 1) THEN
          RAISE EXCEPTION 'applications can only be inserted as DRAFT at version 1'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER applications_guard_insert BEFORE INSERT ON applications
      FOR EACH ROW EXECUTE FUNCTION applications_guard_insert()`);

    await queryRunner.query(`
      CREATE FUNCTION applications_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF current_user = '${APP_ROLE_NAME}' AND NEW.version <> OLD.version + 1 THEN
          RAISE EXCEPTION 'an application update must raise the version by exactly one'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER applications_guard_update BEFORE UPDATE ON applications
      FOR EACH ROW EXECUTE FUNCTION applications_guard_update()`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER applications_guard_update ON applications');
    await queryRunner.query('DROP FUNCTION applications_guard_update()');
    await queryRunner.query('DROP TRIGGER applications_guard_insert ON applications');
    await queryRunner.query('DROP FUNCTION applications_guard_insert()');
  }
}
