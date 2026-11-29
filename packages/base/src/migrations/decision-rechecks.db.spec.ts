import { DataSource, type QueryRunner } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';
import { AddReviewOffersAndAcceptances1796169600000 } from './1796169600000-AddReviewOffersAndAcceptances';
import { AddDecisionRechecks1796688000000 } from './1796688000000-AddDecisionRechecks';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const PERMISSION = /permission denied|must be owner|insufficient privilege/i;
const IMMUTABLE = /rows are immutable/i;
const DUPLICATE = /duplicate key value/i;
/** A second re-check of one record is stopped by the guard (not the newest record) or by the unique keys, whichever fires first. */
const ALREADY_RECHECKED = /duplicate key value|must follow the newest decision record/i;
const SYNTHETIC_FINGERPRINT = 'synthetic-fingerprint';
const AMOUNT = '150000.00';
const TENOR = 24;

type Db = Pick<DataSource, 'query'>;
type Row = Record<string, unknown>;

/** The first row of a query result; fails the test if the query returned none. */
function firstRow<T>(rows: readonly T[]): T {
  const [first] = rows;
  if (first === undefined) {
    throw new Error('Expected the query to return a row');
  }
  return first;
}

const UNAVAILABLE = { status: 'unavailable', cause: 'outage', simulated: true, provider: 'Simulated service', at: '2026-12-01T00:00:00.000Z' };
const BUREAU_ANSWERED = { status: 'available', simulated: true, score: 742 };
const KYC_ANSWERED = { status: 'available', simulated: true, verified: true };
const INPUTS = { application: { amount: AMOUNT, tenorMonths: TENOR } };

