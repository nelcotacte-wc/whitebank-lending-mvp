import type { MigrationInterface, QueryRunner } from 'typeorm';
import { APP_ROLE_NAME } from '../database/app-role';

/*
 * The lists below are copied, not imported, so this migration keeps meaning
 * what it meant on the day it was written even if the application code changes.
 */
const REVIEW_REASON_CODES = ['RVW_AFFORDABILITY', 'RVW_CREDIT_HISTORY', 'RVW_INCOME_EVIDENCE', 'RVW_POLICY', 'RVW_OTHER'];

const list = (values: readonly string[]): string => values.map((value) => `'${value}'`).join(', ');

/** Append-only tables: the row trigger refuses UPDATE and DELETE (forbid_update_delete, AIM-1). */
const APPEND_ONLY_TABLES = ['recommendations', 'approval_decisions', 'offers', 'offer_acceptances'];

/** Dropped children first. */
const TABLES_NEWEST_FIRST = ['offer_acceptances', 'offers', 'approval_decisions', 'recommendations'];

/**
 * AIM-4, AIM-5 and AIM-6: recommendations, approver decisions, offers and
 * offer acceptances (design D8). Never edit this file once committed; add a
 * new migration instead.
 *
 * Grants to the API login (APP_ROLE_NAME) are SELECT and INSERT on the four
 * tables and nothing more. It cannot update, delete or truncate any of them
 * (the row triggers do not fire on TRUNCATE, so withholding that privilege is
 * what protects them from the API login), and it gets no grant on
 * `approval_authorities` beyond the SELECT it already has.
 *
 * The two guard triggers below bind every login, the owner included: they
 * refuse a row that breaks a money or maker-checker rule, and no legitimate
 * writer needs to store one. They are plain (not SECURITY DEFINER) and read
 * with plain SELECTs, so each table they read must be SELECT-able by the API
 * login; `approval_authorities` is read without a row lock, because a lock
 * needs UPDATE privilege and authorities change only by migration.
 *
 * Messages name the rule and never include row values.
 */
