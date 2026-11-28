import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * AIM-7 and AIM-8 follow-up (code-review finding): a client's request key is unique per tenant, as the
 * idempotency keys of every other table are, not across all tenants. AddBookings made
 * `booking_attempts UNIQUE (request_key, kind)` and `booking_request_outcomes UNIQUE (request_key)` global,
 * so one tenant's key could refuse, or be replayed against, another tenant's request. Both become
 * tenant-scoped, and the attempts get an index for the case read, which filters by tenant and application.
 *
 * Never edit this file once committed; add a new migration instead.
 *
 * The `down` restores the global uniques, so it fails if two tenants have by then stored one request key.
 */
export class ScopeBookingRequestKeysByTenant1796428800000 implements MigrationInterface {
  name = 'ScopeBookingRequestKeysByTenant1796428800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE booking_attempts DROP CONSTRAINT booking_attempts_request_key_kind_key');
    await queryRunner.query(
      'ALTER TABLE booking_attempts ADD CONSTRAINT booking_attempts_tenant_id_request_key_kind_key UNIQUE (tenant_id, request_key, kind)',
    );
    await queryRunner.query('ALTER TABLE booking_request_outcomes DROP CONSTRAINT booking_request_outcomes_request_key_key');
    await queryRunner.query(
      'ALTER TABLE booking_request_outcomes ADD CONSTRAINT booking_request_outcomes_tenant_id_request_key_key UNIQUE (tenant_id, request_key)',
    );
    await queryRunner.query('CREATE INDEX booking_attempts_tenant_application_idx ON booking_attempts (tenant_id, application_id)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX booking_attempts_tenant_application_idx');
    await queryRunner.query('ALTER TABLE booking_request_outcomes DROP CONSTRAINT booking_request_outcomes_tenant_id_request_key_key');
    await queryRunner.query('ALTER TABLE booking_request_outcomes ADD CONSTRAINT booking_request_outcomes_request_key_key UNIQUE (request_key)');
    await queryRunner.query('ALTER TABLE booking_attempts DROP CONSTRAINT booking_attempts_tenant_id_request_key_kind_key');
    await queryRunner.query('ALTER TABLE booking_attempts ADD CONSTRAINT booking_attempts_request_key_kind_key UNIQUE (request_key, kind)');
  }
}
