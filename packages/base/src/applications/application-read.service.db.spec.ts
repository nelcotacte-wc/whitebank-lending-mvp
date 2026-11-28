import type { CoreBankingPort, CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  CONSENT_CHANNEL_LABELS,
  CONSENT_TEXT_VERSIONS,
  CONSENT_TYPES,
  ConsentChannel,
  NotFoundError,
  type Principal,
  Role,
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
import { decide, ENGINE_VERSION, toStoredParts } from '../decisioning/engine';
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
import { Recommendation } from '../referral-review/recommendation.entity';
import { RecommendationsRepository } from '../referral-review/recommendations.repository';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { Scorecard } from '../scorecards/scorecard.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import {
  SEED_PERSONAL_LOAN_V1,
  SEED_RULE_SET_V1_DEFINITION,
  SEED_SCORECARD_V1_DEFINITION,
} from '../seed/seed-data';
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

const NO_CORE = {
  findLoanAccount: () => Promise.reject(new Error('The core must not be read for a case with no booked account')),
} as unknown as CoreBankingPort;

const NO_TIMEOUT_MARKER = 'unused';
void NO_TIMEOUT_MARKER;

const principal = (role: Role, userId: string, displayName: string): Principal => ({
  userId,
  tenantId: SEED_IDS.tenant,
  displayName,
  role,
  console: role === Role.TenantAdmin ? 'admin' : 'backoffice',
});

const paolo = principal(Role.LoanOfficer, SEED_IDS.staff.paoloTan, 'Paolo Tan');
const rina = principal(Role.Approver, SEED_IDS.staff.rinaAquino, 'Rina Aquino');
const marco = principal(Role.LoanOperations, SEED_IDS.staff.marcoBautista, 'Marco Bautista');
const ella = principal(Role.LoanOperationsSupervisor, SEED_IDS.staff.ellaReyes, 'Ella Reyes');
const leo = principal(Role.TenantAdmin, SEED_IDS.staff.leoSantiago, 'Leo Santiago');

