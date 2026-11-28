import { randomUUID } from 'node:crypto';
import { toDecimal } from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { BookingAttempt } from './booking-attempt.entity';
import { BOOKING_ATTEMPT_REQUEST_CONSTRAINT, BookingAttemptsRepository } from './booking-attempts.repository';
import { BookingCheck } from './booking-check.entity';
import { BookingChecksRepository } from './booking-checks.repository';
import { BookingRequestKeys } from './booking-request-keys';
import { BookingRequestOutcome } from './booking-request-outcome.entity';
import { BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT, BookingRequestOutcomesRepository } from './booking-request-outcomes.repository';
import { Booking } from './booking.entity';
import { BookingsRepository } from './bookings.repository';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';

type Row = Record<string, unknown>;

/** Round trips one row of each booking table through its entity and repository (design D2; task 3.2). */
describe('booking entities and repositories round-trip against the migrated schema (loan-booking and loan-disbursement specs)', () => {
  let owner: DataSource;
  let bookings: BookingsRepository;
  let checks: BookingChecksRepository;
  let attempts: BookingAttemptsRepository;
  let outcomes: BookingRequestOutcomesRepository;
  let keys: BookingRequestKeys;

  beforeAll(async () => {
    owner = await connectTestDatabase();
    await truncateAll(owner);
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });
    bookings = new BookingsRepository(owner.getRepository(Booking));
    checks = new BookingChecksRepository(owner.getRepository(BookingCheck));
    attempts = new BookingAttemptsRepository(owner.getRepository(BookingAttempt));
    outcomes = new BookingRequestOutcomesRepository(owner.getRepository(BookingRequestOutcome));
    keys = new BookingRequestKeys(owner.getRepository(Booking), owner.getRepository(BookingCheck), owner.getRepository(BookingAttempt));
  });

  afterAll(async () => {
    await owner.destroy();
  });

  beforeEach(async () => {
    // TRUNCATE bypasses the immutability triggers; the cascade reaches every child table.
    await owner.query('TRUNCATE applications CASCADE');
  });

  async function insertRow(table: string, values: Row): Promise<string> {
    const columns = Object.keys(values);
    const rows: { id: string }[] = await owner.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING id`,
      columns.map((column) => values[column]),
    );
    const [first] = rows;
    if (first === undefined) {
      throw new Error(`Insert into ${table} returned no row`);
    }
    return first.id;
  }

  /** Maria Santos's auto-approved case at grade A with an offer for 150000.00 over 24 months, accepted: ready to book. */
  async function acceptedCase(tenantId: string = SEED_IDS.tenant, applicantId: string = SEED_IDS.applicants.mariaSantos): Promise<{ applicationId: string; offerId: string }> {
    const applicationId = await insertRow('applications', {
      tenant_id: tenantId,
      applicant_id: applicantId,
      loan_product_id: SEED_IDS.personalLoanV1,
      product_code: 'PL',
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      amount: '150000.00',
      tenor_months: 24,
      declared_monthly_income: '85000.00',
      verified_monthly_income: '85000.00',
      status: 'OFFER_ACCEPTED',
      submission_key: randomUUID(),
      submission_fingerprint: 'synthetic-fingerprint',
      created_by: SEED_IDS.staff.paoloTan,
    });
    await insertRow('decision_records', {
      tenant_id: tenantId,
      application_id: applicationId,
      outcome: 'AUTO_APPROVED',
      grade: 'A',
      reason_codes: [],
      loan_product_id: SEED_IDS.personalLoanV1,
      rule_set_id: SEED_IDS.ruleSetV1,
      scorecard_id: SEED_IDS.scorecardV1,
      engine_version: 'test-engine-1',
      inputs: '{}',
      service_results: '{}',
      evaluation: JSON.stringify({ recommendedTerms: { amount: '150000.00', tenorMonths: 24, note: null } }),
    });
    const offerId = await insertRow('offers', {
      tenant_id: tenantId,
      application_id: applicationId,
      basis: 'recommended_terms',
      approval_decision_id: null,
      amount: '150000.00',
      tenor_months: 24,
      grade: 'A',
      monthly_add_on_rate: '1.2000',
      processing_fee_rate: '2.0000',
      interest: '43200.00',
      total_of_payments: '193200.00',
      processing_fee: '3000.00',
      regular_instalment: '8050.00',
      final_instalment: '8050.00',
      instalment_count: 24,
      value_date: '2026-12-01',
      maturity_date: '2028-12-01',
      schedule: JSON.stringify(Array.from({ length: 24 }, (_, index) => ({ number: index + 1 }))),
      quote_provider: 'Simulated core banking',
      quote_reference: 'SIM-QT-0001',
      simulated: true,
      prepared_by: SEED_IDS.staff.paoloTan,
    });
    await insertRow('offer_acceptances', {
      tenant_id: tenantId,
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
      idempotency_key: randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
    });
    return { applicationId, offerId };
  }

  it('stores and reads back a booking, its check, its attempts and a request outcome', async () => {
    const { applicationId, offerId } = await acceptedCase();
    const bookingKey = randomUUID();
    const disbursementKey = randomUUID();
    const submitKey = randomUUID();
    const checkKey = randomUUID();
    const retryKey = randomUUID();

    const booking = await owner.transaction((manager) =>
      bookings.record(manager, {
        tenantId: SEED_IDS.tenant,
        applicationId,
        offerId,
        makerId: SEED_IDS.staff.marcoBautista,
        destinationAccount: '100200300401',
        bookingKey,
        disbursementKey,
        idempotencyKey: submitKey,
        requestFingerprint: 'synthetic-fingerprint',
        resultingVersion: 7,
      }),
    );
    expect(booking).toMatchObject({
      tenantId: SEED_IDS.tenant,
      applicationId,
      offerId,
      makerId: SEED_IDS.staff.marcoBautista,
      destinationAccount: '100200300401',
      bookingKey,
      disbursementKey,
      idempotencyKey: submitKey,
      resultingVersion: 7,
    });
    expect(booking.createdAt).toBeInstanceOf(Date);

    const check = await owner.transaction((manager) =>
      checks.record(manager, {
        tenantId: SEED_IDS.tenant,
        bookingId: booking.id,
        applicationId,
        checkerId: SEED_IDS.staff.ellaReyes,
        idempotencyKey: checkKey,
        requestFingerprint: 'synthetic-fingerprint',
      }),
    );
    expect(check).toMatchObject({ bookingId: booking.id, applicationId, checkerId: SEED_IDS.staff.ellaReyes, idempotencyKey: checkKey });

    // Sequence 1: the core is unavailable; sequence 2: the retry's book succeeds with its figures; sequence 3: the payout.
    const unavailable = await owner.transaction(async (manager) =>
      attempts.record(manager, {
        tenantId: SEED_IDS.tenant,
        bookingId: booking.id,
        applicationId,
        sequence: await attempts.nextSequence(manager, booking.id),
        kind: 'book',
        triggeredBy: SEED_IDS.staff.ellaReyes,
        requestKind: 'check',
        requestKey: checkKey,
        requestFingerprint: 'synthetic-fingerprint',
        outcome: 'unavailable',
        unavailableCause: 'timeout',
        resultingStatus: 'BOOKING_FAILED',
        resultingVersion: 8,
      }),
    );
    expect(unavailable).toMatchObject({
      sequence: 1,
      kind: 'book',
      outcome: 'unavailable',
      unavailableCause: 'timeout',
      rejectionCode: null,
      mismatchFields: null,
      loanAccountNumber: null,
      processingFee: null,
      netAmount: null,
      disbursementReference: null,
      disbursedAmount: null,
    });

    const booked = await owner.transaction(async (manager) =>
      attempts.record(manager, {
        tenantId: SEED_IDS.tenant,
        bookingId: booking.id,
        applicationId,
        sequence: await attempts.nextSequence(manager, booking.id),
        kind: 'book',
        triggeredBy: SEED_IDS.staff.marcoBautista,
        requestKind: 'booking_retry',
        requestKey: retryKey,
        requestFingerprint: 'synthetic-fingerprint',
        outcome: 'succeeded',
        loanAccountNumber: 'SIM-LA-100001',
        processingFee: toDecimal('3000.00'),
        netAmount: toDecimal('147000.00'),
        resultingStatus: 'BOOKED',
        resultingVersion: 9,
      }),
    );
    expect(booked.sequence).toBe(2);
    expect(booked.processingFee?.toFixed(2)).toBe('3000.00');
    expect(booked.netAmount?.toFixed(2)).toBe('147000.00');

    const mismatched = await owner.transaction(async (manager) =>
      attempts.record(manager, {
        tenantId: SEED_IDS.tenant,
        bookingId: booking.id,
        applicationId,
        sequence: await attempts.nextSequence(manager, booking.id),
        kind: 'disburse',
        triggeredBy: SEED_IDS.staff.marcoBautista,
        requestKind: 'booking_retry',
        requestKey: retryKey,
        requestFingerprint: 'synthetic-fingerprint',
        outcome: 'mismatch',
        mismatchFields: ['amount', 'destination'],
        loanAccountNumber: 'SIM-LA-100001',
        netAmount: toDecimal('147000.00'),
        disbursementReference: 'SIM-DB-100001',
        disbursedAmount: toDecimal('146999.00'),
        resultingStatus: 'BOOKED',
        resultingVersion: 9,
      }),
    );
    expect(mismatched.sequence).toBe(3);
    expect(mismatched.mismatchFields).toEqual(['amount', 'destination']);
    expect(mismatched.disbursedAmount?.toFixed(2)).toBe('146999.00');

    const rejected = await owner.transaction(async (manager) =>
      attempts.record(manager, {
        tenantId: SEED_IDS.tenant,
        bookingId: booking.id,
        applicationId,
        sequence: await attempts.nextSequence(manager, booking.id),
        kind: 'disburse',
        triggeredBy: SEED_IDS.staff.ellaReyes,
        requestKind: 'payout_retry',
        requestKey: randomUUID(),
        requestFingerprint: 'synthetic-fingerprint',
        outcome: 'rejected',
        rejectionCode: 'DESTINATION_REFUSED',
        resultingStatus: 'BOOKED',
        resultingVersion: 9,
      }),
    );
    expect(rejected).toMatchObject({ sequence: 4, rejectionCode: 'DESTINATION_REFUSED' });

    const succeededPayout = await owner.transaction(async (manager) =>
      attempts.record(manager, {
        tenantId: SEED_IDS.tenant,
        bookingId: booking.id,
        applicationId,
        sequence: await attempts.nextSequence(manager, booking.id),
        kind: 'disburse',
        triggeredBy: SEED_IDS.staff.ellaReyes,
        requestKind: 'payout_retry',
        requestKey: randomUUID(),
        requestFingerprint: 'synthetic-fingerprint',
        outcome: 'succeeded',
        loanAccountNumber: 'SIM-LA-100001',
        processingFee: toDecimal('3000.00'),
        netAmount: toDecimal('147000.00'),
        disbursementReference: 'SIM-DB-100002',
        disbursedAmount: toDecimal('147000.00'),
        resultingStatus: 'DISBURSED',
        resultingVersion: 10,
      }),
    );
    expect(succeededPayout.sequence).toBe(5);

    const outcome = await owner.transaction((manager) =>
      outcomes.record(manager, {
        tenantId: SEED_IDS.tenant,
        requestKey: randomUUID(),
        requestKind: 'check',
        bookingId: booking.id,
        applicationId,
        payoutOutcome: 'completed_by_another_request',
        resultingVersion: 9,
      }),
    );
    expect(outcome).toMatchObject({
      bookingId: booking.id,
      requestKind: 'check',
      payoutOutcome: 'completed_by_another_request',
      resultingStatus: 'BOOKED',
      resultingVersion: 9,
    });

    // Reads.
    expect((await bookings.findByApplicationId(applicationId))?.id).toBe(booking.id);
    expect((await bookings.findById(booking.id))?.id).toBe(booking.id);
    expect(await keys.find(SEED_IDS.tenant, submitKey)).toMatchObject({ action: 'submit', booking: { id: booking.id } });
    expect((await checks.findByBookingId(booking.id))?.id).toBe(check.id);
    expect(await keys.find(SEED_IDS.tenant, checkKey)).toMatchObject({ action: 'check', check: { id: check.id } });
    expect((await attempts.listForBooking(booking.id)).map((attempt) => attempt.sequence)).toEqual([1, 2, 3, 4, 5]);
    expect((await attempts.findLatest(booking.id, 'book'))?.id).toBe(booked.id);
    expect((await attempts.findLatest(booking.id, 'disburse'))?.id).toBe(succeededPayout.id);
    expect((await attempts.listForRequestKey(SEED_IDS.tenant, retryKey)).map((attempt) => attempt.kind)).toEqual(['book', 'disburse']);
    expect((await outcomes.findByRequestKey(SEED_IDS.tenant, outcome.requestKey))?.id).toBe(outcome.id);
    expect(await bookings.findByApplicationId(randomUUID())).toBeNull();
  });

  describe('request keys are scoped to the tenant (code-standards section 8; D8)', () => {
    /** A second tenant with its own accepted case and booking, and the first tenant's, both through the repositories. */
    async function twoTenantBookings(): Promise<{
      first: { bookingId: string; applicationId: string };
      second: { bookingId: string; applicationId: string; tenantId: string };
    }> {
      const [otherTenant] = await owner.query<{ id: string }[]>(
        `INSERT INTO tenants (code, name) VALUES ($1, 'Other synthetic tenant') RETURNING id`,
        [`OTHER-${randomUUID()}`],
      );
      if (otherTenant === undefined) {
        throw new Error('The second tenant was not stored');
      }
      const book = async (tenantId: string, applicantId: string): Promise<{ bookingId: string; applicationId: string }> => {
        const { applicationId, offerId } = await acceptedCase(tenantId, applicantId);
        const booking = await owner.transaction((manager) =>
          bookings.record(manager, {
            tenantId,
            applicationId,
            offerId,
            makerId: SEED_IDS.staff.marcoBautista,
            destinationAccount: '100200300401',
            bookingKey: randomUUID(),
            disbursementKey: randomUUID(),
            idempotencyKey: randomUUID(),
            requestFingerprint: 'synthetic-fingerprint',
            resultingVersion: 7,
          }),
        );
        return { bookingId: booking.id, applicationId };
      };
      const first = await book(SEED_IDS.tenant, SEED_IDS.applicants.mariaSantos);
      const second = await book(otherTenant.id, SEED_IDS.applicants.joelReyes);
      return { first, second: { ...second, tenantId: otherTenant.id } };
    }

    it('lets two tenants use one request key, and each replays only its own attempt and outcome', async () => {
      const { first, second } = await twoTenantBookings();
      const sharedKey = randomUUID();
      const attemptFor = (tenantId: string, owned: { bookingId: string; applicationId: string }, sequence: number) =>
        owner.transaction((manager) =>
          attempts.record(manager, {
            tenantId,
            bookingId: owned.bookingId,
            applicationId: owned.applicationId,
            sequence,
            kind: 'book',
            triggeredBy: SEED_IDS.staff.ellaReyes,
            requestKind: 'check',
            requestKey: sharedKey,
            requestFingerprint: 'synthetic-fingerprint',
            outcome: 'unavailable',
            unavailableCause: 'outage',
            resultingStatus: 'BOOKING_FAILED',
            resultingVersion: 8,
          }),
        );
      const outcomeFor = (tenantId: string, owned: { bookingId: string; applicationId: string }) =>
        owner.transaction((manager) =>
          outcomes.record(manager, {
            tenantId,
            requestKey: sharedKey,
            requestKind: 'check',
            bookingId: owned.bookingId,
            applicationId: owned.applicationId,
            payoutOutcome: 'completed_by_another_request',
            resultingVersion: 9,
          }),
        );

      const firstAttempt = await attemptFor(SEED_IDS.tenant, first, 1);
      const secondAttempt = await attemptFor(second.tenantId, second, 1);
      const firstOutcome = await outcomeFor(SEED_IDS.tenant, first);
      const secondOutcome = await outcomeFor(second.tenantId, second);

      expect((await attempts.listForRequestKey(SEED_IDS.tenant, sharedKey)).map((attempt) => attempt.id)).toEqual([firstAttempt.id]);
      expect((await attempts.listForRequestKey(second.tenantId, sharedKey)).map((attempt) => attempt.id)).toEqual([secondAttempt.id]);
      expect((await outcomes.findByRequestKey(SEED_IDS.tenant, sharedKey))?.id).toBe(firstOutcome.id);
      expect((await outcomes.findByRequestKey(second.tenantId, sharedKey))?.id).toBe(secondOutcome.id);
      expect(await attempts.listForRequestKey(randomUUID(), sharedKey)).toEqual([]);
      expect(await outcomes.findByRequestKey(randomUUID(), sharedKey)).toBeNull();
    });

    it('still refuses a second attempt of one kind, or a second outcome, for one key in one tenant', async () => {
      const { first } = await twoTenantBookings();
      const key = randomUUID();
      const record = (sequence: number) =>
        owner.transaction((manager) =>
          attempts.record(manager, {
            tenantId: SEED_IDS.tenant,
            bookingId: first.bookingId,
            applicationId: first.applicationId,
            sequence,
            kind: 'book',
            triggeredBy: SEED_IDS.staff.ellaReyes,
            requestKind: 'check',
            requestKey: key,
            requestFingerprint: 'synthetic-fingerprint',
            outcome: 'unavailable',
            unavailableCause: 'outage',
            resultingStatus: 'BOOKING_FAILED',
            resultingVersion: 8,
          }),
        );
      const outcome = () =>
        owner.transaction((manager) =>
          outcomes.record(manager, {
            tenantId: SEED_IDS.tenant,
            requestKey: key,
            requestKind: 'check',
            bookingId: first.bookingId,
            applicationId: first.applicationId,
            payoutOutcome: 'completed_by_another_request',
            resultingVersion: 9,
          }),
        );

      await record(1);
      await outcome();

      await expect(record(2)).rejects.toThrow(BOOKING_ATTEMPT_REQUEST_CONSTRAINT);
      await expect(outcome()).rejects.toThrow(BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT);
    });
  });
});
