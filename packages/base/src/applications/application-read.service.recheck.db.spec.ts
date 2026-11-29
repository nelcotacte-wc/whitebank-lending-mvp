import { randomUUID } from 'node:crypto';
import type { CoreBankingPort, CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  CONSENT_TEXT_VERSIONS,
  CONSENT_TYPES,
  ConsentChannel,
  NOT_APPROVABLE_TEXT,
  NotApprovableError,
  type Principal,
  RecommendDecision,
  ReviewReasonCode,
  Role,
  type SimulatedServiceKey,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import { CaseEvent } from '../application-lifecycle/case-event.entity';
import { CaseEventsRepository } from '../application-lifecycle/case-events.repository';
import { Applicant } from '../applicants/applicant.entity';
import { BookingAttempt } from '../booking/booking-attempt.entity';
import { BookingAttemptsRepository } from '../booking/booking-attempts.repository';
import { BookingCheck } from '../booking/booking-check.entity';
import { BookingChecksRepository } from '../booking/booking-checks.repository';
import { Booking } from '../booking/booking.entity';
import { BookingsRepository } from '../booking/bookings.repository';
import { LoanAccountReader } from '../booking/loan-account-reader';
import { DecisionRecord } from '../decisioning/decision-record.entity';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { decide, toStoredParts } from '../decisioning/engine';
import type { BureauOutcome, DecisionInput, KycAmlOutcome } from '../decisioning/engine';
import { OfferAcceptance } from '../offers/offer-acceptance.entity';
import { OfferAcceptancesRepository } from '../offers/offer-acceptances.repository';
import { Offer } from '../offers/offer.entity';
import { OffersRepository } from '../offers/offers.repository';
import { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import { LoanProduct } from '../products/loan-product.entity';
import { ProductsRepository } from '../products/products.repository';
import { ApprovalDecision } from '../referral-review/approval-decision.entity';
import { ApprovalDecisionsRepository } from '../referral-review/approval-decisions.repository';
import { RecommendationService } from '../referral-review/recommendation.service';
import { Recommendation } from '../referral-review/recommendation.entity';
import { RecommendationsRepository } from '../referral-review/recommendations.repository';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { Scorecard } from '../scorecards/scorecard.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { SEED_PERSONAL_LOAN_V1, SEED_RULE_SET_V1_DEFINITION, SEED_SCORECARD_V1_DEFINITION } from '../seed/seed-data';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { ApprovalAuthoritiesRepository } from '../staff/approval-authorities.repository';
import { ApprovalAuthority } from '../staff/approval-authority.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { ApplicationConsent } from './application-consent.entity';
import { ApplicationConsentsRepository } from './application-consents.repository';
import { ApplicationReadService } from './application-read.service';
import { Application } from './application.entity';
import { ApplicationsRepository } from './applications.repository';

// Re-check records are seeded through DecisionRecordsRepository.insertRecheck: the re-check endpoint is a later task
// group. These tests read and use the records as the case page, the case list, the replay check and the
// recommendation do (specs: referral-recommendation, automated-decision, decision-recheck).

const NO_CORE = {
  findLoanAccount: () => Promise.reject(new Error('The core must not be read for a case with no booked account')),
} as unknown as CoreBankingPort;

const paolo: Principal = {
  userId: SEED_IDS.staff.paoloTan,
  tenantId: SEED_IDS.tenant,
  displayName: 'Paolo Tan',
  role: Role.LoanOfficer,
  console: 'backoffice',
};

const SYNTHETIC_NOW = '2026-11-28T01:00:00.000Z';

const BUREAU_BY_REF: Readonly<Record<string, Omit<CreditBureauReport, 'simulated' | 'provider' | 'producedAt'>>> = {
  'SYN-0001': { reference: 'SIM-CB-0001', fileDepth: 'full', tradeLines: 6, creditHistoryYears: 7, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
  'SYN-0002': { reference: 'SIM-CB-0002', fileDepth: 'thin', tradeLines: 1, creditHistoryYears: 0, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
};

function bureauDown(cause: 'outage' | 'timeout'): BureauOutcome {
  return { status: 'unavailable', cause, simulated: true, provider: 'Simulated Credit Bureau', at: SYNTHETIC_NOW };
}

function kycDown(cause: 'outage' | 'timeout'): KycAmlOutcome {
  return { status: 'unavailable', cause, simulated: true, provider: 'Simulated KYC/AML Service', at: SYNTHETIC_NOW };
}

function bureauAvailable(customerRef: string): BureauOutcome {
  const fixture = BUREAU_BY_REF[customerRef];
  if (!fixture) {
    throw new Error(`No bureau fixture for ${customerRef}`);
  }
  return {
    status: 'available',
    result: { simulated: true, provider: 'Simulated Credit Bureau', producedAt: SYNTHETIC_NOW, ...fixture },
  };
}

function kycAvailable(customerRef: string): KycAmlOutcome {
  const result: KycAmlResult = {
    simulated: true,
    provider: 'Simulated KYC/AML Service',
    reference: `SIM-KYC-${customerRef.slice(-4)}`,
    producedAt: SYNTHETIC_NOW,
    identityVerified: true,
    sanctionsMatch: null,
  };
  return { status: 'available', result };
}

interface CaseSpec {
  readonly applicantId: string;
  readonly customerRef: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declared: string;
  readonly verified: string;
  readonly services: DecisionInput['services'];
}

const PRODUCT = { minAmount: SEED_PERSONAL_LOAN_V1.minAmount, autoApprovalLimit: SEED_PERSONAL_LOAN_V1.autoApprovalLimit };

describe('a case whose referral was re-checked (referral-recommendation, automated-decision and decision-recheck specs, database)', () => {
  let dataSource: DataSource;
  let lifecycle: ApplicationLifecycle;
  let records: DecisionRecordsRepository;
  let read: ApplicationReadService;
  let recommendations: RecommendationService;
  let keySeed = 0;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    const applications = new ApplicationsRepository(dataSource.getRepository(Application));
    const events = new CaseEventsRepository(dataSource.getRepository(CaseEvent));
    lifecycle = new ApplicationLifecycle(applications, events);
    records = new DecisionRecordsRepository(dataSource.getRepository(DecisionRecord));
    const products = new ProductsRepository(dataSource.getRepository(LoanProduct));
    const recommendationRepository = new RecommendationsRepository(dataSource.getRepository(Recommendation));
    read = new ApplicationReadService(
      applications,
      new ApplicationConsentsRepository(dataSource.getRepository(ApplicationConsent)),
      events,
      records,
      new StaffUsersRepository(dataSource.getRepository(StaffUser)),
      new ScorecardsRepository(dataSource.getRepository(Scorecard)),
      products,
      dataSource.getRepository(Applicant),
      dataSource.getRepository(RuleSet),
      recommendationRepository,
      new ApprovalDecisionsRepository(dataSource.getRepository(ApprovalDecision)),
      new ApprovalAuthoritiesRepository(dataSource.getRepository(ApprovalAuthority)),
      dataSource.getRepository(LoanProductGradeRate),
      new OffersRepository(dataSource.getRepository(Offer)),
      new OfferAcceptancesRepository(dataSource.getRepository(OfferAcceptance)),
      new BookingsRepository(dataSource.getRepository(Booking)),
      new BookingChecksRepository(dataSource.getRepository(BookingCheck)),
      new BookingAttemptsRepository(dataSource.getRepository(BookingAttempt)),
      new LoanAccountReader(NO_CORE, 1000),
    );
    recommendations = new RecommendationService(dataSource, applications, lifecycle, records, products, recommendationRepository);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
  });

  /** Creates a case and stores its automated decision, as submit does, through repositories in one transaction. */
  async function decideCase(spec: CaseSpec): Promise<string> {
    keySeed += 1;
    const input: DecisionInput = {
      application: {
        amount: spec.amount,
        tenorMonths: spec.tenorMonths,
        declaredMonthlyIncome: spec.declared,
        verifiedMonthlyIncome: spec.verified,
        employmentType: 'employed',
        ageYears: 30,
        decisionDate: '2026-11-28',
      },
      services: spec.services,
    };
    const parts = toStoredParts(decide(input, SEED_RULE_SET_V1_DEFINITION, SEED_SCORECARD_V1_DEFINITION, PRODUCT));
    const actor = { type: 'staff', userId: SEED_IDS.staff.paoloTan, role: Role.LoanOfficer } as const;

    return dataSource.transaction(async (manager) => {
      const created = await lifecycle.create(manager, {
        application: {
          tenantId: SEED_IDS.tenant,
          applicantId: spec.applicantId,
          loanProductId: SEED_IDS.personalLoanV1,
          productCode: 'PL',
          ruleSetId: SEED_IDS.ruleSetV1,
          scorecardId: SEED_IDS.scorecardV1,
          amount: toDecimal(spec.amount),
          tenorMonths: spec.tenorMonths,
          declaredMonthlyIncome: toDecimal(spec.declared),
          verifiedMonthlyIncome: toDecimal(spec.verified),
          submissionKey: `00000000-0000-4000-8000-${String(keySeed).padStart(12, '0')}`,
          submissionFingerprint: 'f'.repeat(64),
          createdBy: SEED_IDS.staff.paoloTan,
        },
        actor,
        reason: 'Application captured.',
      });
      const applicationId = created.application.id;
      await new ApplicationConsentsRepository(dataSource.getRepository(ApplicationConsent)).recordAll(
        manager,
        { tenantId: SEED_IDS.tenant, applicationId, recordedBy: SEED_IDS.staff.paoloTan },
        CONSENT_TYPES.map((consentType) => ({
          consentType,
          textVersion: CONSENT_TEXT_VERSIONS[consentType],
          channel: ConsentChannel.BranchAssisted,
        })),
      );
      const submitted = await lifecycle.move(manager, {
        applicationId,
        tenantId: SEED_IDS.tenant,
        from: ApplicationStatus.Draft,
        to: ApplicationStatus.Submitted,
        actor,
        expectedVersion: created.version,
        reason: 'Application submitted for the automated decision.',
      });
      await records.insertRecord(manager, {
        tenantId: SEED_IDS.tenant,
        applicationId,
        outcome: parts.outcome,
        score: parts.score,
        grade: parts.grade,
        reasonCodes: parts.reasonCodes,
        loanProductId: SEED_IDS.personalLoanV1,
        ruleSetId: SEED_IDS.ruleSetV1,
        scorecardId: SEED_IDS.scorecardV1,
        engineVersion: parts.engineVersion,
        inputs: { ...input.application },
        serviceResults: { creditBureau: spec.services.creditBureau, kycAml: spec.services.kycAml },
        evaluation: { ...parts.evaluation },
      });
      await lifecycle.move(manager, {
        applicationId,
        tenantId: SEED_IDS.tenant,
        from: ApplicationStatus.Submitted,
        to: parts.outcome,
        actor: { type: 'system' },
        expectedVersion: submitted.version,
        reason: 'Automated decision recorded.',
      });
      return applicationId;
    });
  }

  const maria = (services: DecisionInput['services']): CaseSpec => ({
    applicantId: SEED_IDS.applicants.mariaSantos,
    customerRef: 'SYN-0001',
    amount: '150000.00',
    tenorMonths: 24,
    declared: '85000.00',
    verified: '85000.00',
    services,
  });

  const joel = (services: DecisionInput['services']): CaseSpec => ({
    applicantId: SEED_IDS.applicants.joelReyes,
    customerRef: 'SYN-0002',
    amount: '200000.00',
    tenorMonths: 24,
    declared: '40000.00',
    verified: '40000.00',
    services,
  });

  /** Maria Santos, referred because the credit bureau was down; KYC/AML answered. */
  const mariaBureauOutage = (): Promise<string> =>
    decideCase(maria({ creditBureau: bureauDown('outage'), kycAml: kycAvailable('SYN-0001') }));

  /** Maria Santos, referred because KYC/AML was down; the bureau answered (score 742, grade A). */
  const mariaKycOutage = (): Promise<string> =>
    decideCase(maria({ creditBureau: bureauAvailable('SYN-0001'), kycAml: kycDown('outage') }));

  /** Joel Reyes, referred because the credit bureau was down. */
  const joelBureauOutage = (): Promise<string> =>
    decideCase(joel({ creditBureau: bureauDown('outage'), kycAml: kycAvailable('SYN-0002') }));

  /**
   * Stores Paolo Tan's re-check of one service as the next record of the case's line: the same inputs and versions
   * as the record it re-checks, the named service answering with `answer`, decided again by the engine.
   */
  async function recheck(applicationId: string, service: SimulatedServiceKey, answer: BureauOutcome | KycAmlOutcome): Promise<void> {
    const current = (await records.findCurrentByApplicationId(applicationId))!;
    const previous = current.serviceResults as unknown as DecisionInput['services'];
    const services: DecisionInput['services'] =
      service === 'credit_bureau'
        ? { creditBureau: answer as BureauOutcome, kycAml: previous.kycAml }
        : { creditBureau: previous.creditBureau, kycAml: answer as KycAmlOutcome };
    const parts = toStoredParts(
      decide({ application: current.inputs as unknown as DecisionInput['application'], services }, SEED_RULE_SET_V1_DEFINITION, SEED_SCORECARD_V1_DEFINITION, PRODUCT),
    );
    await dataSource.transaction(async (manager) => {
      await records.insertRecheck(manager, {
        tenantId: SEED_IDS.tenant,
        applicationId,
        outcome: parts.outcome,
        score: parts.score,
        grade: parts.grade,
        reasonCodes: parts.reasonCodes,
        loanProductId: current.loanProductId,
        ruleSetId: current.ruleSetId,
        scorecardId: current.scorecardId,
        engineVersion: parts.engineVersion,
        inputs: current.inputs,
        serviceResults: { creditBureau: services.creditBureau, kycAml: services.kycAml },
        evaluation: { ...parts.evaluation },
        supersedesId: current.id,
        sequence: current.sequence + 1,
        recheckedService: service,
        requestedByUserId: SEED_IDS.staff.paoloTan,
        requestedByRole: Role.LoanOfficer,
        idempotencyKey: randomUUID(),
        requestFingerprint: 'f'.repeat(64),
      });
    });
  }

  const approveRequest = (version: number) => ({ version, decision: RecommendDecision.Approve });
  const counterOfferRequest = (version: number) => ({
    version,
    decision: RecommendDecision.CounterOffer,
    amount: '100000.00',
    tenorMonths: 12,
    reasonCode: ReviewReasonCode.Affordability,
    note: 'A lower instalment fits the income.',
  });
  const declineRequest = (version: number) => ({
    version,
    decision: RecommendDecision.Decline,
    reasonCode: ReviewReasonCode.CreditHistory,
    note: 'No bureau file to rely on.',
  });

  async function versionOf(applicationId: string): Promise<number> {
    return (await read.getDetail(paolo, applicationId)).version;
  }

  async function statusOf(applicationId: string): Promise<string> {
    return (await read.getDetail(paolo, applicationId)).status;
  }

  describe('referral-recommendation: Case referred because the bureau was unavailable', () => {
    it('refuses an approval with 409 NOT_APPROVABLE and the exact detail, and the case stays REFERRED', async () => {
      const id = await mariaBureauOutage();
      const version = await versionOf(id);

      const refused = recommendations.recommend(paolo, id, approveRequest(version), randomUUID());

      await expect(refused).rejects.toBeInstanceOf(NotApprovableError);
      await expect(refused).rejects.toMatchObject({
        message: "This case has no risk grade because the credit bureau was unavailable, so it can't be priced or approved yet. Re-check the credit bureau once it is back, or recommend a decline.",
      });
      expect(await statusOf(id)).toBe('REFERRED');
      expect((await read.getDetail(paolo, id)).recommendations).toEqual([]);
    });

    it('refuses a counter-offer with the same detail', async () => {
      const id = await mariaBureauOutage();

      const refused = recommendations.recommend(paolo, id, counterOfferRequest(await versionOf(id)), randomUUID());

      await expect(refused).rejects.toBeInstanceOf(NotApprovableError);
      await expect(refused).rejects.toMatchObject({ message: NOT_APPROVABLE_TEXT.no_grade });
    });

    it('accepts a recommendation to decline with a reason code and a note', async () => {
      const id = await mariaBureauOutage();

      const result = await recommendations.recommend(paolo, id, declineRequest(await versionOf(id)), randomUUID());

      expect(result.replayed).toBe(false);
      const detail = await read.getDetail(paolo, id);
      expect(detail.status).toBe('RECOMMENDED');
      expect(detail.recommendations[0]).toMatchObject({ decision: 'decline', amount: null });
    });

    it('refuses a bureau timeout the same way as an outage', async () => {
      const id = await decideCase(maria({ creditBureau: bureauDown('timeout'), kycAml: kycAvailable('SYN-0001') }));

      const refused = recommendations.recommend(paolo, id, approveRequest(await versionOf(id)), randomUUID());

      await expect(refused).rejects.toMatchObject({ message: NOT_APPROVABLE_TEXT.no_grade });
    });
  });

  describe('referral-recommendation: Case referred because KYC/AML was unavailable', () => {
    it('refuses an approval with 409 NOT_APPROVABLE and the exact detail, on a case that has score 742 and grade A', async () => {
      const id = await mariaKycOutage();
      const detail = await read.getDetail(paolo, id);
      expect(detail.decision).toMatchObject({ score: 742, grade: 'A' });
      expect(detail.decision.reasons.map((reason) => reason.code)).toEqual(['REF_KYC_AML_UNAVAILABLE']);

      const refused = recommendations.recommend(paolo, id, approveRequest(detail.version), randomUUID());

      await expect(refused).rejects.toBeInstanceOf(NotApprovableError);
      await expect(refused).rejects.toMatchObject({
        message: "The sanctions screening did not run because the KYC/AML service was unavailable, so this case can't be approved yet. Re-check KYC/AML once it is back, or recommend a decline.",
      });
      expect(await statusOf(id)).toBe('REFERRED');
    });

    it('refuses a counter-offer too, and still accepts a decline', async () => {
      const id = await mariaKycOutage();
      const version = await versionOf(id);

      await expect(recommendations.recommend(paolo, id, counterOfferRequest(version), randomUUID())).rejects.toMatchObject({
        message: NOT_APPROVABLE_TEXT.screening_not_run,
      });
      await expect(recommendations.recommend(paolo, id, declineRequest(version), randomUUID())).resolves.toMatchObject({ replayed: false });
    });
  });

  describe('referral-recommendation: Re-checked case becomes approvable', () => {
    it('accepts an approval of a bureau-outage case once it is re-checked to score 742 and grade A, and the case is RECOMMENDED', async () => {
      const id = await mariaBureauOutage();
      await expect(recommendations.recommend(paolo, id, approveRequest(await versionOf(id)), randomUUID())).rejects.toBeInstanceOf(NotApprovableError);
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0001'));
      expect((await read.getDetail(paolo, id)).currentDecision).toMatchObject({ score: 742, grade: 'A' });

      const result = await recommendations.recommend(paolo, id, approveRequest(await versionOf(id)), randomUUID());

      expect(result.replayed).toBe(false);
      const detail = await read.getDetail(paolo, id);
      expect(detail.status).toBe('RECOMMENDED');
      expect(detail.recommendations[0]).toMatchObject({ decision: 'approve' });
    });

    it('recommends the terms of the current (re-check) decision', async () => {
      const id = await joelBureauOutage();
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0002'));
      const currentTerms = (await read.getDetail(paolo, id)).currentDecision.recommendedTerms;
      expect(currentTerms).toEqual({ amount: '160000.00', tenorMonths: 24, note: null });

      await recommendations.recommend(paolo, id, approveRequest(await versionOf(id)), randomUUID());

      const stored = (await read.getDetail(paolo, id)).recommendations[0];
      expect(stored?.amount).toBe('160000.00');
      expect(stored?.tenorMonths).toBe(24);
    });

    it('accepts an approval of a KYC/AML-outage case once KYC/AML is re-checked and verified', async () => {
      const id = await mariaKycOutage();
      await recheck(id, 'kyc_aml', kycAvailable('SYN-0001'));

      await recommendations.recommend(paolo, id, approveRequest(await versionOf(id)), randomUUID());

      expect(await statusOf(id)).toBe('RECOMMENDED');
    });

    it('still refuses an approval when the re-check kept the case unapproved because the other service is also down', async () => {
      const id = await decideCase(maria({ creditBureau: bureauDown('outage'), kycAml: kycDown('timeout') }));
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0001'));

      const refused = recommendations.recommend(paolo, id, approveRequest(await versionOf(id)), randomUUID());

      await expect(refused).rejects.toMatchObject({ message: NOT_APPROVABLE_TEXT.screening_not_run });
      expect(await statusOf(id)).toBe('REFERRED');
    });
  });

  describe('automated-decision: Replay of a re-checked decision', () => {
    it('replays the re-check record and matches with outcome AUTO_APPROVED, score 742 and grade A', async () => {
      const id = await mariaBureauOutage();
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0001'));

      const result = await read.replay(paolo, id);

      expect(result.matches).toBe(true);
      expect(result.differences).toEqual([]);
      expect(result.cannotReplayReason).toBeNull();
      expect(result.replayed).toMatchObject({ outcome: 'AUTO_APPROVED', score: 742, grade: 'A', reasonCodes: [] });
      expect(result.stored).toEqual(result.replayed);
    });

    it('still replays the re-check record, not the stored outage, when the replay runs again later', async () => {
      // The service has no port to call, so a bureau set to outage again after the re-check cannot change the answer.
      const id = await mariaBureauOutage();
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0001'));

      const first = await read.replay(paolo, id);
      const second = await read.replay(paolo, id);

      expect(second).toEqual(first);
      expect(second.replayed?.outcome).toBe('AUTO_APPROVED');
    });

    it('replays the stored outage of a case that was never re-checked and matches', async () => {
      const id = await mariaBureauOutage();

      const result = await read.replay(paolo, id);

      expect(result.matches).toBe(true);
      expect(result.replayed).toMatchObject({ outcome: 'REFERRED', score: null, grade: null, reasonCodes: ['REF_BUREAU_UNAVAILABLE'] });
    });

    it('writes no record and no history entry', async () => {
      const id = await mariaBureauOutage();
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0001'));
      const before = await read.getDetail(paolo, id);

      await read.replay(paolo, id);

      const after = await read.getDetail(paolo, id);
      expect(after.decisionRecords).toHaveLength(2);
      expect(after.history).toEqual(before.history);
      expect(after.version).toBe(before.version);
    });
  });

  describe('decision-recheck: A case never re-checked', () => {
    it('reads its automated decision and its current decision as the same record, and lists one decision record', async () => {
      const id = await joelBureauOutage();

      const detail = await read.getDetail(paolo, id);

      expect(detail.decisionRecords).toHaveLength(1);
      const [only] = detail.decisionRecords;
      expect(only).toMatchObject({ kind: 'automated', sequence: 1, supersedesId: null, recheckedService: null, requestedBy: null });
      expect(detail.currentDecision).toMatchObject({
        id: only?.id,
        kind: 'automated',
        sequence: 1,
        outcome: detail.decision.outcome,
        score: detail.decision.score,
        grade: detail.decision.grade,
        recordedAt: detail.decision.recordedAt,
      });
      expect(detail.currentDecision.reasons).toEqual(detail.decision.reasons);
    });

    it('offers no re-check action to a loan officer on a case that answered every service', async () => {
      const id = await decideCase(joel({ creditBureau: bureauAvailable('SYN-0002'), kycAml: kycAvailable('SYN-0002') }));

      const detail = await read.getDetail(paolo, id);

      expect(detail.actions.recheck).toEqual([]);
    });
  });

  describe('decision-recheck: Case list after a re-check', () => {
    it('shows status "REFERRED", grade A and no reason for a bureau-outage case re-checked to no referral reasons', async () => {
      const id = await mariaBureauOutage();
      expect((await read.list(paolo))[0]).toMatchObject({ grade: null, firstReason: 'Credit bureau unavailable (simulated outage): routed to manual review.' });
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0001'));

      const rows = await read.list(paolo);

      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id, applicantName: 'Maria Santos', status: 'REFERRED', grade: 'A', firstReason: null });
    });

    it('reads each case from its own newest record when one case was re-checked and another was not', async () => {
      const rechecked = await mariaBureauOutage();
      const untouched = await joelBureauOutage();
      await recheck(rechecked, 'credit_bureau', bureauAvailable('SYN-0001'));

      const rows = await read.list(paolo);

      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === rechecked)).toMatchObject({ grade: 'A', firstReason: null });
      expect(rows.find((row) => row.id === untouched)).toMatchObject({
        grade: null,
        firstReason: 'Credit bureau unavailable (simulated outage): routed to manual review.',
      });
    });
  });

  describe('decision-recheck: Case list after a re-check that keeps reasons', () => {
    it('shows grade C and the thin-file reason for a bureau-outage case re-checked to the referral band', async () => {
      const id = await joelBureauOutage();
      await recheck(id, 'credit_bureau', bureauAvailable('SYN-0002'));

      const rows = await read.list(paolo);

      expect(rows[0]).toMatchObject({
        id,
        applicantName: 'Joel Reyes',
        status: 'REFERRED',
        grade: 'C',
        firstReason: 'Thin credit bureau file: 1 trade line.',
      });
      const detail = await read.getDetail(paolo, id);
      expect(detail.currentDecision.reasons.map((reason) => reason.code)).toEqual(['REF_THIN_FILE', 'REF_SCORE_BAND']);
      expect(detail.currentDecision.outcome).toBe('REFERRED');
    });
  });
});
