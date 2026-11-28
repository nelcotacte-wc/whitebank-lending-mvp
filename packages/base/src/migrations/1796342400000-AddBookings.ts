import type { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_ROLE_NAME } from '../database/app-role';

/*
 * The lists below are copied, not imported, so this migration keeps meaning
 * what it meant on the day it was written even if the application code changes.
 */
const ATTEMPT_KINDS = ['book', 'disburse'];
const ATTEMPT_REQUEST_KINDS = ['check', 'booking_retry', 'payout_retry'];
const ATTEMPT_OUTCOMES = ['succeeded', 'unavailable', 'rejected', 'mismatch'];
const UNAVAILABLE_CAUSES = ['outage', 'timeout'];
/** The statuses a booking attempt can leave the case in (a failed attempt may make no move). */
const ATTEMPT_RESULTING_STATUSES = ['BOOKED', 'BOOKING_FAILED', 'DISBURSED'];
/** The requests that can find the payout already made by another request. */
const OUTCOME_REQUEST_KINDS = ['check', 'booking_retry'];
const REQUEST_OUTCOME_PAYOUTS = ['completed_by_another_request'];

const list = (values: readonly string[]): string => values.map((value) => `'${value}'`).join(', ');

/** Append-only tables: the row trigger refuses UPDATE and DELETE (forbid_update_delete, AIM-1). */
const APPEND_ONLY_TABLES = ['bookings', 'booking_checks', 'booking_request_outcomes', 'booking_attempts'];

/** Dropped children first. */
const TABLES_NEWEST_FIRST = ['booking_attempts', 'booking_request_outcomes', 'booking_checks', 'bookings'];

/**
 * AIM-7 and AIM-8: bookings, booking checks, booking request outcomes and
 * booking attempts (design D2). Never edit this file once committed; add a new
 * migration instead.
 *
 * Grants to the API login (APP_ROLE_NAME) are SELECT and INSERT on the four
 * tables and nothing more. It cannot update, delete or truncate any of them
 * (the row triggers do not fire on TRUNCATE, so withholding that privilege is
 * what protects them from the API login).
 *
 * The two guard triggers below bind every login, the owner included: they
 * refuse a row that breaks the maker-checker rule or the booking-before-payout
 * order, and no legitimate writer needs to store one. They are plain (not
 * SECURITY DEFINER) and read with plain SELECTs, so each table they read must
 * be SELECT-able by the API login; it is.
 *
 * Child tables point at `bookings (id, application_id, tenant_id)`, so a check,
 * an attempt or an outcome can only belong to the booking of its own
 * application and tenant.
 *
 * Messages name the rule and never include row values.
 */
export class AddBookings1796342400000 implements MigrationInterface {
  name = 'AddBookings1796342400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // One booking per application, for the case's own accepted offer. The key B
    // (booking_key) guards the core call, D (disbursement_key) the payout; both
    // are server keys, separate from the client's idempotency key.
    await queryRunner.query(`
      CREATE TABLE bookings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL UNIQUE REFERENCES applications(id),
        offer_id uuid NOT NULL UNIQUE REFERENCES offer_acceptances(offer_id),
        maker_id uuid NOT NULL REFERENCES staff_users(id),
        destination_account text NOT NULL CHECK (destination_account ~ '^[0-9]{10,16}$'),
        booking_key uuid NOT NULL UNIQUE,
        disbursement_key uuid NOT NULL UNIQUE,
        idempotency_key uuid NOT NULL,
        request_fingerprint text NOT NULL CHECK (length(request_fingerprint) > 0),
        resulting_version integer NOT NULL CHECK (resulting_version > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, idempotency_key),
        UNIQUE (id, application_id, tenant_id),
        CHECK (booking_key <> disbursement_key),
        FOREIGN KEY (offer_id, application_id, tenant_id) REFERENCES offers (id, application_id, tenant_id)
      )`);

    await queryRunner.query(`
      CREATE TABLE booking_checks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        booking_id uuid NOT NULL UNIQUE,
        application_id uuid NOT NULL,
        checker_id uuid NOT NULL REFERENCES staff_users(id),
        idempotency_key uuid NOT NULL,
        request_fingerprint text NOT NULL CHECK (length(request_fingerprint) > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, idempotency_key),
        FOREIGN KEY (booking_id, application_id, tenant_id) REFERENCES bookings (id, application_id, tenant_id)
      )`);

    // A request's own result, kept when the payout inside it found the case
    // already disbursed by another request (design D7), so a replay can rebuild
    // the original response without a payout attempt the request never recorded.
    await queryRunner.query(`
      CREATE TABLE booking_request_outcomes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        request_key uuid NOT NULL UNIQUE,
        request_kind text NOT NULL CHECK (request_kind IN (${list(OUTCOME_REQUEST_KINDS)})),
        booking_id uuid NOT NULL,
        application_id uuid NOT NULL,
        payout_outcome text NOT NULL CHECK (payout_outcome IN (${list(REQUEST_OUTCOME_PAYOUTS)})),
        resulting_status text NOT NULL CHECK (resulting_status = 'BOOKED'),
        resulting_version integer NOT NULL CHECK (resulting_version > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY (booking_id, application_id, tenant_id) REFERENCES bookings (id, application_id, tenant_id)
      )`);

