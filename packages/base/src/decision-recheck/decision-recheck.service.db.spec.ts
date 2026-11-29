import { randomUUID } from 'node:crypto';
import {
  type CreditBureauPort,
  type CreditBureauReport,
  type KycAmlPort,
  type KycAmlResult,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import {
  ConcurrentUpdateError,
  ConsentType,
  Console,
  NOT_APPROVABLE_TEXT,
  NotFoundError,
  NotApprovableError,
  NotApprovableReason,
  type Principal,
  RecommendDecision,
  Role,
  type SubmitApplicationRequest,
} from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import { CaseEvent } from '../application-lifecycle/case-event.entity';
import { CaseEventsRepository } from '../application-lifecycle/case-events.repository';
import { ApplicationConsent } from '../applications/application-consent.entity';
import { ApplicationConsentsRepository } from '../applications/application-consents.repository';
import { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { SubmitApplicationService } from '../applications/submit-application.service';
import { DecisionRecord } from '../decisioning/decision-record.entity';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { ServiceCaller } from '../decisioning/service-caller';
import { LoanProduct } from '../products/loan-product.entity';
import { ProductsRepository } from '../products/products.repository';
import { Recommendation } from '../referral-review/recommendation.entity';
import { RecommendationService } from '../referral-review/recommendation.service';
import { RecommendationsRepository } from '../referral-review/recommendations.repository';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { RuleSetsRepository } from '../rule-sets/rule-sets.repository';
import { Scorecard } from '../scorecards/scorecard.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { DecisionRecheckService } from './decision-recheck.service';

// The two decision-recheck Scenarios no seeded applicant reaches through the API: a bureau re-check that scores
// 577, and a KYC/AML re-check that finds the identity not verified. The simulated ports are stubbed here, so the
// answer of the re-checked service can be chosen; everything else is the real service on the test database.

const NOW = '2026-11-28T03:00:00.000Z';

/** A bureau whose answer the test chooses: an outage, or the fields it overrides on a clean full file. */
class StubBureau implements CreditBureauPort {
  unavailable = false;
  override: Partial<CreditBureauReport> = {};
  calls = 0;

  /** When set, every call waits here until `expected` calls are in flight, so concurrent requests all pass their pre-check before any writes. */
  barrier: { readonly expected: number; arrived: number; readonly opened: Promise<void> } | null = null;

  async getReport({ customerRef }: { customerRef: string }): Promise<CreditBureauReport> {
    this.calls += 1;
    if (this.unavailable) {
      throw new ServiceUnavailableError('credit_bureau', 'outage');
    }
    if (this.barrier) {
      this.barrier.arrived += 1;
      await this.barrier.opened;
    }
    return {
      simulated: true,
      provider: 'Simulated Credit Bureau',
      reference: `SIM-CB-${customerRef}`,
      producedAt: NOW,
      fileDepth: 'full',
      tradeLines: 6,
      creditHistoryYears: 7,
      existingDefault: false,
      recentMissedPayment: false,
      monthlyObligations: '12000.00',
      ...this.override,
    };
  }
}

class StubKycAml implements KycAmlPort {
  unavailable = false;
  identityVerified = true;
  calls = 0;

  screen({ customerRef }: { customerRef: string }): Promise<KycAmlResult> {
    this.calls += 1;
    if (this.unavailable) {
      return Promise.reject(new ServiceUnavailableError('kyc_aml', 'outage'));
    }
    return Promise.resolve({
      simulated: true,
      provider: 'Simulated KYC/AML Service',
      reference: `SIM-KYC-${customerRef}`,
      producedAt: NOW,
      identityVerified: this.identityVerified,
      sanctionsMatch: null,
    });
  }
}

const paolo: Principal = {
  userId: SEED_IDS.staff.paoloTan,
  tenantId: SEED_IDS.tenant,
  displayName: 'Paolo Tan',
  role: Role.LoanOfficer,
  console: Console.Backoffice,
};

const MARIA: SubmitApplicationRequest = {
  applicantId: SEED_IDS.applicants.mariaSantos,
  amount: '150000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '85000.00',
  verifiedMonthlyIncome: '85000.00',
  consents: [ConsentType.CreditBureauCheck, ConsentType.DataProcessing, ConsentType.TermsAndConditions],
};

/** A bureau report that scores 577 on the seeded scorecard: 552 base, 30 employed, -10 no file, 0 history, +45 debt-to-income, -40 missed payment. */
const SCORES_577: Partial<CreditBureauReport> = {
  fileDepth: 'none',
  tradeLines: 0,
  creditHistoryYears: 0,
  recentMissedPayment: true,
  monthlyObligations: '1000.00',
};

describe('DecisionRecheckService with a stubbed service result (decision-recheck specs, database)', () => {
  let dataSource: DataSource;
  let decisions: DecisionRecordsRepository;
  let bureau: StubBureau;
  let kyc: StubKycAml;
  let submitService: SubmitApplicationService;
  let recheckService: DecisionRecheckService;
  let recommendationService: RecommendationService;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    const applications = new ApplicationsRepository(dataSource.getRepository(Application));
    const lifecycle = new ApplicationLifecycle(applications, new CaseEventsRepository(dataSource.getRepository(CaseEvent)));
    decisions = new DecisionRecordsRepository(dataSource.getRepository(DecisionRecord));
    const products = new ProductsRepository(dataSource.getRepository(LoanProduct));
    const scorecards = new ScorecardsRepository(dataSource.getRepository(Scorecard));
    const ruleSets = new RuleSetsRepository(dataSource.getRepository(RuleSet));
    bureau = new StubBureau();
    kyc = new StubKycAml();
    const clock = { now: () => new Date(NOW) };
    const serviceCaller = new ServiceCaller(bureau, kyc, 2000, clock);
    submitService = new SubmitApplicationService(
      dataSource,
      applications,
      new ApplicationConsentsRepository(dataSource.getRepository(ApplicationConsent)),
      lifecycle,
      decisions,
      serviceCaller,
      scorecards,
      products,
      dataSource.getRepository(Applicant),
      ruleSets,
      clock,
    );
    recheckService = new DecisionRecheckService(
      dataSource,
      applications,
      lifecycle,
      decisions,
      products,
      ruleSets,
      scorecards,
      serviceCaller,
      dataSource.getRepository(Applicant),
    );
    recommendationService = new RecommendationService(
      dataSource,
      applications,
      lifecycle,
      decisions,
      products,
      new RecommendationsRepository(dataSource.getRepository(Recommendation)),
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
    bureau.unavailable = false;
    bureau.override = {};
    bureau.barrier = null;
    bureau.calls = 0;
    kyc.unavailable = false;
    kyc.identityVerified = true;
    kyc.calls = 0;
  });

  /** Submits Maria Santos while one service is down, then brings it back. Returns the case id. */
  async function mariaReferredOn(service: 'credit_bureau' | 'kyc_aml'): Promise<string> {
    bureau.unavailable = service === 'credit_bureau';
    kyc.unavailable = service === 'kyc_aml';
    const { applicationId } = await submitService.submit(paolo, MARIA, randomUUID());
    bureau.unavailable = false;
    kyc.unavailable = false;
    return applicationId;
  }

  async function versionOf(applicationId: string): Promise<number> {
    const [row]: { version: string }[] = await dataSource.query('SELECT version FROM applications WHERE id = $1', [applicationId]);
    return Number(row?.version);
  }

  async function statusOf(applicationId: string): Promise<string> {
    const [row]: { status: string }[] = await dataSource.query('SELECT status FROM applications WHERE id = $1', [applicationId]);
    return String(row?.status);
  }

  async function currentRecord(applicationId: string): Promise<DecisionRecord> {
    const record = await decisions.findCurrentByApplicationId(applicationId);
    if (!record) {
      throw new Error('The case has no decision record');
    }
    return record;
  }

  const approveRecommendation = (applicationId: string, version: number): Promise<unknown> =>
    recommendationService.recommend(paolo, applicationId, { version, decision: RecommendDecision.Approve }, randomUUID());

  async function rejection(promise: Promise<unknown>): Promise<unknown> {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error('Expected the call to be refused');
  }

  describe('Bureau re-check scores in the decline band', () => {
    it('a re-check whose bureau report scores 577 stores AUTO_DECLINED with DECLINE_SCORE_BAND and grade D, and leaves the case REFERRED at version 4', async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      expect(await versionOf(applicationId)).toBe(3);
      bureau.override = SCORES_577;

      const result = await recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, randomUUID());

      expect(result).toEqual({ applicationId, replayed: false });
      const record = await currentRecord(applicationId);
      expect(record).toMatchObject({
        outcome: 'AUTO_DECLINED',
        score: 577,
        grade: 'D',
        reasonCodes: ['DECLINE_SCORE_BAND'],
        recheckedService: 'credit_bureau',
        requestedByUserId: SEED_IDS.staff.paoloTan,
        requestedByRole: Role.LoanOfficer,
        sequence: 2,
      });
      expect(await statusOf(applicationId)).toBe('REFERRED');
      expect(await versionOf(applicationId)).toBe(4);
    });

    it('a recommendation to approve a case re-checked into the decline band is refused with NOT_APPROVABLE and nothing is recommended', async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      bureau.override = SCORES_577;
      await recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, randomUUID());

      const error = await rejection(approveRecommendation(applicationId, 4));

      expect(error).toBeInstanceOf(NotApprovableError);
      expect((error as NotApprovableError).message).toBe(NOT_APPROVABLE_TEXT[NotApprovableReason.RecheckDeclined]);
      const [row]: { n: number }[] = await dataSource.query('SELECT count(*)::int AS n FROM recommendations WHERE application_id = $1', [applicationId]);
      expect(row?.n).toBe(0);
      expect(await statusOf(applicationId)).toBe('REFERRED');
    });

    it('a recommendation to decline is still accepted on a case re-checked into the decline band', async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      bureau.override = SCORES_577;
      await recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, randomUUID());

      await recommendationService.recommend(
        paolo,
        applicationId,
        { version: 4, decision: RecommendDecision.Decline, reasonCode: 'RVW_CREDIT_HISTORY', note: 'The re-check scored in the decline band.' },
        randomUUID(),
      );

      expect(await statusOf(applicationId)).toBe('RECOMMENDED');
    });
  });

  describe('KYC/AML re-check finds the identity not verified', () => {
    it('a re-check whose screening says the identity is not verified stores REFERRED with REF_IDENTITY_NOT_VERIFIED, keeping score 742 and grade A', async () => {
      const applicationId = await mariaReferredOn('kyc_aml');
      const earlier = await currentRecord(applicationId);
      expect(earlier).toMatchObject({ outcome: 'REFERRED', score: 742, grade: 'A', reasonCodes: ['REF_KYC_AML_UNAVAILABLE'] });
      kyc.identityVerified = false;

      await recheckService.recheck(paolo, applicationId, { service: 'kyc_aml', version: 3 }, randomUUID());

      const record = await currentRecord(applicationId);
      expect(record).toMatchObject({
        outcome: 'REFERRED',
        score: 742,
        grade: 'A',
        reasonCodes: ['REF_IDENTITY_NOT_VERIFIED'],
        recheckedService: 'kyc_aml',
        supersedesId: earlier.id,
      });
      expect(await statusOf(applicationId)).toBe('REFERRED');
      expect(await versionOf(applicationId)).toBe(4);
    });

    it('a recommendation to approve after that re-check is refused with NOT_APPROVABLE saying the identity was not verified', async () => {
      const applicationId = await mariaReferredOn('kyc_aml');
      kyc.identityVerified = false;
      await recheckService.recheck(paolo, applicationId, { service: 'kyc_aml', version: 3 }, randomUUID());

      const error = await rejection(approveRecommendation(applicationId, 4));

      expect(error).toBeInstanceOf(NotApprovableError);
      expect((error as NotApprovableError).message).toBe(NOT_APPROVABLE_TEXT[NotApprovableReason.IdentityNotVerified]);
      expect((error as NotApprovableError).message).toMatch(/identity was not verified/);
    });

    it('an unverified identity is an answer, not an outage: a second KYC/AML re-check of that record is refused and calls no service', async () => {
      const applicationId = await mariaReferredOn('kyc_aml');
      kyc.identityVerified = false;
      await recheckService.recheck(paolo, applicationId, { service: 'kyc_aml', version: 3 }, randomUUID());
      kyc.calls = 0;

      const error = await rejection(recheckService.recheck(paolo, applicationId, { service: 'kyc_aml', version: 4 }, randomUUID()));

      expect((error as { code?: string }).code).toBe('RECHECK_NOT_AVAILABLE');
      expect(kyc.calls).toBe(0);
      expect(await versionOf(applicationId)).toBe(4);
    });
  });

  /**
   * Holds every bureau call until `expected` are in flight. A safety release after 1 second (under the 2 second
   * service deadline) keeps a defect from hanging the suite; the tests then fail on `arrived`.
   */
  function holdBureauUntil(expected: number): void {
    let open: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    const barrier = { expected, arrived: 0, opened };
    bureau.barrier = barrier;
    const timer = setInterval(() => {
      if (barrier.arrived >= barrier.expected) {
        open();
        clearInterval(timer);
      }
    }, 1);
    setTimeout(() => {
      open();
      clearInterval(timer);
    }, 1000).unref();
  }

  async function recordCount(applicationId: string): Promise<number> {
    const [row]: { n: number }[] = await dataSource.query('SELECT count(*)::int AS n FROM decision_records WHERE application_id = $1', [applicationId]);
    return Number(row?.n);
  }

  describe('a case and a key belong to one tenant (role-access and decision-recheck specs)', () => {
    let otherTenantPrincipal: Principal;

    beforeEach(async () => {
      const rows: { id: string }[] = await dataSource.query(`INSERT INTO tenants (code, name) VALUES ($1, 'Other synthetic tenant') RETURNING id`, [
        `OTHER-${randomUUID()}`,
      ]);
      const [tenant] = rows;
      otherTenantPrincipal = { ...paolo, tenantId: tenant!.id };
    });

    it("another tenant's loan officer re-checking this tenant's case gets NotFoundError, no service is called and nothing is stored", async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      bureau.calls = 0;
      kyc.calls = 0;
      const before = { records: await recordCount(applicationId), version: await versionOf(applicationId) };

      const error = await rejection(recheckService.recheck(otherTenantPrincipal, applicationId, { service: 'credit_bureau', version: 3 }, randomUUID()));

      expect(error).toBeInstanceOf(NotFoundError);
      expect(bureau.calls).toBe(0);
      expect(kyc.calls).toBe(0);
      expect({ records: await recordCount(applicationId), version: await versionOf(applicationId) }).toEqual(before);
    });

    it("a key stored by this tenant is not replayed for another tenant: the other tenant gets NotFoundError, never this tenant's case", async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      const key = randomUUID();
      await recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, key);
      bureau.calls = 0;
      kyc.calls = 0;

      const error = await rejection(recheckService.recheck(otherTenantPrincipal, applicationId, { service: 'credit_bureau', version: 3 }, key));

      expect(error).toBeInstanceOf(NotFoundError);
      expect(bureau.calls).toBe(0);
      expect(await recordCount(applicationId)).toBe(2);
      expect(await versionOf(applicationId)).toBe(4);
    });

    it("this tenant's own repeat of the key is still a replay after another tenant tried it", async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      const key = randomUUID();
      await recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, key);
      await rejection(recheckService.recheck(otherTenantPrincipal, applicationId, { service: 'credit_bureau', version: 3 }, key));

      const repeat = await recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, key);

      expect(repeat).toEqual({ applicationId, replayed: true });
    });
  });

  describe('Two re-checks at the same time (a true race: both pass the pre-check before either writes)', () => {
    it('two re-checks of one record with different keys from version 3 store exactly one record, raise the version by one, and the loser gets ConcurrentUpdateError', async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      expect(await versionOf(applicationId)).toBe(3);
      holdBureauUntil(2);

      const outcomes = await Promise.allSettled([
        recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, randomUUID()),
        recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, randomUUID()),
      ]);

      expect(bureau.barrier?.arrived).toBe(2);
      const winners = outcomes.filter((outcome) => outcome.status === 'fulfilled');
      const losers = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(1);
      expect(losers[0]?.reason).toBeInstanceOf(ConcurrentUpdateError);
      expect(await recordCount(applicationId)).toBe(2);
      expect(await versionOf(applicationId)).toBe(4);
      expect(await statusOf(applicationId)).toBe('REFERRED');
    });

    it('two re-checks with the same key and body both succeed: one stores the record, the other is answered as a replay, and one record is stored', async () => {
      const applicationId = await mariaReferredOn('credit_bureau');
      const key = randomUUID();
      holdBureauUntil(2);

      const results = await Promise.all([
        recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, key),
        recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, key),
      ]);

      expect(bureau.barrier?.arrived).toBe(2);
      expect(results.map((result) => result.replayed).sort()).toEqual([false, true]);
      expect(results.every((result) => result.applicationId === applicationId)).toBe(true);
      expect(await recordCount(applicationId)).toBe(2);
      expect(await versionOf(applicationId)).toBe(4);
    });

    it('two re-checks of different services of one both-down case from the same version store one record and the loser gets ConcurrentUpdateError', async () => {
      bureau.unavailable = true;
      kyc.unavailable = true;
      const { applicationId } = await submitService.submit(paolo, MARIA, randomUUID());
      bureau.unavailable = false;
      kyc.unavailable = false;
      expect(await versionOf(applicationId)).toBe(3);
      holdBureauUntil(1);

      const outcomes = await Promise.allSettled([
        recheckService.recheck(paolo, applicationId, { service: 'credit_bureau', version: 3 }, randomUUID()),
        recheckService.recheck(paolo, applicationId, { service: 'kyc_aml', version: 3 }, randomUUID()),
      ]);

      const losers = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      expect(losers).toHaveLength(1);
      expect(losers[0]?.reason).toBeInstanceOf(ConcurrentUpdateError);
      expect(await recordCount(applicationId)).toBe(2);
      expect(await versionOf(applicationId)).toBe(4);
    });
  });
});
