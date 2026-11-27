import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const PERMISSION = /permission denied|must be owner|insufficient privilege/i;
const STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'AUTO_APPROVED',
  'AUTO_DECLINED',
  'REFERRED',
  'RECOMMENDED',
  'APPROVED',
  'DECLINED',
  'OFFER_ACCEPTED',
  'BOOKING_PENDING_CHECK',
  'BOOKED',
  'BOOKING_FAILED',
  'DISBURSED',
];

/** The first row of a query result; fails the test if the query returned none. */
function firstRow<T>(rows: readonly T[]): T {
  const [first] = rows;
  if (first === undefined) {
    throw new Error('Expected the query to return a row');
  }
  return first;
}

describe('applications, case history and decision records (application-lifecycle and automated-decision specs)', () => {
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
    // TRUNCATE bypasses the immutability triggers; the cascade reaches history, consents and decision records.
    await owner.query('TRUNCATE applications CASCADE');
  });

  async function insertApplication(status = 'SUBMITTED'): Promise<string> {
    const rows: { id: string }[] = await owner.query(
      `INSERT INTO applications (tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id,
                                 amount, tenor_months, declared_monthly_income, verified_monthly_income, status,
                                 submission_key, submission_fingerprint, created_by)
       VALUES ($1, $2, $3, 'PL', $4, $5, 150000.00, 24, 85000.00, 85000.00, $6,
               gen_random_uuid(), 'synthetic-fingerprint', $7)
       RETURNING id`,
      [
        SEED_IDS.tenant,
        SEED_IDS.applicants.mariaSantos,
        SEED_IDS.personalLoanV1,
        SEED_IDS.ruleSetV1,
        SEED_IDS.scorecardV1,
        status,
        SEED_IDS.staff.paoloTan,
      ],
    );
    return firstRow(rows).id;
  }

  async function insertHistory(applicationId: string, sequence = 1, reason = 'Application created'): Promise<string> {
    const rows: { id: string }[] = await owner.query(
      `INSERT INTO case_events (tenant_id, application_id, sequence, actor_type, actor_user_id, actor_role,
                                from_status, to_status, reason)
       VALUES ($1, $2, $3, 'staff', $4, 'loan_officer', NULL, 'DRAFT', $5)
       RETURNING id`,
      [SEED_IDS.tenant, applicationId, sequence, SEED_IDS.staff.paoloTan, reason],
    );
    return firstRow(rows).id;
  }

  async function insertDecision(applicationId: string, outcome: string, reasonCodes: string[]): Promise<string> {
    const rows: { id: string }[] = await owner.query(
      `INSERT INTO decision_records (tenant_id, application_id, outcome, reason_codes, loan_product_id, rule_set_id,
                                     scorecard_id, engine_version, inputs, service_results, evaluation)
       VALUES ($1, $2, $3, $4::text[], $5, $6, $7, 'test-engine-1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb)
       RETURNING id`,
      [SEED_IDS.tenant, applicationId, outcome, reasonCodes, SEED_IDS.personalLoanV1, SEED_IDS.ruleSetV1, SEED_IDS.scorecardV1],
    );
    return firstRow(rows).id;
  }

  async function row(table: string, id: string): Promise<unknown> {
    const rows: { row: unknown }[] = await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE id = $1`, [id]);
    return rows[0]?.row;
  }

  describe('application status', () => {
    it.each(STATUSES)('accepts the status %s', async (status) => {
      const id = await insertApplication(status);

      const rows: { status: string }[] = await owner.query('SELECT status FROM applications WHERE id = $1', [id]);
      expect(rows).toEqual([{ status }]);
    });

    it('Unknown status is refused by the database: an update to ON_HOLD as the owner', async () => {
      const id = await insertApplication('SUBMITTED');
      const before = await row('applications', id);

      await expect(owner.query(`UPDATE applications SET status = 'ON_HOLD' WHERE id = $1`, [id])).rejects.toThrow(
        /violates check constraint/,
      );

      expect(await row('applications', id)).toEqual(before);
    });

    it('Unknown status is refused by the database: an update to ON_HOLD as the API login', async () => {
      const id = await insertApplication('SUBMITTED');
      const before = await row('applications', id);

      await expect(appLogin.query(`UPDATE applications SET status = 'ON_HOLD', version = version + 1 WHERE id = $1`, [id])).rejects.toThrow(
        /violates check constraint/,
      );

      expect(await row('applications', id)).toEqual(before);
    });

    it('Unknown status is refused by the database: a new application with an unknown status', async () => {
      await expect(insertApplication('ON_HOLD')).rejects.toThrow(/violates check constraint/);
      expect(await owner.query('SELECT 1 FROM applications')).toEqual([]);
    });

    it.each(['draft', 'Submitted', '', ' SUBMITTED'])('refuses the near-miss status %p', async (status) => {
      const id = await insertApplication('DRAFT');

      await expect(owner.query('UPDATE applications SET status = $2 WHERE id = $1', [id, status])).rejects.toThrow(
        /violates check constraint/,
      );
    });

    it('refuses a missing status', async () => {
      const id = await insertApplication('DRAFT');

      await expect(owner.query('UPDATE applications SET status = NULL WHERE id = $1', [id])).rejects.toThrow(
        /null value in column "status"/,
      );
    });

    it('refuses an unknown status in a history entry', async () => {
      const id = await insertApplication('SUBMITTED');

      await expect(
        owner.query(
          `INSERT INTO case_events (tenant_id, application_id, sequence, actor_type, actor_user_id, actor_role, from_status, to_status, reason)
           VALUES ($1, $2, 1, 'staff', $3, 'loan_officer', 'DRAFT', 'ON_HOLD', 'x')`,
          [SEED_IDS.tenant, id, SEED_IDS.staff.paoloTan],
        ),
      ).rejects.toThrow(/violates check constraint/);
    });
  });

  describe('case history', () => {
    it('Editing a history entry is refused: an update of its reason', async () => {
      const id = await insertApplication('DRAFT');
      const eventId = await insertHistory(id, 1, 'Application created');
      const before = await row('case_events', eventId);

      await expect(owner.query(`UPDATE case_events SET reason = 'Rewritten' WHERE id = $1`, [eventId])).rejects.toThrow(
        /immutable/,
      );

      expect(await row('case_events', eventId)).toEqual(before);
    });

    it('Editing a history entry is refused: an update of its statuses', async () => {
      const id = await insertApplication('DRAFT');
      const eventId = await insertHistory(id);
      const before = await row('case_events', eventId);

      await expect(owner.query(`UPDATE case_events SET to_status = 'SUBMITTED' WHERE id = $1`, [eventId])).rejects.toThrow(
        /immutable/,
      );

      expect(await row('case_events', eventId)).toEqual(before);
    });

    it('Deleting a history entry is refused', async () => {
      const id = await insertApplication('DRAFT');
      const eventId = await insertHistory(id);
      const before = await row('case_events', eventId);

      await expect(owner.query('DELETE FROM case_events WHERE id = $1', [eventId])).rejects.toThrow(/immutable/);

      expect(await row('case_events', eventId)).toEqual(before);
    });

    it("The API's database login cannot change history: update is refused with a permission error", async () => {
      const id = await insertApplication('DRAFT');
      const eventId = await insertHistory(id);
      const before = await row('case_events', eventId);

      await expect(appLogin.query(`UPDATE case_events SET reason = 'Rewritten'`)).rejects.toThrow(PERMISSION);

      expect(await row('case_events', eventId)).toEqual(before);
    });

    it("The API's database login cannot change history: delete is refused with a permission error", async () => {
      const id = await insertApplication('DRAFT');
      const eventId = await insertHistory(id);
      const before = await row('case_events', eventId);

      await expect(appLogin.query('DELETE FROM case_events')).rejects.toThrow(PERMISSION);

      expect(await row('case_events', eventId)).toEqual(before);
    });

    it("The API's database login cannot change history: truncate is refused with a permission error", async () => {
      const id = await insertApplication('DRAFT');
      const eventId = await insertHistory(id);
      const before = await row('case_events', eventId);

      await expect(appLogin.query('TRUNCATE case_events')).rejects.toThrow(PERMISSION);
      await expect(appLogin.query('TRUNCATE applications CASCADE')).rejects.toThrow(PERMISSION);

      expect(await row('case_events', eventId)).toEqual(before);
    });

    it('the API login can append and read history', async () => {
      const id = await insertApplication('DRAFT');

      await appLogin.query(
        `INSERT INTO case_events (tenant_id, application_id, sequence, actor_type, from_status, to_status, reason)
         VALUES ($1, $2, 1, 'system', 'DRAFT', 'SUBMITTED', 'Submitted for decision')`,
        [SEED_IDS.tenant, id],
      );

      const rows: { reason: string }[] = await appLogin.query('SELECT reason FROM case_events WHERE application_id = $1', [id]);
      expect(rows).toEqual([{ reason: 'Submitted for decision' }]);
    });

    it('refuses a second history entry with the same sequence for one application', async () => {
      const id = await insertApplication('DRAFT');
      await insertHistory(id, 1);

      await expect(insertHistory(id, 1, 'Duplicate')).rejects.toThrow(/duplicate key value/);
    });
  });

  describe('decision records', () => {
    it('Editing a decision record is refused: an update of its outcome', async () => {
      const id = await insertApplication('AUTO_APPROVED');
      const decisionId = await insertDecision(id, 'AUTO_APPROVED', []);
      const before = await row('decision_records', decisionId);

      await expect(
        owner.query(
          `UPDATE decision_records SET outcome = 'REFERRED', reason_codes = ARRAY['REF_DTI'] WHERE id = $1`,
          [decisionId],
        ),
      ).rejects.toThrow(/immutable/);

      expect(await row('decision_records', decisionId)).toEqual(before);
    });

    it('Editing a decision record is refused: a delete', async () => {
      const id = await insertApplication('AUTO_APPROVED');
      const decisionId = await insertDecision(id, 'AUTO_APPROVED', []);
      const before = await row('decision_records', decisionId);

      await expect(owner.query('DELETE FROM decision_records WHERE id = $1', [decisionId])).rejects.toThrow(/immutable/);

      expect(await row('decision_records', decisionId)).toEqual(before);
    });

    it("The API's database login cannot change decision records: update is refused with a permission error", async () => {
      const id = await insertApplication('AUTO_APPROVED');
      const decisionId = await insertDecision(id, 'AUTO_APPROVED', []);
      const before = await row('decision_records', decisionId);

      await expect(appLogin.query(`UPDATE decision_records SET score = 999`)).rejects.toThrow(PERMISSION);

      expect(await row('decision_records', decisionId)).toEqual(before);
    });

    it("The API's database login cannot change decision records: delete is refused with a permission error", async () => {
      const id = await insertApplication('AUTO_APPROVED');
      const decisionId = await insertDecision(id, 'AUTO_APPROVED', []);
      const before = await row('decision_records', decisionId);

      await expect(appLogin.query('DELETE FROM decision_records')).rejects.toThrow(PERMISSION);

      expect(await row('decision_records', decisionId)).toEqual(before);
    });

    it("The API's database login cannot change decision records: truncate is refused with a permission error", async () => {
      const id = await insertApplication('AUTO_APPROVED');
      const decisionId = await insertDecision(id, 'AUTO_APPROVED', []);
      const before = await row('decision_records', decisionId);

      await expect(appLogin.query('TRUNCATE decision_records')).rejects.toThrow(PERMISSION);

      expect(await row('decision_records', decisionId)).toEqual(before);
    });

    it('Second decision record for one application is refused', async () => {
      const id = await insertApplication('REFERRED');
      await insertDecision(id, 'REFERRED', ['REF_DTI']);

      await expect(insertDecision(id, 'AUTO_DECLINED', ['KO_SANCTIONS'])).rejects.toThrow(/duplicate key value/);

      const countRows: { count: number }[] = await owner.query(
        'SELECT count(*)::int AS count FROM decision_records WHERE application_id = $1',
        [id],
      );
      expect(firstRow(countRows).count).toBe(1);
    });

    it('Second decision record for one application is refused even when inserted by the API login', async () => {
      const id = await insertApplication('REFERRED');
      await insertDecision(id, 'REFERRED', ['REF_DTI']);

      await expect(
        appLogin.query(
          `INSERT INTO decision_records (tenant_id, application_id, outcome, reason_codes, loan_product_id, rule_set_id,
                                         scorecard_id, engine_version, inputs, service_results, evaluation)
           VALUES ($1, $2, 'REFERRED', ARRAY['REF_DTI'], $3, $4, $5, 'test-engine-1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb)`,
          [SEED_IDS.tenant, id, SEED_IDS.personalLoanV1, SEED_IDS.ruleSetV1, SEED_IDS.scorecardV1],
        ),
      ).rejects.toThrow(/duplicate key value/);
    });

    it('No decline or referral without a reason: AUTO_APPROVED with reason codes is refused', async () => {
      const id = await insertApplication('AUTO_APPROVED');

      await expect(insertDecision(id, 'AUTO_APPROVED', ['REF_DTI'])).rejects.toThrow(/violates check constraint/);
      expect(await owner.query('SELECT 1 FROM decision_records')).toEqual([]);
    });

    it('No decline or referral without a reason: REFERRED with no reason codes is refused', async () => {
      const id = await insertApplication('REFERRED');

      await expect(insertDecision(id, 'REFERRED', [])).rejects.toThrow(/violates check constraint/);
      expect(await owner.query('SELECT 1 FROM decision_records')).toEqual([]);
    });

    it('No decline or referral without a reason: AUTO_DECLINED with no reason codes is refused', async () => {
      const id = await insertApplication('AUTO_DECLINED');

      await expect(insertDecision(id, 'AUTO_DECLINED', [])).rejects.toThrow(/violates check constraint/);
    });

    it.each([
      ['AUTO_APPROVED', []],
      ['REFERRED', ['REF_THIN_FILE', 'REF_SCORE_BAND']],
      ['AUTO_DECLINED', ['KO_SANCTIONS']],
    ])('accepts a %s decision with reason codes %p', async (outcome, reasons) => {
      const id = await insertApplication(outcome);

      const decisionId = await insertDecision(id, outcome, reasons);

      const rows: { outcome: string; reason_codes: string[] }[] = await owner.query(
        'SELECT outcome, reason_codes FROM decision_records WHERE id = $1',
        [decisionId],
      );
      expect(rows).toEqual([{ outcome, reason_codes: reasons }]);
    });

    it('refuses a decision outcome outside the three automated outcomes', async () => {
      const id = await insertApplication('APPROVED');

      await expect(insertDecision(id, 'APPROVED', ['REF_DTI'])).rejects.toThrow(/violates check constraint/);
    });

    it('refuses a decision record without a tenant id', async () => {
      const id = await insertApplication('AUTO_APPROVED');

      await expect(
        owner.query(
          `INSERT INTO decision_records (application_id, outcome, loan_product_id, rule_set_id, scorecard_id, engine_version,
                                         inputs, service_results, evaluation)
           VALUES ($1, 'AUTO_APPROVED', $2, $3, $4, 'e', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb)`,
          [id, SEED_IDS.personalLoanV1, SEED_IDS.ruleSetV1, SEED_IDS.scorecardV1],
        ),
      ).rejects.toThrow(/null value in column "tenant_id"/);
    });
  });
});
