import { randomUUID } from 'node:crypto';
import {
  type CreditBureauPort,
  type CreditBureauReport,
  type CreditBureauRequest,
  type KycAmlPort,
  type KycAmlResult,
  type KycAmlRequest,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  ConsentType,
  Console,
  DuplicateOpenApplicationError,
  IdempotencyKeyReusedError,
  type Principal,
  ReasonCode,
  Role,
  RoleNotAllowedError,
  type SubmitApplicationRequest,
  ValidationFailedError,
} from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import { CaseEvent } from '../application-lifecycle/case-event.entity';
import { CaseEventsRepository } from '../application-lifecycle/case-events.repository';
import { DecisionRecord } from '../decisioning/decision-record.entity';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { ServiceCaller } from '../decisioning/service-caller';
import { LoanProduct } from '../products/loan-product.entity';
import { ProductsRepository } from '../products/products.repository';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { RuleSetsRepository } from '../rule-sets/rule-sets.repository';
import { Scorecard } from '../scorecards/scorecard.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { ApplicationConsent } from './application-consent.entity';
import { ApplicationConsentsRepository } from './application-consents.repository';
import { Application } from './application.entity';
import { ApplicationsRepository } from './applications.repository';
import { OPEN_APPLICATION_INDEX, SUBMISSION_KEY_CONSTRAINT, SubmitApplicationService } from './submit-application.service';

// Fixtures mirror apps/api/src/adapters (simulated-services spec). They are fakes of the ports, not the adapters.
const BUREAU: Record<string, Partial<CreditBureauReport>> = {
  'SYN-0001': { fileDepth: 'full', tradeLines: 6, creditHistoryYears: 7, monthlyObligations: '12000.00' },
  'SYN-0002': { fileDepth: 'thin', tradeLines: 1, creditHistoryYears: 0, monthlyObligations: '12000.00' },
  'SYN-0003': { fileDepth: 'full', tradeLines: 4, creditHistoryYears: 9, monthlyObligations: '18000.00' },
  'SYN-0005': { fileDepth: 'full', tradeLines: 8, creditHistoryYears: 10, monthlyObligations: '21500.00' },
  'SYN-0006': { fileDepth: 'full', tradeLines: 7, creditHistoryYears: 12, monthlyObligations: '15000.00' },
};

class FakeBureau implements CreditBureauPort {
  unavailable = false;
  calls = 0;

  getReport({ customerRef }: CreditBureauRequest): Promise<CreditBureauReport> {
    this.calls += 1;
    if (this.unavailable) {
      return Promise.reject(new ServiceUnavailableError('credit_bureau', 'outage'));
    }
    return Promise.resolve({
      simulated: true,
      provider: 'Simulated Credit Bureau',
      reference: `SIM-CB-${customerRef}`,
      producedAt: '2026-11-28T03:00:00.000Z',
      fileDepth: 'full',
      tradeLines: 5,
      creditHistoryYears: 6,
      existingDefault: false,
      recentMissedPayment: false,
      monthlyObligations: '10000.00',
      ...BUREAU[customerRef],
    });
  }
}

class FakeKycAml implements KycAmlPort {
  screen({ customerRef }: KycAmlRequest): Promise<KycAmlResult> {
    return Promise.resolve({
      simulated: true,
      provider: 'Simulated KYC/AML Service',
      reference: `SIM-KYC-${customerRef}`,
      producedAt: '2026-11-28T03:00:00.000Z',
      identityVerified: true,
      sanctionsMatch:
        customerRef === 'SYN-0003'
          ? { list: 'Simulated sanctions list', entryName: 'SIMULATED WATCHLIST ENTRY 0003' }
          : null,
    });
  }
}

