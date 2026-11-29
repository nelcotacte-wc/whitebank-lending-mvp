import type { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'decision_records';
const ONE_AUTOMATED_INDEX = 'decision_records_one_automated_idx';
const APPLICATION_KEY = 'decision_records_application_id_key';
const SEQUENCE_KEY = 'decision_records_application_id_sequence_key';
const SUPERSEDES_KEY = 'decision_records_supersedes_id_key';
const IDEMPOTENCY_KEY = 'decision_records_tenant_id_idempotency_key_key';
const SHAPE_CHECK = 'decision_records_kind_shape_check';
const REQUESTER_INDEX = 'decision_records_requested_by_user_id_idx';
const NEW_COLUMNS = [
  'kind',
  'sequence',
  'supersedes_id',
  'rechecked_service',
  'requested_by_user_id',
  'requested_by_role',
  'idempotency_key',
  'request_fingerprint',
];

/** The decision-record read both slice 3 guards started with. */
const ONE_RECORD_SELECT = 'SELECT * INTO decided FROM decision_records WHERE application_id = NEW.application_id;';
/** The current decision is the newest record. */
const NEWEST_RECORD_SELECT = `SELECT * INTO decided FROM decision_records
          WHERE application_id = NEW.application_id
          ORDER BY sequence DESC LIMIT 1;`;

/**
 * AIM-27 (design D1 to D3): a case's decision records become a line. The first is the automated decision; each
 * re-check of a service that was unavailable appends one more. Never edit this file once committed; add a new
 * migration instead.
 *
 * Existing rows take the defaults (automated, sequence 1), so nothing stored changes. `decision_records` stays
 * append-only (the `forbid_update_delete` trigger and the API login's SELECT and INSERT grants already cover the new
 * rows); no grant is added or widened.
 *
 * `decision_records_guard_recheck` binds every login, the owner included. It is a plain trigger (not SECURITY
 * DEFINER) reading with plain SELECTs, like the slice 3 guards, so every table it reads is SELECT-able by the API
 * login. The requester is a plain foreign key to `staff_users`, and the trigger refuses a requester who is not an
 * active staff user of the row's tenant with the recorded role, and an application of another tenant. (A composite
 * key on `staff_users (id, tenant_id)` would make TieModeChangeActorToTenant1796601600000 impossible to revert on
 * its own, because that migration's `down` drops the unique key the composite key needs.)
 * Messages name the rule and never include row values.
 *
 * The two slice 3 functions are replaced here with the bodies of AddReviewOffersAndAcceptances1796169600000 and
 * one change each, so that file stays as it was: they read the newest decision record, and an offer on recommended
 * terms also needs that record to be an automated decision. `down` puts the slice 3 bodies back.
 */
export class AddDecisionRechecks1796688000000 implements MigrationInterface {
  name = 'AddDecisionRechecks1796688000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE ${TABLE}
        ADD COLUMN kind text NOT NULL DEFAULT 'automated' CHECK (kind IN ('automated', 'recheck')),
        ADD COLUMN sequence integer NOT NULL DEFAULT 1 CHECK (sequence > 0),
        ADD COLUMN supersedes_id uuid REFERENCES ${TABLE}(id),
        ADD COLUMN rechecked_service text CHECK (rechecked_service IN ('credit_bureau', 'kyc_aml')),
        ADD COLUMN requested_by_user_id uuid REFERENCES staff_users(id),
        ADD COLUMN requested_by_role text,
        ADD COLUMN idempotency_key uuid,
        ADD COLUMN request_fingerprint text CHECK (length(request_fingerprint) > 0)`);

    await queryRunner.query(`ALTER TABLE ${TABLE} DROP CONSTRAINT ${APPLICATION_KEY}`);
    await queryRunner.query(`ALTER TABLE ${TABLE} ADD CONSTRAINT ${SEQUENCE_KEY} UNIQUE (application_id, sequence)`);
    await queryRunner.query(`ALTER TABLE ${TABLE} ADD CONSTRAINT ${SUPERSEDES_KEY} UNIQUE (supersedes_id)`);
    await queryRunner.query(`ALTER TABLE ${TABLE} ADD CONSTRAINT ${IDEMPOTENCY_KEY} UNIQUE (tenant_id, idempotency_key)`);
    await queryRunner.query(`CREATE UNIQUE INDEX ${ONE_AUTOMATED_INDEX} ON ${TABLE} (application_id) WHERE kind = 'automated'`);
    await queryRunner.query(`
      ALTER TABLE ${TABLE} ADD CONSTRAINT ${SHAPE_CHECK} CHECK (
        (
          kind = 'automated'
          AND sequence = 1
          AND supersedes_id IS NULL AND rechecked_service IS NULL
          AND requested_by_user_id IS NULL AND requested_by_role IS NULL
          AND idempotency_key IS NULL AND request_fingerprint IS NULL
        )
        OR (
          kind = 'recheck'
          AND sequence > 1
          AND supersedes_id IS NOT NULL AND rechecked_service IS NOT NULL
          AND requested_by_user_id IS NOT NULL AND requested_by_role = 'loan_officer'
          AND idempotency_key IS NOT NULL AND request_fingerprint IS NOT NULL
        )
      )`);

    await queryRunner.query(`
      CREATE FUNCTION decision_records_guard_recheck() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        prior decision_records%ROWTYPE;
        pinned applications%ROWTYPE;
        rechecked_key text;
        other_key text;
      BEGIN
        SELECT * INTO prior FROM decision_records WHERE id = NEW.supersedes_id;
        IF NOT FOUND OR prior.application_id <> NEW.application_id OR prior.tenant_id <> NEW.tenant_id THEN
          RAISE EXCEPTION 'a re-check must follow a decision record of the same application'
            USING ERRCODE = 'check_violation';
        END IF;
        IF prior.sequence <> NEW.sequence - 1 THEN
          RAISE EXCEPTION 'a re-check must be the next record after the one it re-checks'
            USING ERRCODE = 'check_violation';
        END IF;
        IF EXISTS (
          SELECT 1 FROM decision_records newer
          WHERE newer.application_id = NEW.application_id AND newer.sequence > prior.sequence
        ) THEN
          RAISE EXCEPTION 'a re-check must follow the newest decision record of the application'
            USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.loan_product_id <> prior.loan_product_id
          OR NEW.rule_set_id <> prior.rule_set_id
          OR NEW.scorecard_id <> prior.scorecard_id
          OR NEW.engine_version <> prior.engine_version
          OR NEW.inputs IS DISTINCT FROM prior.inputs
        THEN
          RAISE EXCEPTION 'a re-check must carry the product, rule set, scorecard, engine version and inputs of the record it re-checks'
            USING ERRCODE = 'check_violation';
        END IF;

        rechecked_key := CASE NEW.rechecked_service WHEN 'credit_bureau' THEN 'creditBureau' ELSE 'kycAml' END;
        other_key := CASE NEW.rechecked_service WHEN 'credit_bureau' THEN 'kycAml' ELSE 'creditBureau' END;
        IF (prior.service_results -> rechecked_key ->> 'status') IS DISTINCT FROM 'unavailable' THEN
          RAISE EXCEPTION 'a re-check must be of a service the record it re-checks had as unavailable'
            USING ERRCODE = 'check_violation';
        END IF;
        IF (NEW.service_results -> rechecked_key ->> 'status') IS DISTINCT FROM 'available' THEN
          RAISE EXCEPTION 'a re-check must carry an available result for the re-checked service'
            USING ERRCODE = 'check_violation';
        END IF;
        IF (NEW.service_results -> other_key) IS DISTINCT FROM (prior.service_results -> other_key) THEN
          RAISE EXCEPTION 'a re-check must carry the other service''s result of the record it re-checks'
            USING ERRCODE = 'check_violation';
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM staff_users
          WHERE id = NEW.requested_by_user_id
            AND tenant_id = NEW.tenant_id
            AND role = NEW.requested_by_role
            AND is_active
        ) THEN
          RAISE EXCEPTION 'a re-check must be requested by an active staff user of the same tenant, with the role recorded'
            USING ERRCODE = 'check_violation';
        END IF;

        SELECT * INTO pinned FROM applications WHERE id = NEW.application_id;
        IF NOT FOUND OR pinned.tenant_id <> NEW.tenant_id THEN
          RAISE EXCEPTION 'a re-check must belong to an application of the same tenant'
            USING ERRCODE = 'check_violation';
        END IF;
        IF pinned.status <> 'REFERRED' THEN
          RAISE EXCEPTION 'a re-check is only for a case that is referred'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER decision_records_guard_recheck BEFORE INSERT ON ${TABLE}
      FOR EACH ROW WHEN (NEW.kind = 'recheck') EXECUTE FUNCTION decision_records_guard_recheck()`);

    await queryRunner.query(`CREATE INDEX ${REQUESTER_INDEX} ON ${TABLE} (requested_by_user_id)`);

    await queryRunner.query(approvalDecisionsGuard(NEWEST_RECORD_SELECT, DECLINE_ONLY_GUARD));
    await queryRunner.query(offersGuard(NEWEST_RECORD_SELECT, `decided.outcome <> 'AUTO_APPROVED'\n            OR decided.kind <> 'automated'`));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // The rows are append-only, so they cannot be deleted here; refuse rather than leave a half-reverted schema.
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM ${TABLE} WHERE kind <> 'automated') THEN
          RAISE EXCEPTION 'cannot revert AddDecisionRechecks: re-check decision records exist and decision records cannot be deleted'
            USING ERRCODE = 'check_violation';
        END IF;
      END $$`);

    await queryRunner.query(approvalDecisionsGuard(ONE_RECORD_SELECT, ''));
    await queryRunner.query(offersGuard(ONE_RECORD_SELECT, `decided.outcome <> 'AUTO_APPROVED'`));

    await queryRunner.query(`DROP INDEX ${REQUESTER_INDEX}`);
    await queryRunner.query(`DROP TRIGGER decision_records_guard_recheck ON ${TABLE}`);
    await queryRunner.query('DROP FUNCTION decision_records_guard_recheck()');
    await queryRunner.query(`ALTER TABLE ${TABLE} DROP CONSTRAINT ${SHAPE_CHECK}`);
    await queryRunner.query(`DROP INDEX ${ONE_AUTOMATED_INDEX}`);
    await queryRunner.query(`ALTER TABLE ${TABLE} DROP CONSTRAINT ${IDEMPOTENCY_KEY}`);
    await queryRunner.query(`ALTER TABLE ${TABLE} DROP CONSTRAINT ${SUPERSEDES_KEY}`);
    await queryRunner.query(`ALTER TABLE ${TABLE} DROP CONSTRAINT ${SEQUENCE_KEY}`);
    // Dropping a column also drops the CHECK constraints written on it.
    await queryRunner.query(`ALTER TABLE ${TABLE} ${NEW_COLUMNS.map((column) => `DROP COLUMN ${column}`).join(', ')}`);
    await queryRunner.query(`ALTER TABLE ${TABLE} ADD CONSTRAINT ${APPLICATION_KEY} UNIQUE (application_id)`);
  }
}

