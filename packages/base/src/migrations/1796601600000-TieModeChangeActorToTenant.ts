import type { MigrationInterface, QueryRunner } from 'typeorm';

const CHANGES_TABLE = 'simulated_service_mode_changes';
const SINGLE_COLUMN_FK = `${CHANGES_TABLE}_changed_by_user_id_fkey`;
const COMPOSITE_FK = `${CHANGES_TABLE}_changed_by_user_id_tenant_id_fkey`;
const STAFF_ID_TENANT_KEY = 'staff_users_id_tenant_key';

/**
 * AIM-9 (design D11): the database refuses a mode-change entry whose administrator belongs to another tenant.
 * Never edit this file once committed; add a new migration instead.
 *
 * A composite foreign key needs a unique key on the referenced columns, so `staff_users` gets
 * `UNIQUE (id, tenant_id)` (the way `loan_accounts_id_tenant_key` serves its children). The entry's single-column
 * key on `changed_by_user_id` is replaced by `(changed_by_user_id, tenant_id) REFERENCES staff_users (id, tenant_id)`.
 * Under MATCH SIMPLE (the default) a start-up entry, whose user is empty, is not checked; its other check already
 * requires both user columns to be empty.
 */
export class TieModeChangeActorToTenant1796601600000 implements MigrationInterface {
  name = 'TieModeChangeActorToTenant1796601600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE staff_users ADD CONSTRAINT ${STAFF_ID_TENANT_KEY} UNIQUE (id, tenant_id)`);
    await dropActorForeignKeys(queryRunner);
    await queryRunner.query(
      `ALTER TABLE ${CHANGES_TABLE} ADD CONSTRAINT ${COMPOSITE_FK}
         FOREIGN KEY (changed_by_user_id, tenant_id) REFERENCES staff_users (id, tenant_id)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await dropActorForeignKeys(queryRunner);
    await queryRunner.query(
      `ALTER TABLE ${CHANGES_TABLE} ADD CONSTRAINT ${SINGLE_COLUMN_FK} FOREIGN KEY (changed_by_user_id) REFERENCES staff_users (id)`,
    );
    await queryRunner.query(`ALTER TABLE staff_users DROP CONSTRAINT ${STAFF_ID_TENANT_KEY}`);
  }
}

/** Drops every foreign key from the table to `staff_users`, whatever it is named, so up and down start from the same place. */
async function dropActorForeignKeys(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`
    DO $$
    DECLARE fk record;
    BEGIN
      FOR fk IN
        SELECT conname FROM pg_constraint
         WHERE conrelid = '${CHANGES_TABLE}'::regclass AND contype = 'f' AND confrelid = 'staff_users'::regclass
      LOOP
        EXECUTE format('ALTER TABLE ${CHANGES_TABLE} DROP CONSTRAINT %I', fk.conname);
      END LOOP;
    END $$`);
}