    // One call to the core (book) or to the payout service (disburse). The
    // figures are copies of the core's, so every retry sends the identical request.
    await queryRunner.query(`
      CREATE TABLE booking_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        booking_id uuid NOT NULL,
        application_id uuid NOT NULL,
        sequence integer NOT NULL CHECK (sequence > 0),
        kind text NOT NULL CHECK (kind IN (${list(ATTEMPT_KINDS)})),
        triggered_by uuid NOT NULL REFERENCES staff_users(id),
        request_kind text NOT NULL CHECK (request_kind IN (${list(ATTEMPT_REQUEST_KINDS)})),
        request_key uuid NOT NULL,
        request_fingerprint text NOT NULL CHECK (length(request_fingerprint) > 0),
        outcome text NOT NULL CHECK (outcome IN (${list(ATTEMPT_OUTCOMES)})),
        unavailable_cause text CHECK (unavailable_cause IN (${list(UNAVAILABLE_CAUSES)})),
        rejection_code text CHECK (char_length(rejection_code) BETWEEN 1 AND 100),
        mismatch_fields text[] CHECK (
          cardinality(mismatch_fields) > 0 AND array_position(mismatch_fields, NULL) IS NULL
        ),
        loan_account_number text CHECK (char_length(loan_account_number) > 0),
        processing_fee numeric(15,2) CHECK (processing_fee >= 0),
        net_amount numeric(15,2) CHECK (net_amount > 0),
        disbursement_reference text CHECK (char_length(disbursement_reference) > 0),
        disbursed_amount numeric(15,2) CHECK (disbursed_amount > 0),
        resulting_status text NOT NULL CHECK (resulting_status IN (${list(ATTEMPT_RESULTING_STATUSES)})),
        resulting_version integer NOT NULL CHECK (resulting_version > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (booking_id, sequence),
        UNIQUE (request_key, kind),
        FOREIGN KEY (booking_id, application_id, tenant_id) REFERENCES bookings (id, application_id, tenant_id),
        -- The shape of each outcome: only the columns that outcome explains are set.
        CHECK (
          (
            outcome = 'succeeded'
            AND unavailable_cause IS NULL AND rejection_code IS NULL AND mismatch_fields IS NULL
            AND loan_account_number IS NOT NULL AND processing_fee IS NOT NULL AND net_amount IS NOT NULL
          )
          OR (
            outcome = 'unavailable'
            AND unavailable_cause IS NOT NULL AND rejection_code IS NULL AND mismatch_fields IS NULL
          )
          OR (
            outcome = 'rejected'
            AND unavailable_cause IS NULL AND rejection_code IS NOT NULL AND mismatch_fields IS NULL
          )
          OR (
            outcome = 'mismatch'
            AND unavailable_cause IS NULL AND rejection_code IS NULL AND mismatch_fields IS NOT NULL
          )
        ),
        -- A book attempt never carries a payout; a payout attempt carries one only
        -- when the payout service answered, and then both fields (success, or a
        -- paid payout that disagreed with the records).
        CHECK (
          (kind = 'book' AND disbursement_reference IS NULL AND disbursed_amount IS NULL)
          OR (
            kind = 'disburse'
            AND (disbursement_reference IS NULL) = (disbursed_amount IS NULL)
            AND (outcome IN ('succeeded', 'mismatch') OR disbursement_reference IS NULL)
            AND (outcome <> 'succeeded' OR disbursement_reference IS NOT NULL)
          )
        ),
        -- A success is the move it caused: a booked account, or a disbursed payout.
        CHECK (outcome <> 'succeeded' OR resulting_status = CASE kind WHEN 'book' THEN 'BOOKED' ELSE 'DISBURSED' END)
      )`);
    // One account per booking, and one payout per booking.
    await queryRunner.query(
      `CREATE UNIQUE INDEX booking_attempts_one_succeeded_book ON booking_attempts (booking_id) WHERE kind = 'book' AND outcome = 'succeeded'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX booking_attempts_one_succeeded_disburse ON booking_attempts (booking_id) WHERE kind = 'disburse' AND outcome = 'succeeded'`,
    );

    await queryRunner.query(`
      CREATE FUNCTION booking_checks_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        booked bookings%ROWTYPE;
      BEGIN
        SELECT * INTO booked FROM bookings WHERE id = NEW.booking_id;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'a booking check must name an existing booking'
            USING ERRCODE = 'foreign_key_violation';
        END IF;
        IF NEW.checker_id = booked.maker_id THEN
          RAISE EXCEPTION 'the maker of a booking cannot check it'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER booking_checks_guard_insert BEFORE INSERT ON booking_checks
      FOR EACH ROW EXECUTE FUNCTION booking_checks_guard_insert()`);

    await queryRunner.query(`
      CREATE FUNCTION booking_attempts_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.kind = 'disburse' AND NOT EXISTS (
          SELECT 1 FROM booking_attempts booked
          WHERE booked.booking_id = NEW.booking_id
            AND booked.kind = 'book'
            AND booked.outcome = 'succeeded'
            AND booked.sequence < NEW.sequence
        ) THEN
          RAISE EXCEPTION 'a payout attempt must follow a successful book attempt of the same booking'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER booking_attempts_guard_insert BEFORE INSERT ON booking_attempts
      FOR EACH ROW EXECUTE FUNCTION booking_attempts_guard_insert()`);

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
    await queryRunner.query(`GRANT SELECT, INSERT ON ${APPEND_ONLY_TABLES.join(', ')} TO ${APP_ROLE_NAME}`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Dropping a table also drops its triggers, indexes and privileges.
    for (const table of TABLES_NEWEST_FIRST) {
      await queryRunner.query(`DROP TABLE ${table}`);
    }
    await queryRunner.query('DROP FUNCTION booking_attempts_guard_insert()');
    await queryRunner.query('DROP FUNCTION booking_checks_guard_insert()');
  }
}