const BUREAU_BY_REF: Readonly<Record<string, Omit<CreditBureauReport, 'simulated' | 'provider' | 'producedAt'>>> = {
  'SYN-0001': { reference: 'SIM-CB-0001', fileDepth: 'full', tradeLines: 6, creditHistoryYears: 7, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
  'SYN-0002': { reference: 'SIM-CB-0002', fileDepth: 'thin', tradeLines: 1, creditHistoryYears: 0, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
  'SYN-0003': { reference: 'SIM-CB-0003', fileDepth: 'full', tradeLines: 4, creditHistoryYears: 9, existingDefault: false, recentMissedPayment: false, monthlyObligations: '18000.00' },
};

/** A failed bureau call as the record stores it. */
function bureauDown(cause: 'outage' | 'timeout'): BureauOutcome {
  return { status: 'unavailable', cause, simulated: true, provider: 'Simulated Credit Bureau', at: '2026-11-28T01:00:00.000Z' };
}

function bureauAvailable(customerRef: string): BureauOutcome {
  const fixture = BUREAU_BY_REF[customerRef];
  if (!fixture) {
    throw new Error(`No bureau fixture for ${customerRef}`);
  }
  return {
    status: 'available',
    result: { simulated: true, provider: 'Simulated Credit Bureau', producedAt: '2026-11-28T01:00:00.000Z', ...fixture },
  };
}

function kycAvailable(customerRef: string, sanctions: boolean): KycAmlOutcome {
  const result: KycAmlResult = {
    simulated: true,
    provider: 'Simulated KYC/AML Service',
    reference: `SIM-KYC-${customerRef.slice(-4)}`,
    producedAt: '2026-11-28T01:00:00.000Z',
    identityVerified: true,
    sanctionsMatch: sanctions ? { list: 'Simulated sanctions list', entryName: 'SIMULATED WATCHLIST ENTRY 0003' } : null,
  };
  return { status: 'available', result };
}

interface CaseSpec {
  readonly applicantId: string;
  readonly customerRef: string;
  readonly employmentType: 'employed' | 'self_employed';
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declared: string;
  readonly verified: string;
  readonly services: DecisionInput['services'];
  /** When set, the stored score is replaced by this value, to make a record that replay cannot reproduce. */
  readonly tamperScore?: number;
}

describe('ApplicationReadService (loan-applications and automated-decision specs, database)', () => {
  let dataSource: DataSource;
  let lifecycle: ApplicationLifecycle;
  let service: ApplicationReadService;
  let keySeed = 0;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    const applications = new ApplicationsRepository(dataSource.getRepository(Application));
    const events = new CaseEventsRepository(dataSource.getRepository(CaseEvent));
    lifecycle = new ApplicationLifecycle(applications, events);
    service = new ApplicationReadService(
      applications,
      new ApplicationConsentsRepository(dataSource.getRepository(ApplicationConsent)),
      events,
      new DecisionRecordsRepository(dataSource.getRepository(DecisionRecord)),
      new StaffUsersRepository(dataSource.getRepository(StaffUser)),
      new ScorecardsRepository(dataSource.getRepository(Scorecard)),
      new ProductsRepository(dataSource.getRepository(LoanProduct)),
      dataSource.getRepository(Applicant),
      dataSource.getRepository(RuleSet),
      new RecommendationsRepository(dataSource.getRepository(Recommendation)),
      new ApprovalDecisionsRepository(dataSource.getRepository(ApprovalDecision)),
      new ApprovalAuthoritiesRepository(dataSource.getRepository(ApprovalAuthority)),
      dataSource.getRepository(LoanProductGradeRate),
      new OffersRepository(dataSource.getRepository(Offer)),
      new OfferAcceptancesRepository(dataSource.getRepository(OfferAcceptance)),
      new BookingsRepository(dataSource.getRepository(Booking)),
      new BookingChecksRepository(dataSource.getRepository(BookingCheck)),
      new BookingAttemptsRepository(dataSource.getRepository(BookingAttempt)),
      // No case here is booked, so the core is never asked; a call would be a defect.
      new LoanAccountReader(NO_CORE, 1000),
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
  });

  /** Creates and decides a case the way submit does, but through repositories, in one transaction. */
  async function decideCase(spec: CaseSpec): Promise<{ id: string; reference: string }> {
    keySeed += 1;
    const input: DecisionInput = {
      application: {
        amount: spec.amount,
        tenorMonths: spec.tenorMonths,
        declaredMonthlyIncome: spec.declared,
        verifiedMonthlyIncome: spec.verified,
        employmentType: spec.employmentType,
        ageYears: 30,
        decisionDate: '2026-11-28',
      },
      services: spec.services,
    };
    const result = decide(input, SEED_RULE_SET_V1_DEFINITION, SEED_SCORECARD_V1_DEFINITION, {
      minAmount: SEED_PERSONAL_LOAN_V1.minAmount,
      autoApprovalLimit: SEED_PERSONAL_LOAN_V1.autoApprovalLimit,
    });
    const parts = toStoredParts(result);
    const outcome = parts.outcome;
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
      await new DecisionRecordsRepository(dataSource.getRepository(DecisionRecord)).insertRecord(manager, {
        tenantId: SEED_IDS.tenant,
        applicationId,
        outcome,
        score: spec.tamperScore ?? parts.score,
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
        to: outcome,
        actor: { type: 'system' },
        expectedVersion: submitted.version,
        reason: 'Automated decision recorded.',
      });
      return { id: applicationId, reference: created.application.reference };
    });
  }

  const joel = (): CaseSpec => ({
    applicantId: SEED_IDS.applicants.joelReyes,
    customerRef: 'SYN-0002',
    employmentType: 'employed',
    amount: '200000.00',
    tenorMonths: 24,
    declared: '40000.00',
    verified: '40000.00',
    services: { creditBureau: bureauAvailable('SYN-0002'), kycAml: kycAvailable('SYN-0002', false) },
  });

  const maria = (): CaseSpec => ({
    applicantId: SEED_IDS.applicants.mariaSantos,
    customerRef: 'SYN-0001',
    employmentType: 'employed',
    amount: '150000.00',
    tenorMonths: 24,
    declared: '85000.00',
    verified: '85000.00',
    services: { creditBureau: bureauAvailable('SYN-0001'), kycAml: kycAvailable('SYN-0001', false) },
  });

  const ramon = (): CaseSpec => ({
    applicantId: SEED_IDS.applicants.ramonCruz,
    customerRef: 'SYN-0003',
    employmentType: 'self_employed',
    amount: '100000.00',
    tenorMonths: 12,
    declared: '70000.00',
    verified: '70000.00',
    services: { creditBureau: bureauAvailable('SYN-0003'), kycAml: kycAvailable('SYN-0003', true) },
  });

  async function setStatus(id: string, status: string): Promise<void> {
    await dataSource.query('UPDATE applications SET status = $1 WHERE id = $2', [status, id]);
  }

  describe('formOptions (loan-applications: Form options for the loan officer)', () => {
    it('gives the six seeded applicants with SYN- references and personal loan v1 with its limits', async () => {
      const options = await service.formOptions(paolo);

      expect(options.applicants.map((a) => a.displayName).sort()).toEqual([
        'Joel Reyes',
        'Liza Navarro',
        'Maria Santos',
        'Nico Villareal',
        'Rafael Gomez',
        'Ramon Cruz',
      ]);
      expect(options.applicants.every((a) => a.customerReference.startsWith('SYN-'))).toBe(true);
      expect(options.product).toEqual({
        code: 'PL',
        name: 'Personal loan',
        version: 1,
        label: 'Personal loan v1',
        minAmount: '20000.00',
        maxAmount: '500000.00',
        minTenorMonths: 6,
        maxTenorMonths: 36,
      });
    });

    it('offers the newest product version when a later one exists', async () => {
      await dataSource.query(
        `INSERT INTO loan_products (tenant_id, code, version, name, min_amount, max_amount, auto_approval_limit,
                                    min_tenor_months, max_tenor_months, processing_fee_rate)
         VALUES ($1, 'PL', 2, 'Personal loan', 25000.00, 600000.00, 300000.00, 6, 48, 2.0000)`,
        [SEED_IDS.tenant],
      );

      const { product } = await service.formOptions(paolo);

      expect(product).toMatchObject({ version: 2, label: 'Personal loan v2', minAmount: '25000.00', maxAmount: '600000.00', maxTenorMonths: 48 });
    });
  });

  describe('list and role views (loan-applications: Each role sees only the cases in its view)', () => {
    it('lists every case for the loan officer, newest first, with grade and first reason', async () => {
      const first = await decideCase(joel());
      const second = await decideCase(maria());
      const third = await decideCase(ramon());

      const rows = await service.list(paolo);

      expect(rows.map((row) => row.id)).toEqual([third.id, second.id, first.id]);
      const joelRow = rows[2];
      expect(joelRow).toMatchObject({
        reference: first.reference,
        applicantName: 'Joel Reyes',
        customerReference: 'SYN-0002',
        amount: '200000.00',
        tenorMonths: 24,
        status: 'REFERRED',
        grade: 'C',
        firstReason: 'Thin credit bureau file: 1 trade line.',
      });
      expect(rows[1]).toMatchObject({ status: 'AUTO_APPROVED', grade: 'A', firstReason: null });
      expect(rows[0]).toMatchObject({
        status: 'AUTO_DECLINED',
        grade: null,
        firstReason: 'Possible match on the simulated sanctions list.',
      });
    });

    it('lists nothing for the approver and loan operations while no case is in their view', async () => {
      await decideCase(joel());
      await decideCase(maria());

      expect(await service.list(rina)).toEqual([]);
      expect(await service.list(marco)).toEqual([]);
      expect(await service.list(ella)).toEqual([]);
    });

    it('lists a case for the approver once it is RECOMMENDED, and for loan operations once it is BOOKED', async () => {
      const joelCase = await decideCase(joel());
      const mariaCase = await decideCase(maria());
      await setStatus(joelCase.id, 'RECOMMENDED');
      await setStatus(mariaCase.id, 'BOOKED');

      expect((await service.list(rina)).map((row) => row.id)).toEqual([joelCase.id]);
      expect((await service.list(marco)).map((row) => row.id)).toEqual([mariaCase.id]);
      expect((await service.list(ella)).map((row) => row.id)).toEqual([mariaCase.id]);
      expect(await service.list(paolo)).toHaveLength(2);
    });

    it('lists nothing for the tenant administrator, who has no case view', async () => {
      await decideCase(joel());

      expect(await service.list(leo)).toEqual([]);
    });

    it('does not list another tenant\'s cases', async () => {
      await decideCase(joel());

      expect(await service.list({ ...paolo, tenantId: '00000000-0000-4000-8000-0000000000ff' })).toEqual([]);
    });

    it('returns at most 200 rows', async () => {
      await dataSource.query(
        `INSERT INTO applications (tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id,
                                   amount, tenor_months, declared_monthly_income, verified_monthly_income, status,
                                   submission_key, submission_fingerprint, created_by)
         SELECT $1, $2, $3, 'PL', $4, $5, 150000.00, 24, 85000.00, 85000.00, 'AUTO_DECLINED',
                gen_random_uuid(), 'f', $6
         FROM generate_series(1, 205)`,
        [
          SEED_IDS.tenant,
          SEED_IDS.applicants.mariaSantos,
          SEED_IDS.personalLoanV1,
          SEED_IDS.ruleSetV1,
          SEED_IDS.scorecardV1,
          SEED_IDS.staff.paoloTan,
        ],
      );

      const rows = await service.list(paolo);

      expect(rows).toHaveLength(200);
      expect(rows.every((row) => row.firstReason === null && row.grade === null)).toBe(true);
    });
  });

  describe('listBookingExceptions (loan-booking: Loan operations finds failed bookings in the booking exceptions list)', () => {
    async function casesIn(statuses: readonly string[]): Promise<Record<string, string>> {
      const ids: Record<string, string> = {};
      // One open case per applicant, so each case is for another seeded applicant.
      const applicantIds = Object.values(SEED_IDS.applicants);
      for (const [index, status] of statuses.entries()) {
        const created = await decideCase({ ...joel(), applicantId: applicantIds[index] ?? SEED_IDS.applicants.joelReyes });
        await setStatus(created.id, status);
        ids[status] = created.id;
      }
      return ids;
    }

    it('lists the BOOKING_FAILED and BOOKED cases only, for loan operations and the supervisor, newest first', async () => {
      const ids = await casesIn(['BOOKING_FAILED', 'BOOKING_PENDING_CHECK', 'BOOKED', 'DISBURSED']);

      for (const user of [marco, ella]) {
        const rows = await service.listBookingExceptions(user);
        expect(rows.map((row) => row.id)).toEqual([ids['BOOKED'], ids['BOOKING_FAILED']]);
      }
    });

    it('words a BOOKED case with no payout attempt as "Booked, payout not started" with no cause', async () => {
      const ids = await casesIn(['BOOKED']);

      const [row] = await service.listBookingExceptions(marco);

      expect(row).toMatchObject({ id: ids['BOOKED'], status: 'BOOKED', bookingException: { kind: 'payout_not_started', label: 'Booked, payout not started', cause: null } });
    });

    it('labels a BOOKING_FAILED row "Booking failed"', async () => {
      const ids = await casesIn(['BOOKING_FAILED']);

      const [row] = await service.listBookingExceptions(ella);

      expect(row).toMatchObject({ id: ids['BOOKING_FAILED'], status: 'BOOKING_FAILED', bookingException: { kind: 'booking_failed', label: 'Booking failed' } });
    });

    it('lists the exceptions within the loan officer view too, and nothing for the approver or the tenant administrator', async () => {
      const ids = await casesIn(['BOOKING_FAILED', 'RECOMMENDED', 'DISBURSED']);

      expect((await service.listBookingExceptions(paolo)).map((row) => row.id)).toEqual([ids['BOOKING_FAILED']]);
      expect(await service.listBookingExceptions(rina)).toEqual([]);
      expect(await service.listBookingExceptions(leo)).toEqual([]);
    });

    it('does not list another tenant\'s cases', async () => {
      await casesIn(['BOOKING_FAILED']);

      expect(await service.listBookingExceptions({ ...marco, tenantId: '00000000-0000-4000-8000-0000000000ff' })).toEqual([]);
    });

    it('listForView chooses the booking exceptions for the view and the plain role view for none', async () => {
      const ids = await casesIn(['BOOKED', 'DISBURSED']);

      const exceptions = await service.listForView(marco, 'booking-exceptions');
      const plain = await service.listForView(marco, undefined);

      expect(exceptions.map((row) => row.id)).toEqual([ids['BOOKED']]);
      expect(exceptions[0]).toHaveProperty('bookingException');
      expect(plain.map((row) => row.id)).toEqual([ids['DISBURSED'], ids['BOOKED']]);
      expect(plain[0]).not.toHaveProperty('bookingException');
    });

    it('leaves the plain list unchanged: no bookingException on its rows', async () => {
      await casesIn(['BOOKED']);

      const [row] = await service.list(marco);

      expect(row).not.toHaveProperty('bookingException');
    });
  });

  describe('getDetail (design D8: 404 versus 403)', () => {
    it('is 404 for an unknown id', async () => {
      await expect(service.getDetail(paolo, '00000000-0000-4000-8000-0000000000aa')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('is 404 for a case in another tenant, whatever the role', async () => {
      const { id } = await decideCase(joel());

      await expect(service.getDetail({ ...paolo, tenantId: '00000000-0000-4000-8000-0000000000ff' }, id)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('is 403 ROLE_NOT_ALLOWED with the stage wording for a REFERRED case and an approver', async () => {
      const { id } = await decideCase(joel());

      const refusal = await service.getDetail(rina, id).catch((error: unknown) => error);

      expect(refusal).toMatchObject({
        code: 'ROLE_NOT_ALLOWED',
        detail: "Your role (Approver) can't open this case at its current stage.",
      });
    });

    it.each([
      ['loan operations', marco, "Your role (Loan operations) can't open this case at its current stage."],
      ['the supervisor', ella, "Your role (Loan operations supervisor) can't open this case at its current stage."],
      ['the tenant administrator', leo, "Your role (Tenant administrator) can't open this case at its current stage."],
    ])('is 403 for %s on a REFERRED case', async (_label, user, detail) => {
      const { id } = await decideCase(joel());

      await expect(service.getDetail(user, id)).rejects.toMatchObject({ code: 'ROLE_NOT_ALLOWED', detail });
    });

    describe('getDetailAfterReturn (design D7: the return exception holds only while the return is the latest move)', () => {
      const benUserId = SEED_IDS.staff.benCastro;
      const ben = principal(Role.Approver, benUserId, 'Ben Castro');
      const UNKNOWN_DECISION = '00000000-0000-4000-8000-0000000000bb';

      async function insertRecommendation(applicationId: string, sequence: number): Promise<string> {
        const rows: { id: string }[] = await dataSource.query(
          `INSERT INTO recommendations (tenant_id, application_id, sequence, recommender_id, decision, amount, tenor_months,
                                        matches_automated, reason_code, note, idempotency_key, request_fingerprint)
           VALUES ($1, $2, $3, $4, 'counter_offer', 120000.00, 36, false, 'RVW_AFFORDABILITY', 'Synthetic note.', gen_random_uuid(), 'f')
           RETURNING id`,
          [SEED_IDS.tenant, applicationId, sequence, SEED_IDS.staff.paoloTan],
        );
        return rows[0]?.id ?? '';
      }

      async function insertDecision(
        applicationId: string,
        recommendationId: string,
        approverId: string,
        kind: 'return' | 'decline',
      ): Promise<string> {
        const rows: { id: string }[] = await dataSource.query(
          `INSERT INTO approval_decisions (tenant_id, application_id, recommendation_id, approver_id, decision, reason_code, note,
                                           idempotency_key, request_fingerprint)
           VALUES ($1, $2, $3, $4, $5, $6, 'Synthetic note.', gen_random_uuid(), 'f')
           RETURNING id`,
          [SEED_IDS.tenant, applicationId, recommendationId, approverId, kind, kind === 'decline' ? 'RVW_AFFORDABILITY' : null],
        );
        return rows[0]?.id ?? '';
      }

      /** A REFERRED case with one recommendation and Rina's return of it as the newest decision. */
      async function returnedByRina(): Promise<{ id: string; recommendationId: string; decisionId: string }> {
        const { id } = await decideCase(joel());
        const recommendationId = await insertRecommendation(id, 1);
        const decisionId = await insertDecision(id, recommendationId, rina.userId, 'return');
        return { id, recommendationId, decisionId };
      }

      it('reads the REFERRED case for the approver whose return is the newest decision, without the case-view filter', async () => {
        const { id, decisionId } = await returnedByRina();

        const detail = await service.getDetailAfterReturn(rina, id, decisionId);

        expect(detail.status).toBe('REFERRED');
        expect(detail.approverDecisions[0]).toMatchObject({ decision: 'return' });
        await expect(service.getDetail(rina, id)).rejects.toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
      });

      it('is 403 ROLE_NOT_ALLOWED when the return was made by another approver', async () => {
        const { id, decisionId } = await returnedByRina();

        await expect(service.getDetailAfterReturn(ben, id, decisionId)).rejects.toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
      });

      it("is 403 when a later decision is the newest, even though the earlier return was this approver's", async () => {
        const { id, decisionId } = await returnedByRina();
        const second = await insertRecommendation(id, 2);
        await insertDecision(id, second, benUserId, 'return');

        await expect(service.getDetailAfterReturn(rina, id, decisionId)).rejects.toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
      });

      it('is 403 when a recommendation newer than the return exists, and carries nothing of the case', async () => {
        const { id, decisionId } = await returnedByRina();
        await insertRecommendation(id, 2);

        const refusal = await service.getDetailAfterReturn(rina, id, decisionId).catch((error: unknown) => error);

        expect(refusal).toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
        expect(JSON.stringify(refusal)).not.toContain('Synthetic note.');
      });

      it('is 403 when the newest decision is not a return, even in REFERRED', async () => {
        const { id, recommendationId } = await returnedByRina();
        const declineId = await insertDecision(id, recommendationId, rina.userId, 'decline');

        await expect(service.getDetailAfterReturn(rina, id, declineId)).rejects.toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
      });

      it("is 403 for a decision id that is not the application's newest decision", async () => {
        const { id } = await returnedByRina();

        await expect(service.getDetailAfterReturn(rina, id, UNKNOWN_DECISION)).rejects.toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
      });

      it('is 403 for a REFERRED case with no approver decision at all', async () => {
        const { id } = await decideCase(joel());

        await expect(service.getDetailAfterReturn(rina, id, UNKNOWN_DECISION)).rejects.toMatchObject({ code: 'ROLE_NOT_ALLOWED' });
      });

      it("answers through the normal read when the case is back in the approver's view", async () => {
        const { id, decisionId } = await returnedByRina();
        await setStatus(id, 'RECOMMENDED');

        const detail = await service.getDetailAfterReturn(rina, id, decisionId);

        expect(detail.status).toBe('RECOMMENDED');
      });

      it('keeps the tenant scope: 404 for another tenant or an unknown id', async () => {
        const { id, decisionId } = await returnedByRina();

        await expect(
          service.getDetailAfterReturn({ ...rina, tenantId: '00000000-0000-4000-8000-0000000000ff' }, id, decisionId),
        ).rejects.toBeInstanceOf(NotFoundError);
        await expect(
          service.getDetailAfterReturn(rina, '00000000-0000-4000-8000-0000000000aa', decisionId),
        ).rejects.toBeInstanceOf(NotFoundError);
      });
    });

    it('opens a case for the approver once it is in her view', async () => {
      const { id } = await decideCase(joel());
      await setStatus(id, 'RECOMMENDED');

      const detail = await service.getDetail(rina, id);

      expect(detail.status).toBe('RECOMMENDED');
      expect(detail.reference).toMatch(/^APP-\d+$/);
    });

    it('shows no loan account and no disbursement for a case with no booking, without asking the core', async () => {
      const { id } = await decideCase(joel());

      const detail = await service.getDetail(paolo, id);

      expect(detail.loanAccount).toBeNull();
      expect(detail.disbursement).toBeNull();
      expect(detail.recordsAgree).toBeNull();
    });

    it('shows the referred case as Paolo Tan sees it (the case page contents)', async () => {
      const { id, reference } = await decideCase(joel());

      const detail = await service.getDetail(paolo, id);

      expect(detail).toMatchObject({
        id,
        reference,
        status: 'REFERRED',
        version: 3,
        productLabel: 'Personal loan v1',
        amount: '200000.00',
        tenorMonths: 24,
        declaredMonthlyIncome: '40000.00',
        verifiedMonthlyIncome: '40000.00',
        applicant: { id: SEED_IDS.applicants.joelReyes, displayName: 'Joel Reyes', customerReference: 'SYN-0002', ageYears: 30 },
      });
      expect(detail.consents.map((c) => c.type).sort()).toEqual([...CONSENT_TYPES].sort());
      for (const consent of detail.consents) {
        expect(consent).toMatchObject({
          textVersion: 'v1',
          channel: 'branch_assisted',
          recordedBy: 'Paolo Tan',
        });
      }
      expect(CONSENT_CHANNEL_LABELS.branch_assisted).toBe('branch-assisted');
    });

    it('builds the decision view from the record: reasons, simulated services, rules, breakdown, terms, versions', async () => {
      const { id } = await decideCase(joel());

      const { decision } = await service.getDetail(paolo, id);

      expect(decision.outcome).toBe('REFERRED');
      expect(decision.score).toBe(612);
      expect(decision.grade).toBe('C');
      expect(decision.reasons).toEqual([
        { code: 'REF_THIN_FILE', text: 'Thin credit bureau file: 1 trade line.' },
        { code: 'REF_SCORE_BAND', text: 'Score 612 is in the referral band (600–699).' },
      ]);
      expect(decision.recommendedTerms).toEqual({ amount: '160000.00', tenorMonths: 24, note: null });
      expect(decision.inputs).toMatchObject({ amount: '200000.00', tenorMonths: 24, ageYears: 30, decisionDate: '2026-11-28' });
      expect(decision.versions).toEqual({
        product: 'Personal loan v1',
        ruleSet: 'v1',
        scorecard: 'v1',
        engine: ENGINE_VERSION,
      });
      expect(decision.services.map((s) => [s.service, s.serviceName, s.simulated, s.availability])).toEqual([
        ['credit_bureau', 'Credit bureau', true, 'available'],
        ['kyc_aml', 'KYC/AML screening', true, 'available'],
      ]);
      expect(decision.services[0]).toMatchObject({
        provider: 'Simulated Credit Bureau',
        reference: 'SIM-CB-0002',
        cause: null,
        details: { fileDepth: 'thin', tradeLines: 1 },
      });
      expect(decision.derived.debtToIncome).toMatch(/^0\.3/);
      expect(decision.rules.length).toBeGreaterThan(0);
      expect(decision.rules.map((rule) => rule.result)).toEqual(expect.arrayContaining(['pass', 'warn']));
      expect(decision.scoreBreakdown?.total).toBe(612);
      expect(decision.scoreBreakdown?.lines.length).toBeGreaterThan(0);
      expect(decision.recordedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('shows a declined case as Not scored with the sanctions match labelled simulated', async () => {
      const { id } = await decideCase(ramon());

      const { decision } = await service.getDetail(paolo, id);

      expect(decision).toMatchObject({ outcome: 'AUTO_DECLINED', score: null, grade: null, scoreBreakdown: null, recommendedTerms: null });
      expect(decision.reasons).toEqual([{ code: 'KO_SANCTIONS', text: 'Possible match on the simulated sanctions list.' }]);
      const kyc = decision.services.find((s) => s.service === 'kyc_aml');
      expect(kyc).toMatchObject({
        simulated: true,
        serviceName: 'KYC/AML screening',
        details: { sanctionsMatch: true, sanctionsEntry: 'SIMULATED WATCHLIST ENTRY 0003' },
      });
    });

    it('shows a failed service as unavailable with its cause and no result fields', async () => {
      const { id } = await decideCase({
        ...maria(),
        services: { creditBureau: bureauDown('outage'), kycAml: kycAvailable('SYN-0001', false) },
      });

      const { decision } = await service.getDetail(paolo, id);

      expect(decision.reasons).toEqual([
        { code: 'REF_BUREAU_UNAVAILABLE', text: 'Credit bureau unavailable (simulated outage): routed to manual review.' },
      ]);
      expect(decision.services[0]).toMatchObject({
        service: 'credit_bureau',
        serviceName: 'Credit bureau',
        simulated: true,
        availability: 'unavailable',
        cause: 'outage',
        reference: null,
        details: {},
      });
      expect(decision.score).toBeNull();
    });

    it('does not expose a staff user\'s email or password hash anywhere in the detail', async () => {
      const { id } = await decideCase(joel());

      const text = JSON.stringify(await service.getDetail(paolo, id));

      expect(text).not.toMatch(/whitebank\.test|password|\$2[aby]\$/i);
    });
  });

  describe('history mapping (application-lifecycle: Created and decided application has three entries in order)', () => {
    it('lists the history newest first, system rows as "System (automated decision)", staff rows by name and role label', async () => {
      const { id } = await decideCase(joel());

      const { history } = await service.getDetail(paolo, id);

      expect(history.map((entry) => entry.sequence)).toEqual([3, 2, 1]);
      expect(history[0]).toMatchObject({
        sequence: 3,
        actor: { kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' },
        fromStatus: 'SUBMITTED',
        toStatus: 'REFERRED',
        reason: 'Automated decision recorded.',
      });
      expect(history[1]).toMatchObject({
        actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
        fromStatus: 'DRAFT',
        toStatus: 'SUBMITTED',
      });
      expect(history[2]).toMatchObject({
        actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
        fromStatus: null,
        toStatus: 'DRAFT',
        reason: 'Application captured.',
      });
      for (const entry of history) {
        expect(entry.occurredAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(entry.changes).toEqual({ before: {}, after: {} });
      }
    });
  });

  describe('replay (automated-decision: A replay check reproduces the stored decision)', () => {
    it('matches on a decided case with the same outcome, score, grade, reasons and terms', async () => {
      const { id } = await decideCase(joel());

      const result = await service.replay(paolo, id);

      expect(result.matches).toBe(true);
      expect(result.differences).toEqual([]);
      expect(result.cannotReplayReason).toBeNull();
      expect(result.engineVersion).toBe(ENGINE_VERSION);
      expect(result.versions).toEqual({ product: 'Personal loan v1', ruleSet: 'v1', scorecard: 'v1', engine: ENGINE_VERSION });
      expect(result.replayed).toEqual(result.stored);
      expect(result.replayed).toMatchObject({
        outcome: 'REFERRED',
        score: 612,
        grade: 'C',
        reasonCodes: ['REF_THIN_FILE', 'REF_SCORE_BAND'],
        recommendedAmount: '160000.00',
        recommendedTenorMonths: 24,
      });
    });

    it('uses the scorecard version the decision used after a scorecard v2 with different points is added', async () => {
      const { id } = await decideCase(maria());
      const v2 = { ...SEED_SCORECARD_V1_DEFINITION, basePoints: 300 };
      await dataSource.query(
        `INSERT INTO scorecards (tenant_id, loan_product_id, version, definition) VALUES ($1, $2, 'v2', $3::jsonb)`,
        [SEED_IDS.tenant, SEED_IDS.personalLoanV1, JSON.stringify(v2)],
      );

      const result = await service.replay(paolo, id);

      expect(result.matches).toBe(true);
      expect(result.versions.scorecard).toBe('v1');
      expect(result.replayed?.score).toBe(742);
    });

    it('replays a stored outage without calling any service and matches', async () => {
      const { id } = await decideCase({
        ...maria(),
        services: { creditBureau: bureauDown('timeout'), kycAml: kycAvailable('SYN-0001', false) },
      });

      const result = await service.replay(paolo, id);

      expect(result.matches).toBe(true);
      expect(result.replayed).toMatchObject({ outcome: 'REFERRED', reasonCodes: ['REF_BUREAU_UNAVAILABLE'], score: null });
    });

    it('reports no match and lists each differing field when the stored score differs from what the inputs produce', async () => {
      const { id } = await decideCase({ ...joel(), tamperScore: 650 });

      const result = await service.replay(paolo, id);

      expect(result.matches).toBe(false);
      expect(result.differences).toEqual([{ field: 'score', stored: '650', replayed: '612' }]);
    });

    it('refuses a role that cannot see the case with 403 ROLE_NOT_ALLOWED', async () => {
      const { id } = await decideCase(joel());

      await expect(service.replay(rina, id)).rejects.toMatchObject({
        code: 'ROLE_NOT_ALLOWED',
        detail: "Your role (Approver) can't open this case at its current stage.",
      });
    });

    it('is 404 for an unknown case and for another tenant\'s case', async () => {
      const { id } = await decideCase(joel());

      await expect(service.replay(paolo, '00000000-0000-4000-8000-0000000000aa')).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        service.replay({ ...paolo, tenantId: '00000000-0000-4000-8000-0000000000ff' }, id),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('writes no history and no record', async () => {
      const { id } = await decideCase(joel());
      const count = async (): Promise<string> => {
        const [row] = await dataSource.query(
          `SELECT (SELECT count(*) FROM case_events) AS events, (SELECT count(*) FROM decision_records) AS records`,
        );
        return JSON.stringify(row);
      };
      const before = await count();

      await service.replay(paolo, id);
      await service.getDetail(paolo, id);

      expect(await count()).toBe(before);
    });
  });
});