/**
 * Decline-only, in the database too (Q2): an approval is refused when the current decision is a decline. Only a
 * re-check can leave a REFERRED case with this outcome, and the service refuses to recommend an approval then.
 */
const DECLINE_ONLY_GUARD = `
          IF FOUND AND decided.outcome = 'AUTO_DECLINED' THEN
            RAISE EXCEPTION 'an approval is not allowed when the current decision record is a decline'
              USING ERRCODE = 'check_violation';
          END IF;`;

/**
 * The body of AddReviewOffersAndAcceptances1796169600000, with only the decision-record read changed and,
 * in `up`, the decline-only check after it (`declineGuard` is empty in `down`, which restores the original).
 */
function approvalDecisionsGuard(decisionSelect: string, declineGuard: string): string {
  return `
      CREATE OR REPLACE FUNCTION approval_decisions_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        rec recommendations%ROWTYPE;
        decided decision_records%ROWTYPE;
        authority approval_authorities%ROWTYPE;
      BEGIN
        SELECT * INTO rec FROM recommendations WHERE id = NEW.recommendation_id;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'an approver decision must name an existing recommendation'
            USING ERRCODE = 'foreign_key_violation';
        END IF;
        IF rec.application_id <> NEW.application_id OR rec.tenant_id <> NEW.tenant_id THEN
          RAISE EXCEPTION 'an approver decision must name a recommendation of the same application'
            USING ERRCODE = 'check_violation';
        END IF;
        -- Newest means the highest sequence for the application (UNIQUE (application_id, sequence)).
        IF EXISTS (
          SELECT 1 FROM recommendations newer
          WHERE newer.application_id = NEW.application_id AND newer.sequence > rec.sequence
        ) THEN
          RAISE EXCEPTION 'an approver decision must name the newest recommendation'
            USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.approver_id = rec.recommender_id THEN
          RAISE EXCEPTION 'the recommender cannot decide their own recommendation'
            USING ERRCODE = 'check_violation';
        END IF;

        IF NEW.decision = 'approve' THEN
          ${decisionSelect}${declineGuard}
          IF NOT FOUND OR decided.grade IS DISTINCT FROM NEW.grade OR decided.grade IS NULL THEN
            RAISE EXCEPTION 'an approval must carry the grade of the decision record'
              USING ERRCODE = 'check_violation';
          END IF;

          -- A plain SELECT: no row lock (it would need UPDATE privilege) and no SECURITY DEFINER.
          SELECT * INTO authority FROM approval_authorities WHERE staff_user_id = NEW.approver_id;
          IF NOT FOUND
            OR authority.id IS DISTINCT FROM NEW.authority_id
            OR authority.max_amount IS DISTINCT FROM NEW.authority_max_amount
            OR NEW.authority_grades IS NULL
            OR NOT (authority.grades <@ NEW.authority_grades AND NEW.authority_grades <@ authority.grades)
          THEN
            RAISE EXCEPTION 'an approval must carry the approver''s own authority as it is on record'
              USING ERRCODE = 'check_violation';
          END IF;

          IF rec.amount IS DISTINCT FROM NEW.amount OR rec.tenor_months IS DISTINCT FROM NEW.tenor_months THEN
            RAISE EXCEPTION 'an approval must carry the terms of the recommendation'
              USING ERRCODE = 'check_violation';
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$`;
}