describe('decision records in one line per case (decision-recheck and automated-decision specs)', () => {
  let owner: DataSource;
  let appLogin: DataSource;

  beforeAll(async () => {
    owner = await connectTestDatabase();
    appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
    await truncateAll(owner);
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });
  });

  afterAll(async () => {
    await appLogin.destroy();
    await owner.destroy();
  });

  beforeEach(async () => {
    // TRUNCATE bypasses the immutability triggers; the cascade reaches decision records and everything built on them.
    await owner.query('TRUNCATE applications CASCADE');
  });

  /** Inserts one row from a column-to-value map and returns the whole stored row. */
  async function insertRow(db: Db, table: string, values: Row): Promise<Row & { id: string }> {
    const columns = Object.keys(values);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    const rows: (Row & { id: string })[] = await db.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`,
      columns.map((column) => values[column]),
    );
    return firstRow(rows);
  }

  /** Maria Santos's case for 150000.00 over 24 months. */
  async function insertApplication(status = 'REFERRED', applicantId: string = SEED_IDS.applicants.mariaSantos): Promise<string> {
    const stored = await insertRow(owner, 'applications', {
      tenant_id: SEED_IDS.tenant,
      applicant_id: applicantId,
      loan_product_id: SEED_IDS.personalLoanV1,
      product_code: 'PL',
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      amount: AMOUNT,
      tenor_months: TENOR,
      declared_monthly_income: '85000.00',
      verified_monthly_income: '85000.00',
      status,
      submission_key: crypto.randomUUID(),
      submission_fingerprint: SYNTHETIC_FINGERPRINT,
      created_by: SEED_IDS.staff.paoloTan,
    });
    return stored.id;
  }

  /** The automated decision of a case referred because the credit bureau was in outage: no score, no grade. */
  function insertAutomated(applicationId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'decision_records', {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      outcome: 'REFERRED',
      grade: null,
      reason_codes: ['REF_BUREAU_UNAVAILABLE'],
      loan_product_id: SEED_IDS.personalLoanV1,
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      engine_version: 'test-engine-1',
      inputs: JSON.stringify(INPUTS),
      service_results: JSON.stringify({ creditBureau: UNAVAILABLE, kycAml: KYC_ANSWERED }),
      evaluation: '{}',
      ...overrides,
    });
  }

  /** A re-check of the credit bureau by Paolo Tan that follows `priorId` and scores 742, grade A. */
  function insertRecheck(applicationId: string, priorId: string, sequence = 2, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'decision_records', {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      outcome: 'AUTO_APPROVED',
      score: 742,
      grade: 'A',
      reason_codes: [],
      loan_product_id: SEED_IDS.personalLoanV1,
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      engine_version: 'test-engine-1',
      inputs: JSON.stringify(INPUTS),
      service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: KYC_ANSWERED }),
      evaluation: JSON.stringify({ recommendedTerms: { amount: AMOUNT, tenorMonths: TENOR, note: null } }),
      kind: 'recheck',
      sequence,
      supersedes_id: priorId,
      rechecked_service: 'credit_bureau',
      requested_by_user_id: SEED_IDS.staff.paoloTan,
      requested_by_role: 'loan_officer',
      idempotency_key: crypto.randomUUID(),
      request_fingerprint: SYNTHETIC_FINGERPRINT,
      ...overrides,
    });
  }

  async function row(table: string, id: string): Promise<unknown> {
    const rows: { row: unknown }[] = await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE id = $1`, [id]);
    return rows[0]?.row;
  }

  async function recordCount(applicationId: string): Promise<number> {
    const rows: { count: number }[] = await owner.query('SELECT count(*)::int AS count FROM decision_records WHERE application_id = $1', [applicationId]);
    return firstRow(rows).count;
  }

  /**
   * Runs `work` in a transaction that is always rolled back, so a scorecard or rule set added only to differ from the
   * stored one never reaches the shared seed (published versions cannot be deleted).
   */
  async function rolledBack(work: (db: Db) => Promise<void>): Promise<void> {
    const runner = owner.createQueryRunner();
    await runner.connect();
    try {
      await runner.startTransaction();
      await work(runner);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  }

  describe('controls: the line the guards let through', () => {
    it('stores a re-check as the second record after an automated decision', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);

      const recheck = await insertRecheck(applicationId, automated.id);

      expect(automated).toMatchObject({ kind: 'automated', sequence: 1, supersedes_id: null });
      expect(recheck).toMatchObject({ kind: 'recheck', sequence: 2, supersedes_id: automated.id, rechecked_service: 'credit_bureau' });
      expect(await recordCount(applicationId)).toBe(2);
    });

    it('stores a KYC/AML re-check of a record that has the KYC/AML service unavailable', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId, {
        reason_codes: ['REF_KYC_AML_UNAVAILABLE'],
        grade: 'A',
        score: 742,
        service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: UNAVAILABLE }),
      });

      const recheck = await insertRecheck(applicationId, automated.id, 2, {
        rechecked_service: 'kyc_aml',
        service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: KYC_ANSWERED }),
      });

      expect(recheck).toMatchObject({ rechecked_service: 'kyc_aml', sequence: 2 });
    });

    it('stores a second re-check that names the first re-check when both services were unavailable', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId, {
        reason_codes: ['REF_BUREAU_UNAVAILABLE', 'REF_KYC_AML_UNAVAILABLE'],
        service_results: JSON.stringify({ creditBureau: UNAVAILABLE, kycAml: UNAVAILABLE }),
      });
      const bureauRecheck = await insertRecheck(applicationId, automated.id, 2, {
        outcome: 'REFERRED',
        reason_codes: ['REF_KYC_AML_UNAVAILABLE'],
        service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: UNAVAILABLE }),
      });

      const kycRecheck = await insertRecheck(applicationId, bureauRecheck.id, 3, {
        rechecked_service: 'kyc_aml',
        service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: KYC_ANSWERED }),
      });

      expect(kycRecheck).toMatchObject({ sequence: 3, supersedes_id: bureauRecheck.id });
    });

    it('lets the API login insert a re-check', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);

      const recheck = await insertRecheck(applicationId, automated.id, 2, {}, appLogin);

      expect(recheck).toMatchObject({ kind: 'recheck', sequence: 2 });
    });
  });

  describe('automated-decision: second decision record for one application', () => {
    it('Second decision record for one application is refused: a second automated record', async () => {
      const applicationId = await insertApplication();
      await insertAutomated(applicationId);

      await expect(insertAutomated(applicationId, { outcome: 'AUTO_DECLINED', reason_codes: ['KO_SANCTIONS'] })).rejects.toThrow(DUPLICATE);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a second automated record even when the API login inserts it', async () => {
      const applicationId = await insertApplication();
      await insertAutomated(applicationId);

      await expect(insertAutomated(applicationId, {}, appLogin)).rejects.toThrow(DUPLICATE);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a second automated record numbered after a re-check', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id);

      await expect(insertAutomated(applicationId, { sequence: 3 })).rejects.toThrow(/violates check constraint/);

      expect(await recordCount(applicationId)).toBe(2);
    });

    it('accepts an automated decision for a different application', async () => {
      const first = await insertApplication();
      const second = await insertApplication('REFERRED', SEED_IDS.applicants.joelReyes);
      await insertAutomated(first);

      await insertAutomated(second);

      expect(await recordCount(second)).toBe(1);
    });
  });

  describe('Second re-check of the same record is refused', () => {
    it('refuses another re-check of the same automated decision', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id);

      await expect(insertRecheck(applicationId, automated.id)).rejects.toThrow(ALREADY_RECHECKED);

      expect(await recordCount(applicationId)).toBe(2);
    });

    it('refuses another re-check of the same automated decision when it takes the next sequence number', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id);

      await expect(insertRecheck(applicationId, automated.id, 3)).rejects.toThrow(/next record|newest/i);

      expect(await recordCount(applicationId)).toBe(2);
    });

    it('refuses another re-check of the same automated decision when the API login inserts it', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id);

      await expect(insertRecheck(applicationId, automated.id, 2, {}, appLogin)).rejects.toThrow(ALREADY_RECHECKED);

      expect(await recordCount(applicationId)).toBe(2);
    });

    it('stores exactly one of two re-checks of the same record inserted at the same moment', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);

      const results = await Promise.allSettled([insertRecheck(applicationId, automated.id), insertRecheck(applicationId, automated.id, 2, {}, appLogin)]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect(await recordCount(applicationId)).toBe(2);
    });

    it('refuses a re-check that skips a record and names an older record than the newest', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId, {
        reason_codes: ['REF_BUREAU_UNAVAILABLE', 'REF_KYC_AML_UNAVAILABLE'],
        service_results: JSON.stringify({ creditBureau: UNAVAILABLE, kycAml: UNAVAILABLE }),
      });
      await insertRecheck(applicationId, automated.id, 2, {
        outcome: 'REFERRED',
        reason_codes: ['REF_KYC_AML_UNAVAILABLE'],
        service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: UNAVAILABLE }),
      });

      await expect(
        insertRecheck(applicationId, automated.id, 3, {
          rechecked_service: 'kyc_aml',
          service_results: JSON.stringify({ creditBureau: UNAVAILABLE, kycAml: KYC_ANSWERED }),
        }),
      ).rejects.toThrow(/next record|newest/i);

      expect(await recordCount(applicationId)).toBe(2);
    });
  });

  describe('Re-check record with other versions or inputs is refused', () => {
    const SAME_RULE = /product, rule set, scorecard, engine version and inputs/i;

    it('refuses a re-check whose scorecard differs from the record it re-checks', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);

      await rolledBack(async (db) => {
        const scorecard = await insertRow(db, 'scorecards', {
          tenant_id: SEED_IDS.tenant,
          loan_product_id: SEED_IDS.personalLoanV1,
          version: 'v2',
          definition: '{}',
        });

        await expect(insertRecheck(applicationId, automated.id, 2, { scorecard_id: scorecard.id }, db)).rejects.toThrow(SAME_RULE);
      });

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose rule set differs from the record it re-checks', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);

      await rolledBack(async (db) => {
        const ruleSet = await insertRow(db, 'rule_sets', {
          tenant_id: SEED_IDS.tenant,
          loan_product_id: SEED_IDS.personalLoanV1,
          version: 'v2',
          definition: '{}',
        });

        await expect(insertRecheck(applicationId, automated.id, 2, { rule_set_id: ruleSet.id }, db)).rejects.toThrow(SAME_RULE);
      });

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose engine version differs from the record it re-checks', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);

      await expect(insertRecheck(applicationId, automated.id, 2, { engine_version: 'test-engine-2' })).rejects.toThrow(SAME_RULE);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose amount differs from the record it re-checks by one centavo', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      const inputs = { application: { amount: '150000.01', tenorMonths: TENOR } };

      await expect(insertRecheck(applicationId, automated.id, 2, { inputs: JSON.stringify(inputs) })).rejects.toThrow(SAME_RULE);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose tenor differs from the record it re-checks', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      const inputs = { application: { amount: AMOUNT, tenorMonths: 36 } };

      await expect(insertRecheck(applicationId, automated.id, 2, { inputs: JSON.stringify(inputs) })).rejects.toThrow(SAME_RULE);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check that changes the result of the service it did not re-check', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      const changed = { creditBureau: BUREAU_ANSWERED, kycAml: { ...KYC_ANSWERED, verified: false } };

      await expect(insertRecheck(applicationId, automated.id, 2, { service_results: JSON.stringify(changed) })).rejects.toThrow(/other service/i);

      expect(await recordCount(applicationId)).toBe(1);
    });
  });

  describe('Re-check of a service that answered is refused', () => {
    it('refuses a credit bureau re-check of a record whose credit bureau result is available', async () => {
      const applicationId = await insertApplication();
      const answered = await insertAutomated(applicationId, {
        outcome: 'REFERRED',
        grade: 'C',
        score: 612,
        reason_codes: ['REF_THIN_FILE', 'REF_SCORE_BAND'],
        service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: KYC_ANSWERED }),
      });

      await expect(insertRecheck(applicationId, answered.id)).rejects.toThrow(/had as unavailable/i);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a KYC/AML re-check of a record whose KYC/AML result is available', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);

      await expect(
        insertRecheck(applicationId, automated.id, 2, {
          rechecked_service: 'kyc_aml',
          service_results: JSON.stringify({ creditBureau: UNAVAILABLE, kycAml: KYC_ANSWERED }),
        }),
      ).rejects.toThrow(/had as unavailable/i);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check that still records the re-checked service as unavailable', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      const stillDown = { creditBureau: UNAVAILABLE, kycAml: KYC_ANSWERED };

      await expect(insertRecheck(applicationId, automated.id, 2, { service_results: JSON.stringify(stillDown) })).rejects.toThrow(/available result/i);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check of a service whose record has no service results at all', async () => {
      const applicationId = await insertApplication();
      const empty = await insertAutomated(applicationId, { service_results: '{}' });

      await expect(insertRecheck(applicationId, empty.id)).rejects.toThrow(/had as unavailable/i);

      expect(await recordCount(applicationId)).toBe(1);
    });
  });

  describe('Re-check record on a case that is not referred', () => {
    it('refuses a re-check for a case that is now RECOMMENDED', async () => {
      const applicationId = await insertApplication('RECOMMENDED');
      const automated = await insertAutomated(applicationId);

      await expect(insertRecheck(applicationId, automated.id)).rejects.toThrow(/only for a case that is referred/i);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it.each(['AUTO_APPROVED', 'AUTO_DECLINED', 'APPROVED', 'DECLINED', 'OFFER_ACCEPTED', 'BOOKED', 'DISBURSED'])(
      'refuses a re-check for a case that is %s',
      async (status) => {
        const applicationId = await insertApplication(status);
        const automated = await insertAutomated(applicationId);

        await expect(insertRecheck(applicationId, automated.id)).rejects.toThrow(/only for a case that is referred/i);

        expect(await recordCount(applicationId)).toBe(1);
      },
    );

    it('refuses a re-check for a RECOMMENDED case even when the API login inserts it', async () => {
      const applicationId = await insertApplication('RECOMMENDED');
      const automated = await insertAutomated(applicationId);

      await expect(insertRecheck(applicationId, automated.id, 2, {}, appLogin)).rejects.toThrow(/only for a case that is referred/i);

      expect(await recordCount(applicationId)).toBe(1);
    });
  });

  describe('Editing a re-check record is refused', () => {
    async function storedRecheck(): Promise<string> {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      return (await insertRecheck(applicationId, automated.id)).id;
    }

    it("refuses an update of a re-check's grade by the API's database login with a permission error", async () => {
      const recheckId = await storedRecheck();
      const before = await row('decision_records', recheckId);

      await expect(appLogin.query(`UPDATE decision_records SET grade = 'B' WHERE id = $1`, [recheckId])).rejects.toThrow(PERMISSION);

      expect(await row('decision_records', recheckId)).toEqual(before);
    });

    it("refuses a delete of a re-check by the API's database login with a permission error", async () => {
      const recheckId = await storedRecheck();
      const before = await row('decision_records', recheckId);

      await expect(appLogin.query('DELETE FROM decision_records WHERE id = $1', [recheckId])).rejects.toThrow(PERMISSION);

      expect(await row('decision_records', recheckId)).toEqual(before);
    });

    it('refuses an update of a re-check as the owner', async () => {
      const recheckId = await storedRecheck();
      const before = await row('decision_records', recheckId);

      await expect(owner.query(`UPDATE decision_records SET grade = 'B' WHERE id = $1`, [recheckId])).rejects.toThrow(IMMUTABLE);

      expect(await row('decision_records', recheckId)).toEqual(before);
    });

    it('refuses a delete of a re-check as the owner', async () => {
      const recheckId = await storedRecheck();
      const before = await row('decision_records', recheckId);

      await expect(owner.query('DELETE FROM decision_records WHERE id = $1', [recheckId])).rejects.toThrow(IMMUTABLE);

      expect(await row('decision_records', recheckId)).toEqual(before);
    });

    it("refuses a truncate of decision records by the API's database login", async () => {
      const recheckId = await storedRecheck();
      const before = await row('decision_records', recheckId);

      await expect(appLogin.query('TRUNCATE decision_records')).rejects.toThrow(PERMISSION);

      expect(await row('decision_records', recheckId)).toEqual(before);
    });
  });

  describe('Database checks an approval against the current decision', () => {
    /** A REFERRED case whose automated decision has no grade and whose re-check is grade A, with Paolo Tan's approve recommendation. */
    async function recheckedCase(): Promise<{ applicationId: string; recommendationId: string }> {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id);
      return { applicationId, recommendationId: await insertApproveRecommendation(applicationId) };
    }

    async function insertApproveRecommendation(applicationId: string): Promise<string> {
      const recommendation = await insertRow(owner, 'recommendations', {
        tenant_id: SEED_IDS.tenant,
        application_id: applicationId,
        sequence: 1,
        recommender_id: SEED_IDS.staff.paoloTan,
        decision: 'approve',
        amount: AMOUNT,
        tenor_months: TENOR,
        matches_automated: true,
        idempotency_key: crypto.randomUUID(),
        request_fingerprint: SYNTHETIC_FINGERPRINT,
      });
      return recommendation.id;
    }

    /** An approval by Rina Aquino (up to 1000000.00, grades A to C) of the recommended terms. */
    function insertApproval(applicationId: string, recommendationId: string, grade: string | null): Promise<Row & { id: string }> {
      return insertRow(owner, 'approval_decisions', {
        tenant_id: SEED_IDS.tenant,
        application_id: applicationId,
        recommendation_id: recommendationId,
        approver_id: SEED_IDS.staff.rinaAquino,
        decision: 'approve',
        amount: AMOUNT,
        tenor_months: TENOR,
        grade,
        authority_id: SEED_IDS.approvalAuthorities.rinaAquino,
        authority_max_amount: '1000000.00',
        authority_grades: ['A', 'B', 'C'],
        idempotency_key: crypto.randomUUID(),
        request_fingerprint: SYNTHETIC_FINGERPRINT,
      });
    }

    async function approvalCount(applicationId: string): Promise<number> {
      const rows: { count: number }[] = await owner.query('SELECT count(*)::int AS count FROM approval_decisions WHERE application_id = $1', [applicationId]);
      return firstRow(rows).count;
    }

    it('accepts an approval at grade A when only the re-check record carries a grade', async () => {
      const { applicationId, recommendationId } = await recheckedCase();

      const approval = await insertApproval(applicationId, recommendationId, 'A');

      expect(approval).toMatchObject({ grade: 'A', decision: 'approve' });
    });

    it('refuses an approval with no grade when the re-check record has grade A', async () => {
      const { applicationId, recommendationId } = await recheckedCase();

      await expect(insertApproval(applicationId, recommendationId, null)).rejects.toThrow();

      expect(await approvalCount(applicationId)).toBe(0);
    });

    it('refuses an approval at grade B when the re-check record has grade A', async () => {
      const { applicationId, recommendationId } = await recheckedCase();

      await expect(insertApproval(applicationId, recommendationId, 'B')).rejects.toThrow(/grade of the decision record/i);

      expect(await approvalCount(applicationId)).toBe(0);
    });

    it('refuses an approval at grade A when the case has only its automated decision, which has no grade', async () => {
      const applicationId = await insertApplication();
      await insertAutomated(applicationId);
      const recommendationId = await insertApproveRecommendation(applicationId);

      await expect(insertApproval(applicationId, recommendationId, 'A')).rejects.toThrow(/grade of the decision record/i);

      expect(await approvalCount(applicationId)).toBe(0);
    });
  });

  describe('Database checks an offer against the current decision', () => {
    /** Both grades' monthly add-on rates for the personal loan, as the offer guard compares them. */
    async function monthlyRate(grade: string): Promise<string> {
      const rows: { monthly_add_on_rate: string }[] = await owner.query(
        'SELECT monthly_add_on_rate FROM loan_product_grade_rates WHERE loan_product_id = $1 AND grade = $2',
        [SEED_IDS.personalLoanV1, grade],
      );
      return firstRow(rows).monthly_add_on_rate;
    }

    async function processingFeeRate(): Promise<string> {
      const rows: { processing_fee_rate: string }[] = await owner.query('SELECT processing_fee_rate FROM loan_products WHERE id = $1', [SEED_IDS.personalLoanV1]);
      return firstRow(rows).processing_fee_rate;
    }

    /** A case whose re-check has grade A and that Rina Aquino approved at grade A for 150000.00 over 24 months. */
    async function approvedRecheckedCase(): Promise<{ applicationId: string; approvalId: string }> {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id);
      const recommendation = await insertRow(owner, 'recommendations', {
        tenant_id: SEED_IDS.tenant,
        application_id: applicationId,
        sequence: 1,
        recommender_id: SEED_IDS.staff.paoloTan,
        decision: 'approve',
        amount: AMOUNT,
        tenor_months: TENOR,
        matches_automated: true,
        idempotency_key: crypto.randomUUID(),
        request_fingerprint: SYNTHETIC_FINGERPRINT,
      });
      const approval = await insertRow(owner, 'approval_decisions', {
        tenant_id: SEED_IDS.tenant,
        application_id: applicationId,
        recommendation_id: recommendation.id,
        approver_id: SEED_IDS.staff.rinaAquino,
        decision: 'approve',
        amount: AMOUNT,
        tenor_months: TENOR,
        grade: 'A',
        authority_id: SEED_IDS.approvalAuthorities.rinaAquino,
        authority_max_amount: '1000000.00',
        authority_grades: ['A', 'B', 'C'],
        idempotency_key: crypto.randomUUID(),
        request_fingerprint: SYNTHETIC_FINGERPRINT,
      });
      return { applicationId, approvalId: approval.id };
    }

    /** An offer on the approved terms; the guard reads the grade, the terms, the approval and the pinned rates. */
    async function offerValues(applicationId: string, approvalId: string, grade: string): Promise<Row> {
      return {
        tenant_id: SEED_IDS.tenant,
        application_id: applicationId,
        basis: 'approved_terms',
        approval_decision_id: approvalId,
        amount: AMOUNT,
        tenor_months: TENOR,
        grade,
        monthly_add_on_rate: await monthlyRate(grade),
        processing_fee_rate: await processingFeeRate(),
        interest: '43200.00',
        total_of_payments: '193200.00',
        processing_fee: '3000.00',
        regular_instalment: '8050.00',
        final_instalment: '8050.00',
        instalment_count: TENOR,
        value_date: '2026-12-01',
        maturity_date: '2028-12-01',
        schedule: JSON.stringify(Array.from({ length: TENOR }, (_, index) => ({ number: index + 1 }))),
        quote_provider: 'Simulated core banking',
        quote_reference: 'SIM-QT-0001',
        simulated: true,
        prepared_by: SEED_IDS.staff.paoloTan,
      };
    }

    async function offerCount(applicationId: string): Promise<number> {
      const rows: { count: number }[] = await owner.query('SELECT count(*)::int AS count FROM offers WHERE application_id = $1', [applicationId]);
      return firstRow(rows).count;
    }

    it('accepts an offer at grade A when the re-check record has grade A', async () => {
      const { applicationId, approvalId } = await approvedRecheckedCase();

      const offer = await insertRow(owner, 'offers', await offerValues(applicationId, approvalId, 'A'));

      expect(offer).toMatchObject({ grade: 'A', basis: 'approved_terms' });
    });

    it('refuses an offer at grade B when the re-check record has grade A', async () => {
      const { applicationId, approvalId } = await approvedRecheckedCase();

      await expect(insertRow(owner, 'offers', await offerValues(applicationId, approvalId, 'B'))).rejects.toThrow(/grade of the decision record/i);

      expect(await offerCount(applicationId)).toBe(0);
    });

    it('refuses an offer at grade B when the API login inserts it', async () => {
      const { applicationId, approvalId } = await approvedRecheckedCase();

      await expect(insertRow(appLogin, 'offers', await offerValues(applicationId, approvalId, 'B'))).rejects.toThrow(/grade of the decision record/i);

      expect(await offerCount(applicationId)).toBe(0);
    });

    /** An offer on the recommended terms of the automated decision (no approval): grade A, 150000.00 over 24 months. */
    async function recommendedTermsOffer(applicationId: string): Promise<Row> {
      return {
        ...(await offerValues(applicationId, '', 'A')),
        basis: 'recommended_terms',
        approval_decision_id: null,
      };
    }

    it('control: accepts an offer on recommended terms when the newest record is an AUTO_APPROVED automated decision with those terms', async () => {
      const applicationId = await insertApplication('AUTO_APPROVED');
      await insertAutomated(applicationId, {
        outcome: 'AUTO_APPROVED',
        score: 742,
        grade: 'A',
        reason_codes: [],
        service_results: JSON.stringify({ creditBureau: BUREAU_ANSWERED, kycAml: KYC_ANSWERED }),
        evaluation: JSON.stringify({ recommendedTerms: { amount: AMOUNT, tenorMonths: TENOR, note: null } }),
      });

      const offer = await insertRow(owner, 'offers', await recommendedTermsOffer(applicationId));

      expect(offer).toMatchObject({ basis: 'recommended_terms', grade: 'A' });
    });

    it('refuses an offer on recommended terms when the newest record is an AUTO_APPROVED re-check, because only an automated decision can be offered on its recommended terms', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      const rechecked = await insertRecheck(applicationId, automated.id);
      expect(rechecked).toMatchObject({ kind: 'recheck', outcome: 'AUTO_APPROVED', grade: 'A' });

      await expect(insertRow(owner, 'offers', await recommendedTermsOffer(applicationId))).rejects.toThrow(
        /on recommended terms must equal the terms of an auto-approved decision/i,
      );

      expect(await offerCount(applicationId)).toBe(0);
    });

    it('refuses an offer on recommended terms on an AUTO_APPROVED re-check when the API login inserts it', async () => {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id);

      await expect(insertRow(appLogin, 'offers', await recommendedTermsOffer(applicationId))).rejects.toThrow(
        /on recommended terms must equal the terms of an auto-approved decision/i,
      );

      expect(await offerCount(applicationId)).toBe(0);
    });
  });

  // -------------------------------------------------------------------------------------------------------
  // The guard's security branches (design D2): who asked, and which tenant everything belongs to
  // -------------------------------------------------------------------------------------------------------
  describe('Re-check record from a requester or tenant the guard refuses', () => {
    const REQUESTER = /requested by an active staff user of the same tenant/i;
    const SAME_APPLICATION = /must follow a decision record of the same application/i;
    const SAME_TENANT_APPLICATION = /must belong to an application of the same tenant/i;
    let otherTenantId: string;

    beforeAll(async () => {
      const rows: { id: string }[] = await owner.query(`INSERT INTO tenants (code, name) VALUES ($1, 'Other synthetic tenant') RETURNING id`, [`OTHER-${crypto.randomUUID()}`]);
      otherTenantId = firstRow(rows).id;
    });

    afterAll(async () => {
      await owner.query('TRUNCATE applications CASCADE');
      await owner.query('DELETE FROM staff_users WHERE tenant_id = $1', [otherTenantId]);
      await owner.query('DELETE FROM tenants WHERE id = $1', [otherTenantId]);
    });

    async function insertStaffUser(tenantId: string, role: string, isActive = true): Promise<string> {
      const rows: { id: string }[] = await owner.query(
        `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash, is_active)
         VALUES ($1, $2, 'Synthetic Staff', $3, '$2b$04$syntheticsyntheticsyntheticsyntheticsyntheticsyntheticsy', $4) RETURNING id`,
        [tenantId, `synthetic-${crypto.randomUUID()}@whitebank.test`, role, isActive],
      );
      return firstRow(rows).id;
    }

    /** A case of one tenant for one seeded applicant; the applicant and product are shared, as no key ties them to a tenant. */
    async function insertApplicationOf(tenantId: string, applicantId: string): Promise<string> {
      const stored = await insertRow(owner, 'applications', {
        tenant_id: tenantId,
        applicant_id: applicantId,
        loan_product_id: SEED_IDS.personalLoanV1,
        product_code: 'PL',
        rule_set_id: SEED_IDS.ruleSetV1,
        scorecard_id: SEED_IDS.scorecardV1,
        amount: AMOUNT,
        tenor_months: TENOR,
        declared_monthly_income: '85000.00',
        verified_monthly_income: '85000.00',
        status: 'REFERRED',
        submission_key: crypto.randomUUID(),
        submission_fingerprint: SYNTHETIC_FINGERPRINT,
        created_by: SEED_IDS.staff.paoloTan,
      });
      return stored.id;
    }

    async function referredCase(): Promise<{ applicationId: string; automatedId: string }> {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      return { applicationId, automatedId: automated.id };
    }

    it('control: a re-check requested by Paolo Tan, an active loan officer of the same tenant, is stored', async () => {
      const { applicationId, automatedId } = await referredCase();

      const stored = await insertRecheck(applicationId, automatedId);

      expect(stored).toMatchObject({ requested_by_user_id: SEED_IDS.staff.paoloTan, requested_by_role: 'loan_officer' });
    });

    it('refuses a re-check whose requester is an approver of the same tenant, recorded as a loan officer', async () => {
      const { applicationId, automatedId } = await referredCase();

      await expect(insertRecheck(applicationId, automatedId, 2, { requested_by_user_id: SEED_IDS.staff.rinaAquino })).rejects.toThrow(REQUESTER);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose requester is an approver of the same tenant when the API login inserts it', async () => {
      const { applicationId, automatedId } = await referredCase();

      await expect(insertRecheck(applicationId, automatedId, 2, { requested_by_user_id: SEED_IDS.staff.rinaAquino }, appLogin)).rejects.toThrow(REQUESTER);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose requester is a loan officer of another tenant', async () => {
      const { applicationId, automatedId } = await referredCase();
      const outsider = await insertStaffUser(otherTenantId, 'loan_officer');

      await expect(insertRecheck(applicationId, automatedId, 2, { requested_by_user_id: outsider })).rejects.toThrow(REQUESTER);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose requester is an inactive loan officer of the same tenant', async () => {
      const { applicationId, automatedId } = await referredCase();
      const inactive = await insertStaffUser(SEED_IDS.tenant, 'loan_officer', false);

      await expect(insertRecheck(applicationId, automatedId, 2, { requested_by_user_id: inactive })).rejects.toThrow(REQUESTER);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose requester is an unknown staff user id', async () => {
      const { applicationId, automatedId } = await referredCase();

      await expect(insertRecheck(applicationId, automatedId, 2, { requested_by_user_id: crypto.randomUUID() })).rejects.toThrow(REQUESTER);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check that names a record of another application, even one of the same tenant', async () => {
      const { applicationId } = await referredCase();
      const other = await insertApplication('REFERRED', SEED_IDS.applicants.joelReyes);
      const othersAutomated = await insertAutomated(other);

      await expect(insertRecheck(applicationId, othersAutomated.id)).rejects.toThrow(SAME_APPLICATION);

      expect(await recordCount(applicationId)).toBe(1);
      expect(await recordCount(other)).toBe(1);
    });

    it('refuses a re-check that names a record of an application of another tenant', async () => {
      const { applicationId } = await referredCase();
      const outsiderCase = await insertApplicationOf(otherTenantId, SEED_IDS.applicants.joelReyes);
      const outsiderAutomated = await insertAutomated(outsiderCase, { tenant_id: otherTenantId });

      await expect(insertRecheck(applicationId, outsiderAutomated.id)).rejects.toThrow(SAME_APPLICATION);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose tenant differs from the record it re-checks', async () => {
      const { applicationId, automatedId } = await referredCase();
      const outsider = await insertStaffUser(otherTenantId, 'loan_officer');

      await expect(insertRecheck(applicationId, automatedId, 2, { tenant_id: otherTenantId, requested_by_user_id: outsider })).rejects.toThrow(SAME_APPLICATION);

      expect(await recordCount(applicationId)).toBe(1);
    });

    it('refuses a re-check whose application belongs to another tenant than the re-check row', async () => {
      const outsiderCase = await insertApplicationOf(otherTenantId, SEED_IDS.applicants.joelReyes);
      const automated = await insertAutomated(outsiderCase, { tenant_id: SEED_IDS.tenant });

      await expect(insertRecheck(outsiderCase, automated.id)).rejects.toThrow(SAME_TENANT_APPLICATION);

      expect(await recordCount(outsiderCase)).toBe(1);
    });

    describe('the shape of a re-check row', () => {
      // The BEFORE INSERT trigger fires before any CHECK, so a row reaches the CHECK only when the trigger lets it through.
      const SHAPE_CHECK = /decision_records_kind_shape_check/;
      it.each([
        ['a role other than loan officer (an approver recorded as the requester)', { requested_by_user_id: SEED_IDS.staff.rinaAquino, requested_by_role: 'approver' }, SHAPE_CHECK],
        ['no idempotency key', { idempotency_key: null }, SHAPE_CHECK],
        ['no request fingerprint', { request_fingerprint: null }, SHAPE_CHECK],
        // The column's own CHECK (length > 0) refuses an empty fingerprint; the shape CHECK only needs it set.
        ['an empty request fingerprint', { request_fingerprint: '' }, /decision_records_request_fingerprint_check/],
        ['no requested-by role', { requested_by_role: null }, /requested by an active staff user of the same tenant/i],
        ['no requester', { requested_by_user_id: null }, /requested by an active staff user of the same tenant/i],
        ['no rechecked service', { rechecked_service: null }, /service the record it re-checks had as unavailable/i],
        ['no superseded record', { supersedes_id: null }, /must follow a decision record of the same application/i],
        ['sequence 1', { sequence: 1 }, /must be the next record after the one it re-checks/i],
      ])('refuses a re-check row with %s', async (_label, overrides, refusal) => {
        const { applicationId, automatedId } = await referredCase();

        await expect(insertRecheck(applicationId, automatedId, 2, overrides)).rejects.toThrow(refusal);

        expect(await recordCount(applicationId)).toBe(1);
      });

      it('refuses an automated row that carries re-check columns, by the shape check', async () => {
        const applicationId = await insertApplication();

        await expect(insertAutomated(applicationId, { requested_by_user_id: SEED_IDS.staff.paoloTan })).rejects.toThrow(/decision_records_kind_shape_check/);

        expect(await recordCount(applicationId)).toBe(0);
      });
    });
  });

  // -------------------------------------------------------------------------------------------------------
  // Q2 in the database (design D3): decline-only
  // -------------------------------------------------------------------------------------------------------
  describe('Database refuses an approval when the current decision is a re-check that found a decline', () => {
    let approverId: string;
    let authorityId: string;

    beforeAll(async () => {
      const users: { id: string }[] = await owner.query(
        `INSERT INTO staff_users (tenant_id, email, display_name, role, password_hash)
         VALUES ($1, $2, 'Synthetic Approver', 'approver', '$2b$04$syntheticsyntheticsyntheticsyntheticsyntheticsyntheticsy') RETURNING id`,
        [SEED_IDS.tenant, `synthetic-${crypto.randomUUID()}@whitebank.test`],
      );
      approverId = firstRow(users).id;
      const authorities: { id: string }[] = await owner.query(
        `INSERT INTO approval_authorities (tenant_id, staff_user_id, max_amount, grades)
         VALUES ($1, $2, '1000000.00', ARRAY['A', 'B', 'C', 'D', 'E']) RETURNING id`,
        [SEED_IDS.tenant, approverId],
      );
      authorityId = firstRow(authorities).id;
    });

    afterAll(async () => {
      await owner.query('TRUNCATE applications CASCADE');
      await owner.query('DELETE FROM approval_authorities WHERE id = $1', [authorityId]);
      await owner.query('DELETE FROM staff_users WHERE id = $1', [approverId]);
    });

    /** A REFERRED case re-checked to `outcome` at grade D, with Paolo Tan's approve recommendation. */
    async function recheckedAtGradeD(outcome: 'AUTO_DECLINED' | 'AUTO_APPROVED'): Promise<{ applicationId: string; recommendationId: string }> {
      const applicationId = await insertApplication();
      const automated = await insertAutomated(applicationId);
      await insertRecheck(applicationId, automated.id, 2, { outcome, score: 577, grade: 'D', reason_codes: outcome === 'AUTO_DECLINED' ? ['DECLINE_SCORE_BAND'] : [] });
      const recommendation = await insertRow(owner, 'recommendations', {
        tenant_id: SEED_IDS.tenant,
        application_id: applicationId,
        sequence: 1,
        recommender_id: SEED_IDS.staff.paoloTan,
        decision: 'approve',
        amount: AMOUNT,
        tenor_months: TENOR,
        matches_automated: true,
        idempotency_key: crypto.randomUUID(),
        request_fingerprint: SYNTHETIC_FINGERPRINT,
      });
      return { applicationId, recommendationId: recommendation.id };
    }

    function insertApprovalAtGradeD(applicationId: string, recommendationId: string, db: Db = owner): Promise<Row & { id: string }> {
      return insertRow(db, 'approval_decisions', {
        tenant_id: SEED_IDS.tenant,
        application_id: applicationId,
        recommendation_id: recommendationId,
        approver_id: approverId,
        decision: 'approve',
        amount: AMOUNT,
        tenor_months: TENOR,
        grade: 'D',
        authority_id: authorityId,
        authority_max_amount: '1000000.00',
        authority_grades: ['A', 'B', 'C', 'D', 'E'],
        idempotency_key: crypto.randomUUID(),
        request_fingerprint: SYNTHETIC_FINGERPRINT,
      });
    }

    async function approvalCount(applicationId: string): Promise<number> {
      const rows: { count: number }[] = await owner.query('SELECT count(*)::int AS count FROM approval_decisions WHERE application_id = $1', [applicationId]);
      return firstRow(rows).count;
    }

    it('control: an approval at grade D under an authority that covers D is accepted when the re-check is AUTO_APPROVED', async () => {
      const { applicationId, recommendationId } = await recheckedAtGradeD('AUTO_APPROVED');

      const approval = await insertApprovalAtGradeD(applicationId, recommendationId);

      expect(approval).toMatchObject({ grade: 'D', decision: 'approve' });
    });

    it('refuses an approval at grade D under an authority that covers D when the re-check is AUTO_DECLINED', async () => {
      const { applicationId, recommendationId } = await recheckedAtGradeD('AUTO_DECLINED');

      await expect(insertApprovalAtGradeD(applicationId, recommendationId)).rejects.toThrow(/not allowed when the current decision record is a decline/i);

      expect(await approvalCount(applicationId)).toBe(0);
    });

    it('refuses that approval when the API login inserts it', async () => {
      const { applicationId, recommendationId } = await recheckedAtGradeD('AUTO_DECLINED');

      await expect(insertApprovalAtGradeD(applicationId, recommendationId, appLogin)).rejects.toThrow(/not allowed when the current decision record is a decline/i);

      expect(await approvalCount(applicationId)).toBe(0);
    });
  });

  // -------------------------------------------------------------------------------------------------------
  // down and up (design, Migration Plan). Each test runs inside one transaction that is rolled back, so the
  // shared test database is never left reverted. Everything that touches the table inside a test goes through
  // the same runner: a second connection would wait for the lock the reverting DDL holds.
  // -------------------------------------------------------------------------------------------------------
  describe('reverting and re-applying the migration', () => {
    const migration = new AddDecisionRechecks1796688000000();
    let runner: QueryRunner;

    beforeEach(async () => {
      runner = owner.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
    });

    afterEach(async () => {
      await runner.rollbackTransaction();
      await runner.release();
    });

    async function definitionOf(name: string): Promise<string> {
      const rows: { def: string }[] = await runner.query('SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = $1', [name]);
      return firstRow(rows).def;
    }

    async function definitions(): Promise<Record<string, string>> {
      return {
        approval_decisions_guard_insert: await definitionOf('approval_decisions_guard_insert'),
        offers_guard_insert: await definitionOf('offers_guard_insert'),
      };
    }

    /** The two guard functions as slice 3's own migration creates them, captured from its `up` without touching the database. */
    async function slice3Statements(): Promise<string[]> {
      const captured: string[] = [];
      const recorder = {
        query: (sql: string) => {
          captured.push(sql);
          return Promise.resolve([]);
        },
      } as unknown as QueryRunner;
      await new AddReviewOffersAndAcceptances1796169600000().up(recorder);
      return ['approval_decisions_guard_insert', 'offers_guard_insert'].map((name) => {
        const statement = captured.find((sql) => sql.includes(`CREATE FUNCTION ${name}()`));
        if (!statement) {
          throw new Error(`Slice 3 creates no ${name}`);
        }
        return statement.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION');
      });
    }

    async function columnNames(): Promise<string[]> {
      const rows: { column_name: string }[] = await runner.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'decision_records' ORDER BY column_name`,
      );
      return rows.map((entry) => entry.column_name);
    }

    async function insertReferredCase(): Promise<{ applicationId: string; automatedId: string }> {
      const application = await insertRow(runner, 'applications', {
        tenant_id: SEED_IDS.tenant,
        applicant_id: SEED_IDS.applicants.mariaSantos,
        loan_product_id: SEED_IDS.personalLoanV1,
        product_code: 'PL',
        rule_set_id: SEED_IDS.ruleSetV1,
        scorecard_id: SEED_IDS.scorecardV1,
        amount: AMOUNT,
        tenor_months: TENOR,
        declared_monthly_income: '85000.00',
        verified_monthly_income: '85000.00',
        status: 'REFERRED',
        submission_key: crypto.randomUUID(),
        submission_fingerprint: SYNTHETIC_FINGERPRINT,
        created_by: SEED_IDS.staff.paoloTan,
      });
      const automated = await insertAutomated(application.id, {}, runner);
      return { applicationId: application.id, automatedId: automated.id };
    }

    it('down refuses while a re-check row exists, naming why, and leaves the schema as it was', async () => {
      const { applicationId, automatedId } = await insertReferredCase();
      await insertRecheck(applicationId, automatedId, 2, {}, runner);
      await runner.query('SAVEPOINT before_down');

      await expect(migration.down(runner)).rejects.toThrow(/cannot revert AddDecisionRechecks: re-check decision records exist/i);
      await runner.query('ROLLBACK TO SAVEPOINT before_down');

      expect(await columnNames()).toContain('rechecked_service');
    });

    it('down on a database with no re-check rows restores the slice 3 guard bodies exactly', async () => {
      const slice3 = await slice3Statements();
      const before = await definitions();

      await migration.down(runner);
      const afterDown = await definitions();
      for (const statement of slice3) {
        await runner.query(statement);
      }
      const slice3Own = await definitions();

      expect(afterDown).toEqual(slice3Own);
      expect(afterDown.approval_decisions_guard_insert).not.toBe(before.approval_decisions_guard_insert);
      expect(afterDown.offers_guard_insert).not.toBe(before.offers_guard_insert);
      expect(afterDown.approval_decisions_guard_insert).not.toMatch(/AUTO_DECLINED/);
    });

    it('down removes the re-check columns, the guard trigger and function, and brings back one decision record per application', async () => {
      await migration.down(runner);

      expect(await columnNames()).not.toEqual(expect.arrayContaining(['kind', 'sequence', 'rechecked_service']));
      const triggers: unknown[] = await runner.query(`SELECT 1 FROM pg_trigger WHERE tgname = 'decision_records_guard_recheck'`);
      const functions: unknown[] = await runner.query(`SELECT 1 FROM pg_proc WHERE proname = 'decision_records_guard_recheck'`);
      const keys: unknown[] = await runner.query(`SELECT 1 FROM pg_constraint WHERE conname = 'decision_records_application_id_key'`);
      expect(triggers).toHaveLength(0);
      expect(functions).toHaveLength(0);
      expect(keys).toHaveLength(1);
    });

    it('up after down re-applies cleanly and gives back the same guard bodies and columns', async () => {
      const guardsBefore = await definitions();
      const columnsBefore = await columnNames();

      await migration.down(runner);
      await migration.up(runner);

      expect(await definitions()).toEqual(guardsBefore);
      expect(await columnNames()).toEqual(columnsBefore);
      const triggers: unknown[] = await runner.query(`SELECT 1 FROM pg_trigger WHERE tgname = 'decision_records_guard_recheck'`);
      expect(triggers).toHaveLength(1);
    });

    it('a re-check is stored again after down and up', async () => {
      await migration.down(runner);
      await migration.up(runner);
      const { applicationId, automatedId } = await insertReferredCase();

      const recheck = await insertRecheck(applicationId, automatedId, 2, {}, runner);

      expect(recheck).toMatchObject({ kind: 'recheck', sequence: 2 });
    });
  });
});
