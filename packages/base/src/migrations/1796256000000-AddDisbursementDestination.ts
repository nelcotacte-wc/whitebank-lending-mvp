import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * AIM-8: the destination account on a simulated disbursement (design D10).
 *
 * The column is nullable and the rule is a CHECK added NOT VALID, not NOT NULL
 * DEFAULT: a default would invent a destination for rows made before this
 * migration. NOT VALID enforces the check on every new row and leaves the
 * existing append-only rows untouched, so nothing is rewritten and the
 * immutability trigger has nothing to refuse. The destination is a synthetic
 * account number of 10 to 16 digits.
 *
 * Never edit this file once committed; add a new migration instead.
 */
export class AddDisbursementDestination1796256000000 implements MigrationInterface {
  name = 'AddDisbursementDestination1796256000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE core_sim.disbursements ADD COLUMN destination_account text`);
    await queryRunner.query(`
      ALTER TABLE core_sim.disbursements
        ADD CONSTRAINT disbursements_destination_account_check
        CHECK (destination_account IS NOT NULL AND destination_account ~ '^[0-9]{10,16}$') NOT VALID`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE core_sim.disbursements DROP CONSTRAINT disbursements_destination_account_check`);
    await queryRunner.query(`ALTER TABLE core_sim.disbursements DROP COLUMN destination_account`);
  }
}
