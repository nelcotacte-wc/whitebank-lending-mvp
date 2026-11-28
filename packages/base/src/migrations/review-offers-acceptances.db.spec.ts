import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const PERMISSION = /permission denied|must be owner|insufficient privilege/i;
const IMMUTABLE = /rows are immutable/i;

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

const GRADE_C_RATE = '1.6000';
const PRODUCT_FEE_RATE = '2.0000';

describe('recommendations, approver decisions, offers and acceptances (referral-recommendation, credit-approval and loan-offer specs)', () => {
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
    // TRUNCATE bypasses the immutability triggers; the cascade reaches every child table.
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

  async function insertApplication(applicantId: string = SEED_IDS.applicants.joelReyes, status = 'REFERRED'): Promise<string> {
    const row = await insertRow(owner, 'applications', {
      tenant_id: SEED_IDS.tenant,
      applicant_id: applicantId,
      loan_product_id: SEED_IDS.personalLoanV1,
      product_code: 'PL',
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      amount: '150000.00',
      tenor_months: 36,
      declared_monthly_income: '85000.00',
      verified_monthly_income: '85000.00',
      status,
      submission_key: crypto.randomUUID(),
      submission_fingerprint: 'synthetic-fingerprint',
      created_by: SEED_IDS.staff.paoloTan,
    });
    return row.id;
  }

  /** A referred decision at grade C. */
  async function insertReferredDecision(applicationId: string, grade: string | null = 'C'): Promise<string> {
    const row = await insertRow(owner, 'decision_records', {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      outcome: 'REFERRED',
      grade,
      reason_codes: ['REF_DTI'],
      loan_product_id: SEED_IDS.personalLoanV1,
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      engine_version: 'test-engine-1',
      inputs: '{}',
      service_results: '{}',
      evaluation: '{}',
    });
    return row.id;
  }

  async function insertAutoApprovedDecision(applicationId: string, amount: string | null, tenorMonths: number, grade = 'A'): Promise<string> {
    const row = await insertRow(owner, 'decision_records', {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      outcome: 'AUTO_APPROVED',
      grade,
      reason_codes: [],
      loan_product_id: SEED_IDS.personalLoanV1,
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      engine_version: 'test-engine-1',
      inputs: '{}',
      service_results: '{}',
      evaluation: JSON.stringify({ recommendedTerms: { amount, tenorMonths, note: null } }),
    });
    return row.id;
  }

  function recommendationValues(applicationId: string, overrides: Row = {}): Row {
    return {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      sequence: 1,
      recommender_id: SEED_IDS.staff.paoloTan,
      decision: 'counter_offer',
      amount: '120000.00',
      tenor_months: 36,
      matches_automated: false,
      reason_code: 'RVW_AFFORDABILITY',
      note: 'Income supports a smaller loan.',
      idempotency_key: crypto.randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
      ...overrides,
    };
  }

  function insertRecommendation(applicationId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'recommendations', recommendationValues(applicationId, overrides));
  }

  /** An approve row by Rina Aquino (up to 1000000.00, grades A to C) on the given recommendation, grade C. */
  function approvalValues(applicationId: string, recommendationId: string, overrides: Row = {}): Row {
    return {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      recommendation_id: recommendationId,
      approver_id: SEED_IDS.staff.rinaAquino,
      decision: 'approve',
      amount: '120000.00',
      tenor_months: 36,
      grade: 'C',
      authority_id: SEED_IDS.approvalAuthorities.rinaAquino,
      authority_max_amount: '1000000.00',
      authority_grades: ['A', 'B', 'C'],
      idempotency_key: crypto.randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
      ...overrides,
    };
  }

  function insertApproval(applicationId: string, recommendationId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'approval_decisions', approvalValues(applicationId, recommendationId, overrides));
  }

  function offerValues(applicationId: string, overrides: Row = {}): Row {
    const tenor = Number(overrides.tenor_months ?? 36);
    return {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      basis: 'approved_terms',
      approval_decision_id: null,
      amount: '120000.00',
      tenor_months: 36,
      grade: 'C',
      monthly_add_on_rate: GRADE_C_RATE,
      processing_fee_rate: PRODUCT_FEE_RATE,
      interest: '69120.00',
      total_of_payments: '189120.00',
      processing_fee: '2400.00',
      regular_instalment: '5253.33',
      final_instalment: '5253.45',
      instalment_count: tenor,
      value_date: '2026-12-01',
      maturity_date: '2029-12-01',
      schedule: JSON.stringify(Array.from({ length: tenor }, (_, index) => ({ number: index + 1 }))),
      quote_provider: 'Simulated core banking',
      quote_reference: 'SIM-QT-0001',
      simulated: true,
      prepared_by: SEED_IDS.staff.paoloTan,
      ...overrides,
    };
  }

  function insertOffer(applicationId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'offers', offerValues(applicationId, overrides));
  }

  function acceptanceValues(applicationId: string, offerId: string, overrides: Row = {}): Row {
    return {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      offer_id: offerId,
      document_reference: offerId,
      document_fingerprint: 'a'.repeat(64),
      recorded_by: SEED_IDS.staff.paoloTan,
      borrower_accepted: true,
      signature_reference: 'SIM-ES-0001',
      signature_provider: 'Simulated e-signature',
      signed_at: '2026-12-01T09:00:00Z',
      simulated: true,
      idempotency_key: crypto.randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
      ...overrides,
    };
  }

  function insertAcceptance(applicationId: string, offerId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'offer_acceptances', acceptanceValues(applicationId, offerId, overrides));
  }

  async function row(table: string, id: string): Promise<unknown> {
    const rows: { row: unknown }[] = await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE id = $1`, [id]);
    return rows[0]?.row;
  }

  async function count(table: string): Promise<number> {
    const rows: { count: number }[] = await owner.query(`SELECT count(*)::int AS count FROM ${table}`);
    return firstRow(rows).count;
  }

  /** Joel Reyes's case at grade C with a recommendation by Paolo Tan, ready for a decision. */
  async function recommendedCase(): Promise<{ applicationId: string; recommendationId: string }> {
    const applicationId = await insertApplication();
    await insertReferredDecision(applicationId);
    const recommendation = await insertRecommendation(applicationId);
    return { applicationId, recommendationId: recommendation.id };
  }

  /** Joel Reyes's case approved for 120000.00 over 36 months by Rina Aquino. */
  async function approvedCase(): Promise<{ applicationId: string; approvalId: string }> {
    const { applicationId, recommendationId } = await recommendedCase();
    const approval = await insertApproval(applicationId, recommendationId);
    return { applicationId, approvalId: approval.id };
  }

  /** Maria Santos's case auto-approved for 150000.00 over 24 months at grade A. */
  async function autoApprovedCase(): Promise<string> {
    const applicationId = await insertApplication(SEED_IDS.applicants.mariaSantos, 'AUTO_APPROVED');
    await insertAutoApprovedDecision(applicationId, '150000.00', 24);
    return applicationId;
  }

  describe('fixtures (controls: the guards let valid rows through)', () => {
    it('stores a counter-offer recommendation, an approval on it, an offer on the approved terms and its acceptance', async () => {
      const { applicationId, approvalId } = await approvedCase();

      const offer = await insertOffer(applicationId, { approval_decision_id: approvalId });
      const acceptance = await insertAcceptance(applicationId, offer.id);

      expect(acceptance.offer_id).toBe(offer.id);
      expect(await count('recommendations')).toBe(1);
      expect(await count('approval_decisions')).toBe(1);
    });

    it('lets the API login insert and read each of the four tables', async () => {
      const applicationId = await insertApplication();
      await insertReferredDecision(applicationId);
      const recommendation = await insertRecommendation(applicationId, {}, appLogin);
      const approval = await insertApproval(applicationId, recommendation.id, {}, appLogin);
      const offer = await insertOffer(applicationId, { approval_decision_id: approval.id }, appLogin);
      await insertAcceptance(applicationId, offer.id, {}, appLogin);

      for (const table of ['recommendations', 'approval_decisions', 'offers', 'offer_acceptances']) {
        const rows: unknown[] = await appLogin.query(`SELECT 1 FROM ${table}`);
        expect(rows).toHaveLength(1);
      }
    });
  });

  describe('recommendations (referral-recommendation spec)', () => {
    it('Editing a recommendation is refused: an update of its amount leaves it unchanged', async () => {
      const { recommendationId } = await recommendedCase();
      const before = await row('recommendations', recommendationId);

      await expect(owner.query(`UPDATE recommendations SET amount = '999999.00' WHERE id = $1`, [recommendationId])).rejects.toThrow(IMMUTABLE);

      expect(await row('recommendations', recommendationId)).toEqual(before);
    });

    it('Editing a recommendation is refused: a delete leaves it in place', async () => {
      const { recommendationId } = await recommendedCase();
      const before = await row('recommendations', recommendationId);

      await expect(owner.query('DELETE FROM recommendations WHERE id = $1', [recommendationId])).rejects.toThrow(IMMUTABLE);

      expect(await row('recommendations', recommendationId)).toEqual(before);
    });

    it("The API's database login cannot change recommendations: update is refused with a permission error", async () => {
      const { recommendationId } = await recommendedCase();
      const before = await row('recommendations', recommendationId);

      await expect(appLogin.query(`UPDATE recommendations SET amount = '999999.00'`)).rejects.toThrow(PERMISSION);

      expect(await row('recommendations', recommendationId)).toEqual(before);
    });

    it("The API's database login cannot change recommendations: delete is refused with a permission error", async () => {
      const { recommendationId } = await recommendedCase();
      const before = await row('recommendations', recommendationId);

      await expect(appLogin.query('DELETE FROM recommendations')).rejects.toThrow(PERMISSION);

      expect(await row('recommendations', recommendationId)).toEqual(before);
    });

    it("The API's database login cannot change recommendations: truncate is refused with a permission error", async () => {
      const { recommendationId } = await recommendedCase();
      const before = await row('recommendations', recommendationId);

      await expect(appLogin.query('TRUNCATE recommendations')).rejects.toThrow(PERMISSION);

      expect(await row('recommendations', recommendationId)).toEqual(before);
    });

    it('refuses a second recommendation with the same sequence for one application', async () => {
      const { applicationId } = await recommendedCase();

      await expect(insertRecommendation(applicationId, { sequence: 1 })).rejects.toThrow(/unique constraint/);
    });

    it('refuses a counter-offer that gives no reason code or note', async () => {
      const applicationId = await insertApplication();
      await insertReferredDecision(applicationId);

      await expect(insertRecommendation(applicationId, { reason_code: null, note: null })).rejects.toThrow(/violates check constraint/);
      expect(await count('recommendations')).toBe(0);
    });
  });

  describe('approver decisions (credit-approval spec)', () => {
    it('Editing an approval is refused: an update of its authority limit leaves it unchanged', async () => {
      const { approvalId } = await approvedCase();
      const before = await row('approval_decisions', approvalId);

      await expect(
        owner.query(`UPDATE approval_decisions SET authority_max_amount = '5000000.00' WHERE id = $1`, [approvalId]),
      ).rejects.toThrow(IMMUTABLE);

      expect(await row('approval_decisions', approvalId)).toEqual(before);
    });

    it('Editing an approval is refused: a delete leaves it in place', async () => {
      const { approvalId } = await approvedCase();
      const before = await row('approval_decisions', approvalId);

      await expect(owner.query('DELETE FROM approval_decisions WHERE id = $1', [approvalId])).rejects.toThrow(IMMUTABLE);

      expect(await row('approval_decisions', approvalId)).toEqual(before);
    });

    it("The API's database login cannot change approver decisions: update is refused with a permission error", async () => {
      const { approvalId } = await approvedCase();
      const before = await row('approval_decisions', approvalId);

      await expect(appLogin.query(`UPDATE approval_decisions SET authority_max_amount = '5000000.00'`)).rejects.toThrow(PERMISSION);

      expect(await row('approval_decisions', approvalId)).toEqual(before);
    });

    it("The API's database login cannot change approver decisions: delete is refused with a permission error", async () => {
      const { approvalId } = await approvedCase();
      const before = await row('approval_decisions', approvalId);

      await expect(appLogin.query('DELETE FROM approval_decisions')).rejects.toThrow(PERMISSION);

      expect(await row('approval_decisions', approvalId)).toEqual(before);
    });

    it("The API's database login cannot change approver decisions: truncate is refused with a permission error", async () => {
      const { approvalId } = await approvedCase();
      const before = await row('approval_decisions', approvalId);

      await expect(appLogin.query('TRUNCATE approval_decisions')).rejects.toThrow(PERMISSION);

      expect(await row('approval_decisions', approvalId)).toEqual(before);
    });

    it("The API's database login has no more than read access to approval authorities", async () => {
      await expect(appLogin.query(`UPDATE approval_authorities SET max_amount = '9999999.00'`)).rejects.toThrow(PERMISSION);
      await expect(appLogin.query(`INSERT INTO approval_authorities (tenant_id, staff_user_id, max_amount, grades)
        VALUES ($1, $2, 1000.00, ARRAY['A'])`, [SEED_IDS.tenant, SEED_IDS.staff.paoloTan])).rejects.toThrow(PERMISSION);
      await expect(appLogin.query('SELECT 1 FROM approval_authorities FOR SHARE')).rejects.toThrow(PERMISSION);
    });

    describe('Database refuses an approval outside its stored authority', () => {
      it('refuses an approval of 300000.00 with a stored limit of 250000.00', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const recommendation = await insertRecommendation(applicationId, { amount: '300000.00' });

        // Ben Castro's real authority is 250000.00 for A to C, so every other rule is met.
        await expect(
          insertApproval(applicationId, recommendation.id, {
            approver_id: SEED_IDS.staff.benCastro,
            authority_id: SEED_IDS.approvalAuthorities.benCastro,
            authority_max_amount: '250000.00',
            amount: '300000.00',
          }),
        ).rejects.toThrow(/violates check constraint/);

        expect(await count('approval_decisions')).toBe(0);
      });

      it('accepts an approval exactly on the limit of 250000.00', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const recommendation = await insertRecommendation(applicationId, { amount: '250000.00' });

        const approval = await insertApproval(applicationId, recommendation.id, {
          approver_id: SEED_IDS.staff.benCastro,
          authority_id: SEED_IDS.approvalAuthorities.benCastro,
          authority_max_amount: '250000.00',
          amount: '250000.00',
        });

        expect(approval.amount).toBe('250000.00');
      });

      it('refuses an approval of 250000.01 against a stored limit of 250000.00', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const recommendation = await insertRecommendation(applicationId, { amount: '250000.01' });

        await expect(
          insertApproval(applicationId, recommendation.id, {
            approver_id: SEED_IDS.staff.benCastro,
            authority_id: SEED_IDS.approvalAuthorities.benCastro,
            authority_max_amount: '250000.00',
            amount: '250000.01',
          }),
        ).rejects.toThrow(/violates check constraint/);
      });

      it('refuses an approval at a grade outside the stored grades', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId, 'D');
        const recommendation = await insertRecommendation(applicationId);

        await expect(insertApproval(applicationId, recommendation.id, { grade: 'D' })).rejects.toThrow(/violates check constraint/);
      });
    });

    describe("Database refuses an approval whose authority is not the approver's", () => {
      const AUTHORITY_RULE = /approver's own authority/i;

      it("refuses an approval by Ben Castro that carries Rina Aquino's authority", async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(insertApproval(applicationId, recommendationId, { approver_id: SEED_IDS.staff.benCastro })).rejects.toThrow(
          AUTHORITY_RULE,
        );
        expect(await count('approval_decisions')).toBe(0);
      });

      it('refuses an approval by Ben Castro with a stored limit of 1000000.00 that his authority on record does not have', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(
          insertApproval(applicationId, recommendationId, {
            approver_id: SEED_IDS.staff.benCastro,
            authority_id: SEED_IDS.approvalAuthorities.benCastro,
            authority_max_amount: '1000000.00',
          }),
        ).rejects.toThrow(AUTHORITY_RULE);
      });

      it("refuses an approval that widens the stored grades beyond the approver's own", async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(
          insertApproval(applicationId, recommendationId, {
            approver_id: SEED_IDS.staff.benCastro,
            authority_id: SEED_IDS.approvalAuthorities.benCastro,
            authority_max_amount: '250000.00',
            authority_grades: ['A', 'B', 'C', 'D'],
            amount: '120000.00',
          }),
        ).rejects.toThrow(AUTHORITY_RULE);
      });

      it("refuses an approval that narrows the stored grades below the approver's own", async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(insertApproval(applicationId, recommendationId, { authority_grades: ['C'] })).rejects.toThrow(AUTHORITY_RULE);
      });

      it('refuses an approval by an approver who has no authority on record', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(
          insertApproval(applicationId, recommendationId, { approver_id: SEED_IDS.staff.marcoBautista }),
        ).rejects.toThrow(AUTHORITY_RULE);
      });

      it('refuses an approval that names an authority id that does not exist', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(
          insertApproval(applicationId, recommendationId, { authority_id: crypto.randomUUID() }),
        ).rejects.toThrow(/violates foreign key constraint|approver's own authority/i);
      });

      it('refuses the same wrong-authority approval when the API login inserts it', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(
          insertApproval(applicationId, recommendationId, { approver_id: SEED_IDS.staff.benCastro }, appLogin),
        ).rejects.toThrow(AUTHORITY_RULE);
      });
    });

    describe('Database refuses an approval whose grade differs from the decision', () => {
      it("refuses an approval at grade A on a case decided at grade C", async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(insertApproval(applicationId, recommendationId, { grade: 'A' })).rejects.toThrow(/grade of the decision record/i);
        expect(await count('approval_decisions')).toBe(0);
      });

      it('refuses an approval on a case whose decision record has no grade', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId, null);
        const recommendation = await insertRecommendation(applicationId);

        await expect(insertApproval(applicationId, recommendation.id)).rejects.toThrow(/grade of the decision record/i);
      });

      it('refuses an approval on a case with no decision record', async () => {
        const applicationId = await insertApplication();
        const recommendation = await insertRecommendation(applicationId);

        await expect(insertApproval(applicationId, recommendation.id)).rejects.toThrow(/grade of the decision record/i);
      });
    });

    describe('Database refuses an approval whose terms differ from the recommendation', () => {
      const TERMS_RULE = /terms of the recommendation/i;

      it('refuses an approval of 130000.00 over 36 months against a recommended 120000.00 over 36 months', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(insertApproval(applicationId, recommendationId, { amount: '130000.00' })).rejects.toThrow(TERMS_RULE);
        expect(await count('approval_decisions')).toBe(0);
      });

      it('refuses an approval of 120000.00 over 24 months against a recommended 120000.00 over 36 months', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(insertApproval(applicationId, recommendationId, { tenor_months: 24 })).rejects.toThrow(TERMS_RULE);
      });

      it('refuses an approval that differs from the recommended amount by one centavo', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(insertApproval(applicationId, recommendationId, { amount: '120000.01' })).rejects.toThrow(TERMS_RULE);
      });

      it('refuses an approval of a recommendation to decline, which has no terms', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const recommendation = await insertRecommendation(applicationId, {
          decision: 'decline',
          amount: null,
          tenor_months: null,
        });

        await expect(insertApproval(applicationId, recommendation.id)).rejects.toThrow(TERMS_RULE);
      });
    });

    describe('Database refuses a decision by the recommender', () => {
      const SELF_RULE = /cannot decide their own recommendation/i;

      it('refuses a return by Paolo Tan on his own recommendation', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(
          insertApproval(applicationId, recommendationId, {
            approver_id: SEED_IDS.staff.paoloTan,
            decision: 'return',
            note: 'Please check the payslip again.',
            amount: null,
            tenor_months: null,
            grade: null,
            authority_id: null,
            authority_max_amount: null,
            authority_grades: null,
          }),
        ).rejects.toThrow(SELF_RULE);
        expect(await count('approval_decisions')).toBe(0);
      });

      it('refuses a decline by Paolo Tan on his own recommendation', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        await expect(
          insertApproval(applicationId, recommendationId, {
            approver_id: SEED_IDS.staff.paoloTan,
            decision: 'decline',
            reason_code: 'RVW_POLICY',
            note: 'Outside policy.',
            amount: null,
            tenor_months: null,
            grade: null,
            authority_id: null,
            authority_max_amount: null,
            authority_grades: null,
          }),
        ).rejects.toThrow(SELF_RULE);
      });

      it('refuses an approval by a recommender who has become an approver with an authority', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const recommendation = await insertRecommendation(applicationId, { recommender_id: SEED_IDS.staff.rinaAquino });

        await expect(insertApproval(applicationId, recommendation.id)).rejects.toThrow(SELF_RULE);
      });

      it('refuses the same self-decision when the API login inserts it', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const recommendation = await insertRecommendation(applicationId, { recommender_id: SEED_IDS.staff.rinaAquino }, appLogin);

        await expect(insertApproval(applicationId, recommendation.id, {}, appLogin)).rejects.toThrow(SELF_RULE);
      });

      it('accepts a return by a different approver on the same recommendation', async () => {
        const { applicationId, recommendationId } = await recommendedCase();

        const returned = await insertApproval(applicationId, recommendationId, {
          approver_id: SEED_IDS.staff.benCastro,
          decision: 'return',
          note: 'Please check the payslip again.',
          amount: null,
          tenor_months: null,
          grade: null,
          authority_id: null,
          authority_max_amount: null,
          authority_grades: null,
        });

        expect(returned.decision).toBe('return');
      });
    });

    describe('Database refuses a decision on a superseded recommendation', () => {
      const NEWEST_RULE = /newest recommendation/i;

      it('refuses an approval that names the older of two recommendations', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const older = await insertRecommendation(applicationId, { sequence: 1 });
        await insertRecommendation(applicationId, { sequence: 2, amount: '110000.00' });

        await expect(insertApproval(applicationId, older.id)).rejects.toThrow(NEWEST_RULE);
        expect(await count('approval_decisions')).toBe(0);
      });

      it('refuses a return that names the older of two recommendations', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        const older = await insertRecommendation(applicationId, { sequence: 1 });
        await insertRecommendation(applicationId, { sequence: 2 });

        await expect(
          insertApproval(applicationId, older.id, {
            decision: 'return',
            note: 'Check again.',
            amount: null,
            tenor_months: null,
            grade: null,
            authority_id: null,
            authority_max_amount: null,
            authority_grades: null,
          }),
        ).rejects.toThrow(NEWEST_RULE);
      });

      it('accepts an approval that names the newer of two recommendations', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);
        await insertRecommendation(applicationId, { sequence: 1 });
        const newer = await insertRecommendation(applicationId, { sequence: 2, amount: '110000.00' });

        const approval = await insertApproval(applicationId, newer.id, { amount: '110000.00' });

        expect(approval.recommendation_id).toBe(newer.id);
      });

      it("refuses an approval that names another application's recommendation", async () => {
        const first = await recommendedCase();
        const otherApplicationId = await insertApplication(SEED_IDS.applicants.ramonCruz);
        await insertReferredDecision(otherApplicationId);

        await expect(insertApproval(otherApplicationId, first.recommendationId)).rejects.toThrow(/recommendation of the same application/i);
      });

      it('refuses an approval that names a recommendation that does not exist', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);

        await expect(insertApproval(applicationId, crypto.randomUUID())).rejects.toThrow(/existing recommendation/i);
      });
    });
  });

  describe('offers (loan-offer spec)', () => {
    it('Editing an offer is refused: an update of its total of payments leaves it unchanged', async () => {
      const { applicationId, approvalId } = await approvedCase();
      const offer = await insertOffer(applicationId, { approval_decision_id: approvalId });
      const before = await row('offers', offer.id);

      await expect(owner.query(`UPDATE offers SET total_of_payments = '1.00' WHERE id = $1`, [offer.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('offers', offer.id)).toEqual(before);
    });

    it('Editing an offer is refused: a delete leaves it in place', async () => {
      const { applicationId, approvalId } = await approvedCase();
      const offer = await insertOffer(applicationId, { approval_decision_id: approvalId });
      const before = await row('offers', offer.id);

      await expect(owner.query('DELETE FROM offers WHERE id = $1', [offer.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('offers', offer.id)).toEqual(before);
    });

    it("The API's database login cannot change offers: update is refused with a permission error", async () => {
      const { applicationId, approvalId } = await approvedCase();
      const offer = await insertOffer(applicationId, { approval_decision_id: approvalId });
      const before = await row('offers', offer.id);

      await expect(appLogin.query(`UPDATE offers SET total_of_payments = '1.00'`)).rejects.toThrow(PERMISSION);

      expect(await row('offers', offer.id)).toEqual(before);
    });

    it("The API's database login cannot change offers: delete is refused with a permission error", async () => {
      const { applicationId, approvalId } = await approvedCase();
      const offer = await insertOffer(applicationId, { approval_decision_id: approvalId });
      const before = await row('offers', offer.id);

      await expect(appLogin.query('DELETE FROM offers')).rejects.toThrow(PERMISSION);

      expect(await row('offers', offer.id)).toEqual(before);
    });

    it("The API's database login cannot change offers: truncate is refused with a permission error", async () => {
      const { applicationId, approvalId } = await approvedCase();
      const offer = await insertOffer(applicationId, { approval_decision_id: approvalId });
      const before = await row('offers', offer.id);

      await expect(appLogin.query('TRUNCATE offers')).rejects.toThrow(PERMISSION);

      expect(await row('offers', offer.id)).toEqual(before);
    });

    describe('Database refuses an offer on other terms', () => {
      const APPROVED_RULE = /on approved terms must equal/i;

      it('refuses an offer for 200000.00 over 24 months on a case approved for 120000.00 over 36 months', async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(
          insertOffer(applicationId, { approval_decision_id: approvalId, amount: '200000.00', tenor_months: 24 }),
        ).rejects.toThrow(APPROVED_RULE);
        expect(await count('offers')).toBe(0);
      });

      it('refuses an offer that differs from the approved amount by one centavo', async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(insertOffer(applicationId, { approval_decision_id: approvalId, amount: '120000.01' })).rejects.toThrow(APPROVED_RULE);
      });

      it('refuses an offer that differs from the approved tenor only', async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(insertOffer(applicationId, { approval_decision_id: approvalId, tenor_months: 24 })).rejects.toThrow(APPROVED_RULE);
      });

      it("refuses an offer on approved terms that names another application's approval", async () => {
        const first = await approvedCase();
        const otherApplicationId = await insertApplication(SEED_IDS.applicants.ramonCruz);
        await insertReferredDecision(otherApplicationId);

        await expect(insertOffer(otherApplicationId, { approval_decision_id: first.approvalId })).rejects.toThrow(APPROVED_RULE);
      });

      it('refuses an offer on approved terms that names a return, not an approval', async () => {
        const { applicationId, recommendationId } = await recommendedCase();
        const returned = await insertApproval(applicationId, recommendationId, {
          approver_id: SEED_IDS.staff.benCastro,
          decision: 'return',
          note: 'Check again.',
          amount: null,
          tenor_months: null,
          grade: null,
          authority_id: null,
          authority_max_amount: null,
          authority_grades: null,
        });

        await expect(insertOffer(applicationId, { approval_decision_id: returned.id })).rejects.toThrow(APPROVED_RULE);
      });

      it('refuses an offer on approved terms with no approval named', async () => {
        const { applicationId } = await approvedCase();

        await expect(insertOffer(applicationId, { approval_decision_id: null })).rejects.toThrow(APPROVED_RULE);
      });

      it("refuses an offer at a grade other than the decision record's", async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(
          insertOffer(applicationId, { approval_decision_id: approvalId, grade: 'A', monthly_add_on_rate: '1.2000' }),
        ).rejects.toThrow(/grade of the decision record/i);
      });

      it("refuses an offer with a monthly rate other than the pinned product's rate for the grade", async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(insertOffer(applicationId, { approval_decision_id: approvalId, monthly_add_on_rate: '0.5000' })).rejects.toThrow(
          /monthly rate for its grade/i,
        );
      });

      it("refuses an offer with a processing fee rate other than the pinned product's", async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(insertOffer(applicationId, { approval_decision_id: approvalId, processing_fee_rate: '0.0000' })).rejects.toThrow(
          /processing fee rate/i,
        );
      });

      it('refuses an offer on recommended terms for a case that was not auto-approved', async () => {
        const applicationId = await insertApplication();
        await insertReferredDecision(applicationId);

        await expect(insertOffer(applicationId, { basis: 'recommended_terms', approval_decision_id: null })).rejects.toThrow(
          /recommended terms must equal/i,
        );
      });

      it('refuses an offer on recommended terms that differs from the auto-approved recommended terms', async () => {
        const applicationId = await autoApprovedCase();

        await expect(
          insertOffer(applicationId, {
            basis: 'recommended_terms',
            grade: 'A',
            monthly_add_on_rate: '1.2000',
            amount: '150000.00',
            tenor_months: 36,
          }),
        ).rejects.toThrow(/recommended terms must equal/i);
      });

      it('refuses an offer on recommended terms when the auto-approved decision has no recommended amount', async () => {
        const applicationId = await insertApplication(SEED_IDS.applicants.mariaSantos, 'AUTO_APPROVED');
        await insertAutoApprovedDecision(applicationId, null, 24);

        await expect(
          insertOffer(applicationId, {
            basis: 'recommended_terms',
            grade: 'A',
            monthly_add_on_rate: '1.2000',
            amount: '150000.00',
            tenor_months: 24,
          }),
        ).rejects.toThrow(/recommended terms must equal/i);
      });

      it('accepts an offer on the auto-approved recommended terms (control)', async () => {
        const applicationId = await autoApprovedCase();

        const offer = await insertOffer(applicationId, {
          basis: 'recommended_terms',
          grade: 'A',
          monthly_add_on_rate: '1.2000',
          amount: '150000.00',
          interest: '43200.00',
          total_of_payments: '193200.00',
          tenor_months: 24,
        });

        expect(offer.basis).toBe('recommended_terms');
      });

      it('refuses an offer with a quote reference that is not simulated', async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(insertOffer(applicationId, { approval_decision_id: approvalId, quote_reference: 'QT-0001' })).rejects.toThrow(
          /violates check constraint/,
        );
      });

      it('refuses an offer not labelled simulated', async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(insertOffer(applicationId, { approval_decision_id: approvalId, simulated: false })).rejects.toThrow(
          /violates check constraint/,
        );
      });

      it('refuses an offer whose schedule has a different number of rows than its tenor', async () => {
        const { applicationId, approvalId } = await approvedCase();

        await expect(
          insertOffer(applicationId, { approval_decision_id: approvalId, schedule: JSON.stringify([{ number: 1 }]) }),
        ).rejects.toThrow(/violates check constraint/);
      });
    });

    describe('A case has at most one offer (database part of "Two prepares at the same time")', () => {
      it('refuses a second offer row for one application', async () => {
        const { applicationId, approvalId } = await approvedCase();
        await insertOffer(applicationId, { approval_decision_id: approvalId });

        await expect(
          insertOffer(applicationId, { approval_decision_id: approvalId, quote_reference: 'SIM-QT-0002' }),
        ).rejects.toThrow(/unique constraint/);

        expect(await count('offers')).toBe(1);
      });

      it('stores exactly one offer when the API login inserts two for one application at the same time', async () => {
        const { applicationId, approvalId } = await approvedCase();

        const results = await Promise.allSettled([
          insertOffer(applicationId, { approval_decision_id: approvalId, quote_reference: 'SIM-QT-0001' }, appLogin),
          insertOffer(applicationId, { approval_decision_id: approvalId, quote_reference: 'SIM-QT-0002' }, appLogin),
        ]);

        const fulfilled = results.filter((result) => result.status === 'fulfilled');
        const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect(String(rejected[0]?.reason)).toMatch(/unique constraint/);
        expect(await count('offers')).toBe(1);
      });

      it('stores exactly one offer when ten inserts for one application arrive at the same time', async () => {
        const { applicationId, approvalId } = await approvedCase();

        const results = await Promise.allSettled(
          Array.from({ length: 10 }, (_, index) =>
            insertOffer(applicationId, { approval_decision_id: approvalId, quote_reference: `SIM-QT-${index}` }, appLogin),
          ),
        );

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(await count('offers')).toBe(1);
      });
    });
  });

  describe('offer acceptances (loan-offer spec)', () => {
    async function offeredCase(): Promise<{ applicationId: string; offerId: string }> {
      const { applicationId, approvalId } = await approvedCase();
      const offer = await insertOffer(applicationId, { approval_decision_id: approvalId });
      return { applicationId, offerId: offer.id };
    }

    it('Acceptances cannot be changed: an update of its signature reference leaves it unchanged', async () => {
      const { applicationId, offerId } = await offeredCase();
      const acceptance = await insertAcceptance(applicationId, offerId);
      const before = await row('offer_acceptances', acceptance.id);

      await expect(
        owner.query(`UPDATE offer_acceptances SET signature_reference = 'SIM-ES-9999' WHERE id = $1`, [acceptance.id]),
      ).rejects.toThrow(IMMUTABLE);

      expect(await row('offer_acceptances', acceptance.id)).toEqual(before);
    });

    it('Acceptances cannot be changed: a delete leaves it in place', async () => {
      const { applicationId, offerId } = await offeredCase();
      const acceptance = await insertAcceptance(applicationId, offerId);
      const before = await row('offer_acceptances', acceptance.id);

      await expect(owner.query('DELETE FROM offer_acceptances WHERE id = $1', [acceptance.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('offer_acceptances', acceptance.id)).toEqual(before);
    });

    it("The API's database login cannot change acceptances: update is refused with a permission error", async () => {
      const { applicationId, offerId } = await offeredCase();
      const acceptance = await insertAcceptance(applicationId, offerId);
      const before = await row('offer_acceptances', acceptance.id);

      await expect(appLogin.query(`UPDATE offer_acceptances SET signature_reference = 'SIM-ES-9999'`)).rejects.toThrow(PERMISSION);

      expect(await row('offer_acceptances', acceptance.id)).toEqual(before);
    });

    it("The API's database login cannot change acceptances: delete is refused with a permission error", async () => {
      const { applicationId, offerId } = await offeredCase();
      const acceptance = await insertAcceptance(applicationId, offerId);
      const before = await row('offer_acceptances', acceptance.id);

      await expect(appLogin.query('DELETE FROM offer_acceptances')).rejects.toThrow(PERMISSION);

      expect(await row('offer_acceptances', acceptance.id)).toEqual(before);
    });

    it("The API's database login cannot change acceptances: truncate is refused with a permission error", async () => {
      const { applicationId, offerId } = await offeredCase();
      const acceptance = await insertAcceptance(applicationId, offerId);
      const before = await row('offer_acceptances', acceptance.id);

      await expect(appLogin.query('TRUNCATE offer_acceptances')).rejects.toThrow(PERMISSION);

      expect(await row('offer_acceptances', acceptance.id)).toEqual(before);
    });

    it("Database refuses an acceptance of another case's offer", async () => {
      const mariaApplicationId = await autoApprovedCase();
      const mariaOffer = await insertOffer(mariaApplicationId, {
        basis: 'recommended_terms',
        grade: 'A',
        monthly_add_on_rate: '1.2000',
        amount: '150000.00',
        interest: '43200.00',
        total_of_payments: '193200.00',
        tenor_months: 24,
      });
      const joel = await offeredCase();

      await expect(insertAcceptance(joel.applicationId, mariaOffer.id)).rejects.toThrow(/violates foreign key constraint/);

      expect(await count('offer_acceptances')).toBe(0);
    });

    it("Database refuses an acceptance of another case's offer when the API login inserts it", async () => {
      const mariaApplicationId = await autoApprovedCase();
      const mariaOffer = await insertOffer(mariaApplicationId, {
        basis: 'recommended_terms',
        grade: 'A',
        monthly_add_on_rate: '1.2000',
        amount: '150000.00',
        interest: '43200.00',
        total_of_payments: '193200.00',
        tenor_months: 24,
      });
      const joel = await offeredCase();

      await expect(insertAcceptance(joel.applicationId, mariaOffer.id, {}, appLogin)).rejects.toThrow(/violates foreign key constraint/);
    });

    it("refuses an acceptance whose tenant is not the offer's tenant", async () => {
      const { applicationId, offerId } = await offeredCase();
      const otherTenant = await insertRow(owner, 'tenants', { code: `OTHER-${crypto.randomUUID()}`, name: 'Other synthetic tenant' });
      try {
        await expect(insertAcceptance(applicationId, offerId, { tenant_id: otherTenant.id })).rejects.toThrow(/violates foreign key constraint/);
        await expect(insertAcceptance(applicationId, offerId, { tenant_id: otherTenant.id }, appLogin)).rejects.toThrow(
          /violates foreign key constraint/,
        );

        expect(await count('offer_acceptances')).toBe(0);
      } finally {
        await owner.query('DELETE FROM tenants WHERE id = $1', [otherTenant.id]);
      }
    });

    it('refuses an acceptance without the document fingerprint or reference the borrower signed', async () => {
      const { applicationId, offerId } = await offeredCase();

      await expect(insertAcceptance(applicationId, offerId, { document_fingerprint: '' })).rejects.toThrow(/violates check constraint/);
      await expect(insertAcceptance(applicationId, offerId, { document_fingerprint: null })).rejects.toThrow(/not-null constraint/);
      await expect(insertAcceptance(applicationId, offerId, { document_reference: crypto.randomUUID() })).rejects.toThrow(
        /violates check constraint/,
      );
      expect(await count('offer_acceptances')).toBe(0);
    });

    it('refuses an offer whose total of payments is not the amount plus the interest', async () => {
      const { applicationId, approvalId } = await approvedCase();

      await expect(insertOffer(applicationId, { approval_decision_id: approvalId, total_of_payments: '189120.01' })).rejects.toThrow(
        /violates check constraint/,
      );
      expect(await count('offers')).toBe(0);
    });

    it('refuses an acceptance that names an offer that does not exist', async () => {
      const { applicationId } = await offeredCase();

      await expect(insertAcceptance(applicationId, crypto.randomUUID())).rejects.toThrow(/violates foreign key constraint/);
    });

    it('refuses a second acceptance for one application', async () => {
      const { applicationId, offerId } = await offeredCase();
      await insertAcceptance(applicationId, offerId);

      await expect(insertAcceptance(applicationId, offerId)).rejects.toThrow(/unique constraint/);
      expect(await count('offer_acceptances')).toBe(1);
    });

    it('stores exactly one acceptance when two are inserted for one application at the same time', async () => {
      const { applicationId, offerId } = await offeredCase();

      const results = await Promise.allSettled([
        insertAcceptance(applicationId, offerId, {}, appLogin),
        insertAcceptance(applicationId, offerId, {}, appLogin),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(await count('offer_acceptances')).toBe(1);
    });

    it('refuses an acceptance whose signature reference is not simulated', async () => {
      const { applicationId, offerId } = await offeredCase();

      await expect(insertAcceptance(applicationId, offerId, { signature_reference: 'ES-0001' })).rejects.toThrow(
        /violates check constraint/,
      );
    });

    it('refuses an acceptance where the borrower did not accept', async () => {
      const { applicationId, offerId } = await offeredCase();

      await expect(insertAcceptance(applicationId, offerId, { borrower_accepted: false })).rejects.toThrow(/violates check constraint/);
    });

    it('refuses an acceptance not labelled simulated', async () => {
      const { applicationId, offerId } = await offeredCase();

      await expect(insertAcceptance(applicationId, offerId, { simulated: false })).rejects.toThrow(/violates check constraint/);
    });

    it('refuses an acceptance that reuses the idempotency key of another acceptance', async () => {
      const first = await offeredCase();
      const key = crypto.randomUUID();
      await insertAcceptance(first.applicationId, first.offerId, { idempotency_key: key });
      const otherApplicationId = await insertApplication(SEED_IDS.applicants.ramonCruz);
      await insertReferredDecision(otherApplicationId);
      const recommendation = await insertRecommendation(otherApplicationId);
      const approval = await insertApproval(otherApplicationId, recommendation.id);
      const otherOffer = await insertOffer(otherApplicationId, { approval_decision_id: approval.id });

      await expect(insertAcceptance(otherApplicationId, otherOffer.id, { idempotency_key: key })).rejects.toThrow(/unique constraint/);
    });
  });
});