const principalFor = (userId: string, role: Role, displayName: string): Principal => ({
  userId,
  tenantId: SEED_IDS.tenant,
  displayName,
  role,
  console: Console.Backoffice,
});
const paolo = principalFor(SEED_IDS.staff.paoloTan, Role.LoanOfficer, 'Paolo Tan');
const rina = principalFor(SEED_IDS.staff.rinaAquino, Role.Approver, 'Rina Aquino');

const ALL_CONSENTS = [ConsentType.CreditBureauCheck, ConsentType.DataProcessing, ConsentType.TermsAndConditions];

const MARIA: SubmitApplicationRequest = {
  applicantId: SEED_IDS.applicants.mariaSantos,
  amount: '150000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '85000.00',
  verifiedMonthlyIncome: '85000.00',
  consents: ALL_CONSENTS,
};
const JOEL: SubmitApplicationRequest = {
  applicantId: SEED_IDS.applicants.joelReyes,
  amount: '200000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '40000.00',
  verifiedMonthlyIncome: '40000.00',
  consents: ALL_CONSENTS,
};
const RAMON: SubmitApplicationRequest = {
  applicantId: SEED_IDS.applicants.ramonCruz,
  amount: '100000.00',
  tenorMonths: 12,
  declaredMonthlyIncome: '70000.00',
  verifiedMonthlyIncome: '70000.00',
  consents: ALL_CONSENTS,
};
const NICO: SubmitApplicationRequest = {
  applicantId: SEED_IDS.applicants.nicoVillareal,
  amount: '150000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '50000.00',
  verifiedMonthlyIncome: '50000.00',
  consents: ALL_CONSENTS,
};
const ALL_APPLICANTS = Object.values(SEED_IDS.applicants);

const APPLICATION_TABLES = 'decision_records, case_events, application_consents, applications';