/** The body of AddReviewOffersAndAcceptances1796169600000, with only the decision-record read and the recommended-terms outcome condition changed. */
function offersGuard(decisionSelect: string, outcomeCondition: string): string {
  return `
      CREATE OR REPLACE FUNCTION offers_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        pinned applications%ROWTYPE;
        decided decision_records%ROWTYPE;
        approved approval_decisions%ROWTYPE;
        grade_rate numeric(7,4);
        fee_rate numeric(7,4);
      BEGIN
        SELECT * INTO pinned FROM applications WHERE id = NEW.application_id;
        IF NOT FOUND OR pinned.tenant_id <> NEW.tenant_id THEN
          RAISE EXCEPTION 'an offer must belong to an application of the same tenant'
            USING ERRCODE = 'check_violation';
        END IF;
        ${decisionSelect}
        IF NOT FOUND OR decided.grade IS DISTINCT FROM NEW.grade OR decided.grade IS NULL THEN
          RAISE EXCEPTION 'an offer must carry the grade of the decision record'
            USING ERRCODE = 'check_violation';
        END IF;

        IF NEW.basis = 'approved_terms' THEN
          SELECT * INTO approved FROM approval_decisions
            WHERE id = NEW.approval_decision_id AND application_id = NEW.application_id AND decision = 'approve';
          IF NOT FOUND OR approved.amount IS DISTINCT FROM NEW.amount OR approved.tenor_months IS DISTINCT FROM NEW.tenor_months THEN
            RAISE EXCEPTION 'an offer on approved terms must equal the application''s approval'
              USING ERRCODE = 'check_violation';
          END IF;
        ELSE
          IF ${outcomeCondition}
            OR (decided.evaluation -> 'recommendedTerms' ->> 'amount') IS NULL
            OR (decided.evaluation -> 'recommendedTerms' ->> 'amount')::numeric IS DISTINCT FROM NEW.amount
            OR (decided.evaluation -> 'recommendedTerms' ->> 'tenorMonths')::integer IS DISTINCT FROM NEW.tenor_months
          THEN
            RAISE EXCEPTION 'an offer on recommended terms must equal the terms of an auto-approved decision'
              USING ERRCODE = 'check_violation';
          END IF;
        END IF;

        SELECT monthly_add_on_rate INTO grade_rate FROM loan_product_grade_rates
          WHERE loan_product_id = pinned.loan_product_id AND grade = NEW.grade;
        IF NOT FOUND OR grade_rate IS DISTINCT FROM NEW.monthly_add_on_rate THEN
          RAISE EXCEPTION 'an offer must carry the pinned product''s monthly rate for its grade'
            USING ERRCODE = 'check_violation';
        END IF;
        SELECT processing_fee_rate INTO fee_rate FROM loan_products WHERE id = pinned.loan_product_id;
        IF NOT FOUND OR fee_rate IS DISTINCT FROM NEW.processing_fee_rate THEN
          RAISE EXCEPTION 'an offer must carry the pinned product''s processing fee rate'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$`;
}