export class AddReviewOffersAndAcceptances1796169600000 implements MigrationInterface {
  name = 'AddReviewOffersAndAcceptances1796169600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE recommendations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL REFERENCES applications(id),
        sequence integer NOT NULL CHECK (sequence > 0),
        recommender_id uuid NOT NULL REFERENCES staff_users(id),
        decision text NOT NULL CHECK (decision IN ('approve', 'counter_offer', 'decline')),
        amount numeric(15,2) CHECK (amount > 0),
        tenor_months integer CHECK (tenor_months > 0),
        matches_automated boolean NOT NULL,
        reason_code text CHECK (reason_code IN (${list(REVIEW_REASON_CODES)})),
        note text CHECK (char_length(note) BETWEEN 1 AND 1000),
        idempotency_key uuid NOT NULL,
        request_fingerprint text NOT NULL CHECK (length(request_fingerprint) > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (application_id, sequence),
        UNIQUE (tenant_id, idempotency_key),
        CHECK (
          (decision = 'decline' AND amount IS NULL AND tenor_months IS NULL)
          OR (decision <> 'decline' AND amount IS NOT NULL AND tenor_months IS NOT NULL)
        ),
        CHECK (NOT matches_automated OR decision = 'approve'),
        CHECK (matches_automated OR (reason_code IS NOT NULL AND note IS NOT NULL))
      )`);

    await queryRunner.query(`
      CREATE TABLE approval_decisions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL REFERENCES applications(id),
        recommendation_id uuid NOT NULL REFERENCES recommendations(id),
        approver_id uuid NOT NULL REFERENCES staff_users(id),
        decision text NOT NULL CHECK (decision IN ('approve', 'decline', 'return')),
        amount numeric(15,2) CHECK (amount > 0),
        tenor_months integer CHECK (tenor_months > 0),
        grade text CHECK (grade IN ('A', 'B', 'C', 'D', 'E')),
        authority_id uuid REFERENCES approval_authorities(id),
        authority_max_amount numeric(15,2) CHECK (authority_max_amount > 0),
        authority_grades text[] CHECK (
          cardinality(authority_grades) > 0 AND authority_grades <@ ARRAY['A', 'B', 'C', 'D', 'E']::text[]
        ),
        reason_code text CHECK (reason_code IN (${list(REVIEW_REASON_CODES)})),
        note text CHECK (char_length(note) BETWEEN 1 AND 1000),
        idempotency_key uuid NOT NULL,
        request_fingerprint text NOT NULL CHECK (length(request_fingerprint) > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, idempotency_key),
        CHECK (
          (
            decision = 'approve'
            AND amount IS NOT NULL AND tenor_months IS NOT NULL AND grade IS NOT NULL
            AND authority_id IS NOT NULL AND authority_max_amount IS NOT NULL AND authority_grades IS NOT NULL
            AND amount <= authority_max_amount
            AND grade = ANY (authority_grades)
          )
          OR (
            decision <> 'approve'
            AND amount IS NULL AND tenor_months IS NULL AND grade IS NULL
            AND authority_id IS NULL AND authority_max_amount IS NULL AND authority_grades IS NULL
          )
        ),
        CHECK (decision <> 'decline' OR (reason_code IS NOT NULL AND note IS NOT NULL)),
        CHECK (decision <> 'return' OR note IS NOT NULL)
      )`);
    await queryRunner.query(`CREATE INDEX approval_decisions_application_id_idx ON approval_decisions (application_id)`);

    await queryRunner.query(`
      CREATE TABLE offers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL UNIQUE REFERENCES applications(id),
        basis text NOT NULL CHECK (basis IN ('recommended_terms', 'approved_terms')),
        approval_decision_id uuid REFERENCES approval_decisions(id),
        amount numeric(15,2) NOT NULL CHECK (amount > 0),
        tenor_months integer NOT NULL CHECK (tenor_months > 0),
        grade text NOT NULL CHECK (grade IN ('A', 'B', 'C', 'D', 'E')),
        monthly_add_on_rate numeric(7,4) NOT NULL CHECK (monthly_add_on_rate > 0),
        processing_fee_rate numeric(7,4) NOT NULL CHECK (processing_fee_rate >= 0 AND processing_fee_rate < 100),
        interest numeric(15,2) NOT NULL CHECK (interest >= 0),
        total_of_payments numeric(15,2) NOT NULL CHECK (total_of_payments > 0),
        processing_fee numeric(15,2) NOT NULL CHECK (processing_fee >= 0),
        regular_instalment numeric(15,2) NOT NULL CHECK (regular_instalment > 0),
        final_instalment numeric(15,2) NOT NULL CHECK (final_instalment > 0),
        instalment_count integer NOT NULL,
        value_date date NOT NULL,
        maturity_date date NOT NULL,
        schedule jsonb NOT NULL CHECK (jsonb_typeof(schedule) = 'array'),
        quote_provider text NOT NULL CHECK (length(quote_provider) > 0),
        quote_reference text NOT NULL CHECK (quote_reference LIKE 'SIM-QT-%'),
        simulated boolean NOT NULL CHECK (simulated),
        prepared_by uuid NOT NULL REFERENCES staff_users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (id, application_id, tenant_id),
        CHECK (instalment_count = tenor_months),
        CHECK (total_of_payments = amount + interest),
        CHECK (jsonb_array_length(schedule) = instalment_count),
        CHECK (maturity_date >= value_date),
        CHECK (
          (basis = 'approved_terms' AND approval_decision_id IS NOT NULL)
          OR (basis = 'recommended_terms' AND approval_decision_id IS NULL)
        )
      )`);

    await queryRunner.query(`
      CREATE TABLE offer_acceptances (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id),
        application_id uuid NOT NULL UNIQUE REFERENCES applications(id),
        offer_id uuid NOT NULL UNIQUE,
        document_reference uuid NOT NULL,
        document_fingerprint text NOT NULL CHECK (length(document_fingerprint) > 0),
        recorded_by uuid NOT NULL REFERENCES staff_users(id),
        borrower_accepted boolean NOT NULL CHECK (borrower_accepted),
        signature_reference text NOT NULL CHECK (signature_reference LIKE 'SIM-ES-%'),
        signature_provider text NOT NULL CHECK (length(signature_provider) > 0),
        signed_at timestamptz NOT NULL,
        simulated boolean NOT NULL CHECK (simulated),
        idempotency_key uuid NOT NULL,
        request_fingerprint text NOT NULL CHECK (length(request_fingerprint) > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, idempotency_key),
        CHECK (document_reference = offer_id),
        FOREIGN KEY (offer_id, application_id, tenant_id) REFERENCES offers (id, application_id, tenant_id)
      )`);

    await queryRunner.query(`
      CREATE FUNCTION approval_decisions_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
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
          SELECT * INTO decided FROM decision_records WHERE application_id = NEW.application_id;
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
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER approval_decisions_guard_insert BEFORE INSERT ON approval_decisions
      FOR EACH ROW EXECUTE FUNCTION approval_decisions_guard_insert()`);

    await queryRunner.query(`
      CREATE FUNCTION offers_guard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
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
        SELECT * INTO decided FROM decision_records WHERE application_id = NEW.application_id;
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
          IF decided.outcome <> 'AUTO_APPROVED'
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
      $$`);
    await queryRunner.query(`
      CREATE TRIGGER offers_guard_insert BEFORE INSERT ON offers
      FOR EACH ROW EXECUTE FUNCTION offers_guard_insert()`);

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
    await queryRunner.query('DROP FUNCTION offers_guard_insert()');
    await queryRunner.query('DROP FUNCTION approval_decisions_guard_insert()');
  }
}