describe('SubmitApplicationService (loan-applications and automated-decision specs, database)', () => {
  let dataSource: DataSource;
  let applications: ApplicationsRepository;
  let decisions: DecisionRecordsRepository;
  let bureau: FakeBureau;
  let service: SubmitApplicationService;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });

    applications = new ApplicationsRepository(dataSource.getRepository(Application));
    decisions = new DecisionRecordsRepository(dataSource.getRepository(DecisionRecord));
    bureau = new FakeBureau();
    service = new SubmitApplicationService(
      dataSource,
      applications,
      new ApplicationConsentsRepository(dataSource.getRepository(ApplicationConsent)),
      new ApplicationLifecycle(applications, new CaseEventsRepository(dataSource.getRepository(CaseEvent))),
      decisions,
      new ServiceCaller(bureau, new FakeKycAml(), 2000, { now: () => new Date('2026-11-28T03:00:00.000Z') }),
      new ScorecardsRepository(dataSource.getRepository(Scorecard)),
      new ProductsRepository(dataSource.getRepository(LoanProduct)),
      dataSource.getRepository(Applicant),
      new RuleSetsRepository(dataSource.getRepository(RuleSet)),
      // 2026-11-28 11:00 in Manila.
      { now: () => new Date('2026-11-28T03:00:00.000Z') },
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    bureau.unavailable = false;
    bureau.calls = 0;
    await dataSource.query(`TRUNCATE ${APPLICATION_TABLES} RESTART IDENTITY CASCADE`);
  });

  async function count(table: string): Promise<number> {
    const [row]: { n: string }[] = await dataSource.query(`SELECT count(*) AS n FROM ${table}`);
    return Number(row?.n);
  }

  async function countsOf(): Promise<Record<string, number>> {
    return {
      applications: await count('applications'),
      decisions: await count('decision_records'),
      events: await count('case_events'),
      consents: await count('application_consents'),
    };
  }

  const EMPTY = { applications: 0, decisions: 0, events: 0, consents: 0 };

  async function rejection(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error('Expected the submission to be refused');
  }

  describe('a valid submission', () => {
    it('F1: captures, submits and auto-approves Maria Santos with her score, versions and three history entries', async () => {
      const key = randomUUID();
      const result = await service.submit(paolo, MARIA, key);

      expect(result.replayed).toBe(false);
      const application = await applications.findByIdInTenant(result.applicationId, SEED_IDS.tenant);
      expect(application).toMatchObject({
        reference: 'APP-1001',
        status: ApplicationStatus.AutoApproved,
        version: 3,
        applicantId: SEED_IDS.applicants.mariaSantos,
        productCode: 'PL',
        loanProductId: SEED_IDS.personalLoanV1,
        ruleSetId: SEED_IDS.ruleSetV1,
        scorecardId: SEED_IDS.scorecardV1,
        tenorMonths: 24,
        submissionKey: key,
        createdBy: SEED_IDS.staff.paoloTan,
      });
      expect(application?.amount.toFixed(2)).toBe('150000.00');
      expect(application?.declaredMonthlyIncome.toFixed(2)).toBe('85000.00');
      expect(application?.verifiedMonthlyIncome.toFixed(2)).toBe('85000.00');
      expect(application?.submissionFingerprint).toMatch(/^[0-9a-f]{64}$/);

      const record = await decisions.findCurrentByApplicationId(result.applicationId);
      expect(record).toMatchObject({
        outcome: 'AUTO_APPROVED',
        score: 742,
        grade: 'A',
        reasonCodes: [],
        loanProductId: SEED_IDS.personalLoanV1,
        ruleSetId: SEED_IDS.ruleSetV1,
        scorecardId: SEED_IDS.scorecardV1,
        engineVersion: 'engine-v1',
      });
      expect(record?.inputs).toMatchObject({
        amount: '150000.00',
        employmentType: 'employed',
        ageYears: 36,
        decisionDate: '2026-11-28',
      });
      expect(record?.serviceResults).toMatchObject({
        creditBureau: { status: 'available', result: { simulated: true, reference: 'SIM-CB-SYN-0001' } },
        kycAml: { status: 'available', result: { simulated: true, reference: 'SIM-KYC-SYN-0001' } },
      });

      const events: Record<string, unknown>[] = await dataSource.query(
        `SELECT sequence, actor_type, actor_user_id, actor_role, from_status, to_status, reason, changes
           FROM case_events WHERE application_id = $1 ORDER BY sequence`,
        [result.applicationId],
      );
      expect(events).toHaveLength(3);
      expect(events.map((event) => [event.sequence, event.from_status, event.to_status])).toEqual([
        [1, null, 'DRAFT'],
        [2, 'DRAFT', 'SUBMITTED'],
        [3, 'SUBMITTED', 'AUTO_APPROVED'],
      ]);
      expect(events.map((event) => [event.actor_type, event.actor_user_id, event.actor_role])).toEqual([
        ['staff', SEED_IDS.staff.paoloTan, 'loan_officer'],
        ['staff', SEED_IDS.staff.paoloTan, 'loan_officer'],
        ['system', null, null],
      ]);
      expect(events[2]?.reason).toBe(`Automated decision: Auto-approved (decision record ${record?.id}).`);
      expect(events[2]?.changes).toEqual({ before: { status: 'SUBMITTED' }, after: { status: 'AUTO_APPROVED' } });
    });

    it('records the three consents with their text version, the branch-assisted channel and the loan officer', async () => {
      const { applicationId } = await service.submit(paolo, MARIA, randomUUID());

      const consents = await dataSource.query(
        'SELECT consent_type, text_version, channel, recorded_by FROM application_consents WHERE application_id = $1 ORDER BY consent_type',
        [applicationId],
      );
      expect(consents).toEqual([
        { consent_type: 'credit_bureau_check', text_version: 'v1', channel: 'branch_assisted', recorded_by: SEED_IDS.staff.paoloTan },
        { consent_type: 'data_processing', text_version: 'v1', channel: 'branch_assisted', recorded_by: SEED_IDS.staff.paoloTan },
        { consent_type: 'terms_and_conditions', text_version: 'v1', channel: 'branch_assisted', recorded_by: SEED_IDS.staff.paoloTan },
      ]);
    });

    it('F2: refers Joel Reyes with a thin file and a score in the referral band, recommending 160000.00', async () => {
      const { applicationId } = await service.submit(paolo, JOEL, randomUUID());

      const application = await applications.findByIdInTenant(applicationId, SEED_IDS.tenant);
      expect(application?.status).toBe(ApplicationStatus.Referred);
      const record = await decisions.findCurrentByApplicationId(applicationId);
      expect(record).toMatchObject({ outcome: 'REFERRED', score: 612, grade: 'C' });
      expect([...(record?.reasonCodes ?? [])].sort()).toEqual([ReasonCode.RefScoreBand, ReasonCode.RefThinFile].sort());
      expect(record?.evaluation).toMatchObject({ recommendedTerms: { amount: '160000.00', tenorMonths: 24 } });
    });

    it('declines Ramon Cruz on the sanctions match without a score, and then accepts a new application for him', async () => {
      const first = await service.submit(paolo, RAMON, randomUUID());
      const record = await decisions.findCurrentByApplicationId(first.applicationId);
      expect(record).toMatchObject({ outcome: 'AUTO_DECLINED', score: null, grade: null, reasonCodes: ['KO_SANCTIONS'] });

      const second = await service.submit(paolo, RAMON, randomUUID());
      expect(second.replayed).toBe(false);
      expect(second.applicationId).not.toBe(first.applicationId);
      expect(await count('applications')).toBe(2);
    });

    it('refers instead of approving when the credit bureau is unavailable, and records the failure', async () => {
      bureau.unavailable = true;
      const { applicationId } = await service.submit(paolo, MARIA, randomUUID());

      const record = await decisions.findCurrentByApplicationId(applicationId);
      expect(record).toMatchObject({ outcome: 'REFERRED', score: null, grade: null, reasonCodes: ['REF_BUREAU_UNAVAILABLE'] });
      expect(record?.serviceResults).toMatchObject({
        creditBureau: {
          status: 'unavailable',
          cause: 'outage',
          simulated: true,
          provider: 'Simulated Credit Bureau',
          at: '2026-11-28T03:00:00.000Z',
        },
      });

      // The raw jsonb, read as the owner login, carries the label too.
      const raw: { service_results: { creditBureau: unknown } }[] = await dataSource.query(
        'SELECT service_results FROM decision_records WHERE application_id = $1',
        [applicationId],
      );
      expect(raw[0]?.service_results.creditBureau).toEqual({
        status: 'unavailable',
        cause: 'outage',
        simulated: true,
        provider: 'Simulated Credit Bureau',
        at: '2026-11-28T03:00:00.000Z',
      });
    });

    it('uses the newest rule set and scorecard of the product version, ordering v10 above v9', async () => {
      const ruleSetV10 = randomUUID();
      const scorecardV10 = randomUUID();
      for (const [id, version] of [
        [randomUUID(), 'v9'],
        [ruleSetV10, 'v10'],
      ] as const) {
        await dataSource.query(
          `INSERT INTO rule_sets (id, tenant_id, loan_product_id, version, definition)
             SELECT $1, tenant_id, loan_product_id, $2, definition FROM rule_sets WHERE id = $3`,
          [id, version, SEED_IDS.ruleSetV1],
        );
      }
      for (const [id, version] of [
        [randomUUID(), 'v9'],
        [scorecardV10, 'v10'],
      ] as const) {
        await dataSource.query(
          `INSERT INTO scorecards (id, tenant_id, loan_product_id, version, definition)
             SELECT $1, tenant_id, loan_product_id, $2, definition FROM scorecards WHERE id = $3`,
          [id, version, SEED_IDS.scorecardV1],
        );
      }
      try {
        const { applicationId } = await service.submit(paolo, MARIA, randomUUID());

        const application = await applications.findByIdInTenant(applicationId, SEED_IDS.tenant);
        expect(application).toMatchObject({ ruleSetId: ruleSetV10, scorecardId: scorecardV10 });
        expect(await decisions.findCurrentByApplicationId(applicationId)).toMatchObject({
          ruleSetId: ruleSetV10,
          scorecardId: scorecardV10,
        });
      } finally {
        // The rows are immutable; TRUNCATE is the only way to take them out for the other tests.
        await dataSource.query('TRUNCATE decision_records, case_events, application_consents, applications, scorecards, rule_sets CASCADE');
        await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
      }
    });

    it('accepts amounts exactly on the limits', async () => {
      const low = await service.submit(paolo, { ...MARIA, amount: '20000.00' }, randomUUID());
      const high = await service.submit(
        paolo,
        { ...JOEL, amount: '500000.00', tenorMonths: 36 },
        randomUUID(),
      );
      expect(low.replayed).toBe(false);
      expect(high.replayed).toBe(false);
    });
  });

  describe('input the product or the consents refuse (422, nothing created)', () => {
    it.each([
      ['19999.99', 'amount', 'Amount must be between ₱20,000.00 and ₱500,000.00.'],
      ['500000.01', 'amount', 'Amount must be between ₱20,000.00 and ₱500,000.00.'],
    ])('refuses the amount "%s"', async (amount, field, message) => {
      const error = await rejection(service.submit(paolo, { ...MARIA, amount }, randomUUID()));
      expect(error).toBeInstanceOf(ValidationFailedError);
      expect((error as ValidationFailedError).fieldErrors).toEqual([{ field, message }]);
      expect(await countsOf()).toEqual(EMPTY);
    });

    it.each([5, 37])('refuses a tenor of %i months', async (tenorMonths) => {
      const error = await rejection(service.submit(paolo, { ...MARIA, tenorMonths }, randomUUID()));
      expect((error as ValidationFailedError).fieldErrors).toEqual([
        { field: 'tenorMonths', message: 'Tenor must be 6 to 36 months.' },
      ]);
      expect(await countsOf()).toEqual(EMPTY);
    });

    it('reports an amount and a tenor problem together', async () => {
      const error = await rejection(service.submit(paolo, { ...MARIA, amount: '1.00', tenorMonths: 99 }, randomUUID()));
      expect((error as ValidationFailedError).fieldErrors.map((entry) => entry.field)).toEqual(['amount', 'tenorMonths']);
    });

    it('refuses an applicant that does not exist for the tenant', async () => {
      const error = await rejection(service.submit(paolo, { ...MARIA, applicantId: randomUUID() }, randomUUID()));
      expect((error as ValidationFailedError).fieldErrors).toEqual([
        { field: 'applicantId', message: 'Choose one of the listed applicants.' },
      ]);
      expect(bureau.calls).toBe(0);
      expect(await countsOf()).toEqual(EMPTY);
    });

    it.each([
      ['one missing', [ConsentType.CreditBureauCheck, ConsentType.TermsAndConditions]],
      ['none given', []],
      ['one repeated', [ConsentType.CreditBureauCheck, ConsentType.CreditBureauCheck, ConsentType.DataProcessing]],
    ])('refuses consents when %s', async (_name, consents) => {
      const error = await rejection(service.submit(paolo, { ...MARIA, consents }, randomUUID()));
      expect((error as ValidationFailedError).fieldErrors).toEqual([
        { field: 'consents', message: 'All three consents are required before submitting.' },
      ]);
      expect(bureau.calls).toBe(0);
      expect(await countsOf()).toEqual(EMPTY);
    });

    it('does not bind the key when a submission is refused, so the corrected form can reuse it', async () => {
      const key = randomUUID();
      await rejection(service.submit(paolo, { ...MARIA, amount: '600000.00' }, key));

      const corrected = await service.submit(paolo, MARIA, key);

      expect(corrected.replayed).toBe(false);
      expect(await count('applications')).toBe(1);
    });
  });

  describe('authorisation', () => {
    it('refuses a role that cannot create a case and leaves nothing behind', async () => {
      const error = await rejection(service.submit(rina, MARIA, randomUUID()));

      expect(error).toBeInstanceOf(RoleNotAllowedError);
      expect(await countsOf()).toEqual(EMPTY);
    });
  });

  describe('the constraint names the conflict handling relies on', () => {
    it('keeps the submission key unique constraint under the exact name the service matches', async () => {
      const rows: { conname: string }[] = await dataSource.query(
        `SELECT conname FROM pg_constraint
          WHERE conrelid = 'applications'::regclass AND contype = 'u' AND conname = $1`,
        [SUBMISSION_KEY_CONSTRAINT],
      );

      expect(rows).toEqual([{ conname: SUBMISSION_KEY_CONSTRAINT }]);
    });

    it('keeps the one-open-application unique index under the exact name the service matches', async () => {
      const rows: { indexname: string }[] = await dataSource.query(
        `SELECT indexname FROM pg_indexes WHERE tablename = 'applications' AND indexname = $1`,
        [OPEN_APPLICATION_INDEX],
      );

      expect(rows).toEqual([{ indexname: OPEN_APPLICATION_INDEX }]);
    });
  });

  describe('idempotency', () => {
    it('answers the same key and body as a replay, creating nothing more', async () => {
      const key = randomUUID();
      const first = await service.submit(paolo, MARIA, key);
      const before = await countsOf();

      const again = await service.submit(paolo, MARIA, key);

      expect(again).toEqual({ applicationId: first.applicationId, replayed: true });
      expect(await countsOf()).toEqual({ applications: 1, decisions: 1, events: 3, consents: 3 });
      expect(await countsOf()).toEqual(before);
      expect(bureau.calls).toBe(1);
    });

    it('treats an amount written without decimals as the same body', async () => {
      const key = randomUUID();
      const first = await service.submit(paolo, MARIA, key);

      const again = await service.submit(paolo, { ...MARIA, amount: '150000' }, key);

      expect(again).toEqual({ applicationId: first.applicationId, replayed: true });
    });

    it('refuses the same key with a different body (IDEMPOTENCY_KEY_REUSED) and changes nothing', async () => {
      const key = randomUUID();
      await service.submit(paolo, MARIA, key);

      const error = await rejection(service.submit(paolo, { ...MARIA, amount: '160000.00' }, key));

      expect(error).toBeInstanceOf(IdempotencyKeyReusedError);
      expect(await countsOf()).toEqual({ applications: 1, decisions: 1, events: 3, consents: 3 });
    });

    it('refuses the same key and body from a different user', async () => {
      const key = randomUUID();
      await service.submit(paolo, MARIA, key);
      const otherOfficer = { ...paolo, userId: SEED_IDS.staff.benCastro };

      const error = await rejection(service.submit(otherOfficer, MARIA, key));

      expect(error).toBeInstanceOf(IdempotencyKeyReusedError);
      expect(await count('applications')).toBe(1);
    });

    it('answers a replay even when the applicant now has the case open (the key is checked before the duplicate rule)', async () => {
      const key = randomUUID();
      const first = await service.submit(paolo, JOEL, key);

      const again = await service.submit(paolo, JOEL, key);

      expect(again).toEqual({ applicationId: first.applicationId, replayed: true });
    });

    it('answers as a replay when the first request commits between the key lookup and the duplicate pre-check', async () => {
      const key = randomUUID();
      const first = await service.submit(paolo, JOEL, key);
      // The second request's first lookup runs before the first request committed; later lookups see it.
      jest.spyOn(applications, 'findBySubmissionKey').mockResolvedValueOnce(null);

      const second = await service.submit(paolo, JOEL, key);

      expect(second).toEqual({ applicationId: first.applicationId, replayed: true });
      expect(await count('applications')).toBe(1);
    });

    it('refuses with IDEMPOTENCY_KEY_REUSED, not DUPLICATE_OPEN_APPLICATION, when that late match has a different body', async () => {
      const key = randomUUID();
      await service.submit(paolo, JOEL, key);
      jest.spyOn(applications, 'findBySubmissionKey').mockResolvedValueOnce(null);

      const error = await rejection(service.submit(paolo, { ...JOEL, amount: '210000.00' }, key));

      expect(error).toBeInstanceOf(IdempotencyKeyReusedError);
    });

    it('resolves 20 pairs of identical requests sent at the same time to one case each', async () => {
      for (let pair = 0; pair < 20; pair += 1) {
        await dataSource.query(`TRUNCATE ${APPLICATION_TABLES} RESTART IDENTITY CASCADE`);
        const applicantId = ALL_APPLICANTS[pair % ALL_APPLICANTS.length] as string;
        const request = { ...MARIA, applicantId };
        const key = randomUUID();

        const [a, b] = await Promise.all([
          service.submit(paolo, request, key),
          service.submit(paolo, request, key),
        ]);

        expect(a.applicationId).toBe(b.applicationId);
        expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
        expect(await countsOf()).toEqual({ applications: 1, decisions: 1, events: 3, consents: 3 });
      }
    });
  });

  describe('one open application per applicant and product', () => {
    it('refuses a second application for Joel Reyes while APP-1001 is open, naming him and the case', async () => {
      const first = await service.submit(paolo, JOEL, randomUUID());

      const error = await rejection(service.submit(paolo, JOEL, randomUUID()));

      expect(error).toBeInstanceOf(DuplicateOpenApplicationError);
      expect((error as DuplicateOpenApplicationError).detail).toBe(
        'Joel Reyes already has an open Personal loan application (APP-1001).',
      );
      expect((error as DuplicateOpenApplicationError).openApplicationId).toBe(first.applicationId);
      expect(await countsOf()).toEqual({ applications: 1, decisions: 1, events: 3, consents: 3 });
    });

    it('does not call the simulated services for a request the pre-check refuses', async () => {
      await service.submit(paolo, JOEL, randomUUID());
      bureau.calls = 0;

      await rejection(service.submit(paolo, JOEL, randomUUID()));

      expect(bureau.calls).toBe(0);
    });

    it('lets only one of two applications for the same applicant with different keys through', async () => {
      for (let pair = 0; pair < 10; pair += 1) {
        await dataSource.query(`TRUNCATE ${APPLICATION_TABLES} RESTART IDENTITY CASCADE`);

        const outcomes = await Promise.allSettled([
          service.submit(paolo, NICO, randomUUID()),
          service.submit(paolo, NICO, randomUUID()),
        ]);

        const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
        const rejected = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect(rejected[0]?.reason).toBeInstanceOf(DuplicateOpenApplicationError);
        // The loser's insert may have used a reference number before it was refused, so the winner's is not always APP-1001.
        const [winner]: { reference: string }[] = await dataSource.query('SELECT reference FROM applications');
        expect((rejected[0]?.reason as DuplicateOpenApplicationError).detail).toBe(
          `Nico Villareal already has an open Personal loan application (${winner?.reference}).`,
        );
        expect(await countsOf()).toEqual({ applications: 1, decisions: 1, events: 3, consents: 3 });
      }
    });
  });

  describe('atomicity', () => {
    it('keeps no case, consents or history when the decision record cannot be written', async () => {
      jest.spyOn(decisions, 'insertRecord').mockRejectedValueOnce(new Error('simulated write failure'));
      const key = randomUUID();

      await expect(service.submit(paolo, MARIA, key)).rejects.toThrow('simulated write failure');

      expect(await countsOf()).toEqual(EMPTY);
      // The key is not bound, so the same request can be sent again.
      expect((await service.submit(paolo, MARIA, key)).replayed).toBe(false);
    });
  });
});
