import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';
import { ScopeBookingRequestKeysByTenant1796428800000 } from './1796428800000-ScopeBookingRequestKeysByTenant';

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

const MARIA_DESTINATION = '100200300401';

describe('bookings, checks, request outcomes and booking attempts (loan-booking and loan-disbursement specs)', () => {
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

  /** An OFFER_ACCEPTED application of the applicant with its auto-approved decision, offer and acceptance, through the owner login. */
  async function acceptedCase(applicantId: string): Promise<{ applicationId: string; offerId: string }> {
    const application = await insertRow(owner, 'applications', {
      tenant_id: SEED_IDS.tenant,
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
      submission_key: crypto.randomUUID(),
      submission_fingerprint: 'synthetic-fingerprint',
      created_by: SEED_IDS.staff.paoloTan,
    });
    await insertRow(owner, 'decision_records', {
      tenant_id: SEED_IDS.tenant,
      application_id: application.id,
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
    const offer = await insertRow(owner, 'offers', {
      tenant_id: SEED_IDS.tenant,
      application_id: application.id,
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
    await insertRow(owner, 'offer_acceptances', {
      tenant_id: SEED_IDS.tenant,
      application_id: application.id,
      offer_id: offer.id,
      document_reference: offer.id,
      document_fingerprint: 'a'.repeat(64),
      recorded_by: SEED_IDS.staff.paoloTan,
      borrower_accepted: true,
      signature_reference: 'SIM-ES-0001',
      signature_provider: 'Simulated e-signature',
      signed_at: '2026-12-01T09:00:00Z',
      simulated: true,
      idempotency_key: crypto.randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
    });
    return { applicationId: application.id, offerId: offer.id };
  }

  const mariaCase = (): Promise<{ applicationId: string; offerId: string }> => acceptedCase(SEED_IDS.applicants.mariaSantos);
  const joelCase = (): Promise<{ applicationId: string; offerId: string }> => acceptedCase(SEED_IDS.applicants.joelReyes);

  function bookingValues(applicationId: string, offerId: string, overrides: Row = {}): Row {
    return {
      tenant_id: SEED_IDS.tenant,
      application_id: applicationId,
      offer_id: offerId,
      maker_id: SEED_IDS.staff.marcoBautista,
      destination_account: MARIA_DESTINATION,
      booking_key: crypto.randomUUID(),
      disbursement_key: crypto.randomUUID(),
      idempotency_key: crypto.randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
      resulting_version: 7,
      ...overrides,
    };
  }

  function insertBooking(applicationId: string, offerId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'bookings', bookingValues(applicationId, offerId, overrides));
  }

  function checkValues(bookingId: string, applicationId: string, overrides: Row = {}): Row {
    return {
      tenant_id: SEED_IDS.tenant,
      booking_id: bookingId,
      application_id: applicationId,
      checker_id: SEED_IDS.staff.ellaReyes,
      idempotency_key: crypto.randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
      ...overrides,
    };
  }

  function insertCheck(bookingId: string, applicationId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'booking_checks', checkValues(bookingId, applicationId, overrides));
  }

  /** A book attempt that failed with the cause `unavailable` (the case moved to BOOKING_FAILED). */
  function attemptValues(bookingId: string, applicationId: string, overrides: Row = {}): Row {
    return {
      tenant_id: SEED_IDS.tenant,
      booking_id: bookingId,
      application_id: applicationId,
      sequence: 1,
      kind: 'book',
      triggered_by: SEED_IDS.staff.ellaReyes,
      request_kind: 'check',
      request_key: crypto.randomUUID(),
      request_fingerprint: 'synthetic-fingerprint',
      outcome: 'unavailable',
      unavailable_cause: 'timeout',
      resulting_status: 'BOOKING_FAILED',
      resulting_version: 8,
      ...overrides,
    };
  }

  function insertAttempt(bookingId: string, applicationId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'booking_attempts', attemptValues(bookingId, applicationId, overrides));
  }

  /** A failed book attempt: the core was unavailable, so the case is in BOOKING_FAILED. */
  function insertFailedBookAttempt(bookingId: string, applicationId: string, overrides: Row = {}): Promise<Row & { id: string }> {
    return insertAttempt(bookingId, applicationId, { unavailable_cause: 'outage', ...overrides });
  }

  /** A successful book attempt with the loan account number and the fee and net figures of the offer. */
  function insertSuccessfulBookAttempt(bookingId: string, applicationId: string, overrides: Row = {}): Promise<Row & { id: string }> {
    return insertAttempt(bookingId, applicationId, {
      outcome: 'succeeded',
      unavailable_cause: null,
      loan_account_number: 'SIM-LA-100001',
      processing_fee: '3000.00',
      net_amount: '147000.00',
      resulting_status: 'BOOKED',
      ...overrides,
    });
  }

  /** A payout attempt that failed with the cause `unavailable` (the case stays BOOKED). */
  function insertFailedPayoutAttempt(bookingId: string, applicationId: string, overrides: Row = {}): Promise<Row & { id: string }> {
    return insertAttempt(bookingId, applicationId, {
      kind: 'disburse',
      request_kind: 'payout_retry',
      outcome: 'unavailable',
      unavailable_cause: 'outage',
      resulting_status: 'BOOKED',
      ...overrides,
    });
  }

  /** A successful payout of the net proceeds (147000.00) with its reference. */
  function insertSuccessfulPayoutAttempt(bookingId: string, applicationId: string, overrides: Row = {}): Promise<Row & { id: string }> {
    return insertAttempt(bookingId, applicationId, {
      kind: 'disburse',
      outcome: 'succeeded',
      unavailable_cause: null,
      loan_account_number: 'SIM-LA-100001',
      processing_fee: '3000.00',
      net_amount: '147000.00',
      disbursement_reference: 'SIM-DB-200001',
      disbursed_amount: '147000.00',
      resulting_status: 'DISBURSED',
      resulting_version: 9,
      ...overrides,
    });
  }

  function insertRequestOutcome(bookingId: string, applicationId: string, overrides: Row = {}, db: Db = owner): Promise<Row & { id: string }> {
    return insertRow(db, 'booking_request_outcomes', {
      tenant_id: SEED_IDS.tenant,
      request_key: crypto.randomUUID(),
      request_kind: 'check',
      booking_id: bookingId,
      application_id: applicationId,
      payout_outcome: 'completed_by_another_request',
      resulting_status: 'BOOKED',
      resulting_version: 8,
      ...overrides,
    });
  }

  async function row(table: string, id: string): Promise<unknown> {
    const rows: { row: unknown }[] = await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE id = $1`, [id]);
    return rows[0]?.row;
  }

  async function count(table: string, where = 'true', params: unknown[] = []): Promise<number> {
    const rows: { count: number }[] = await owner.query(`SELECT count(*)::int AS count FROM ${table} WHERE ${where}`, params);
    return firstRow(rows).count;
  }

  /** Maria Santos's booking by Marco Bautista, no check yet. */
  async function mariaBooking(overrides: Row = {}): Promise<{ applicationId: string; offerId: string; bookingId: string }> {
    const { applicationId, offerId } = await mariaCase();
    const booking = await insertBooking(applicationId, offerId, overrides);
    return { applicationId, offerId, bookingId: booking.id };
  }

  describe('fixtures (controls: the guards let valid rows through)', () => {
    it('stores a booking, a check by another user, a successful book attempt, a payout attempt and a request outcome', async () => {
      const { applicationId, bookingId } = await mariaBooking();

      await insertCheck(bookingId, applicationId);
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 1 });
      await insertSuccessfulPayoutAttempt(bookingId, applicationId, { sequence: 2 });
      await insertRequestOutcome(bookingId, applicationId);

      expect(await count('bookings')).toBe(1);
      expect(await count('booking_checks')).toBe(1);
      expect(await count('booking_attempts')).toBe(2);
      expect(await count('booking_request_outcomes')).toBe(1);
    });

    it('lets the API login insert and read each of the four tables', async () => {
      const { applicationId, offerId } = await mariaCase();
      const booking = await insertBooking(applicationId, offerId, {}, appLogin);
      await insertCheck(booking.id, applicationId, {}, appLogin);
      await insertAttempt(booking.id, applicationId, { unavailable_cause: 'timeout' }, appLogin);
      await insertRequestOutcome(booking.id, applicationId, {}, appLogin);

      for (const table of ['bookings', 'booking_checks', 'booking_attempts', 'booking_request_outcomes']) {
        const rows: unknown[] = await appLogin.query(`SELECT 1 FROM ${table}`);
        expect(rows).toHaveLength(1);
      }
    });
  });

  describe('loan-booking: records are append-only', () => {
    it("Editing a booking's destination is refused: an update to 100200300499 leaves the destination unchanged", async () => {
      const { bookingId } = await mariaBooking();
      const before = await row('bookings', bookingId);

      await expect(owner.query(`UPDATE bookings SET destination_account = '100200300499' WHERE id = $1`, [bookingId])).rejects.toThrow(IMMUTABLE);

      expect(await row('bookings', bookingId)).toEqual(before);
      expect(((await row('bookings', bookingId)) as Row).destination_account).toBe(MARIA_DESTINATION);
    });

    it('Deleting a check or an attempt is refused: a delete of the check by Ella Reyes leaves it in place', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      const check = await insertCheck(bookingId, applicationId);
      await insertFailedBookAttempt(bookingId, applicationId);
      const before = await row('booking_checks', check.id);

      await expect(owner.query('DELETE FROM booking_checks WHERE id = $1', [check.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_checks', check.id)).toEqual(before);
    });

    it("Deleting a check or an attempt is refused: an update of the failed attempt's cause leaves it unchanged", async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertCheck(bookingId, applicationId);
      const attempt = await insertFailedBookAttempt(bookingId, applicationId);
      const before = await row('booking_attempts', attempt.id);

      await expect(owner.query(`UPDATE booking_attempts SET unavailable_cause = 'timeout' WHERE id = $1`, [attempt.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_attempts', attempt.id)).toEqual(before);
      expect(((await row('booking_attempts', attempt.id)) as Row).unavailable_cause).toBe('outage');
    });

    describe("The API's database login cannot change booking records", () => {
      const BOOKING_TABLES = [
        ['bookings', `UPDATE bookings SET destination_account = '100200300499'`],
        ['booking_checks', `UPDATE booking_checks SET checker_id = '${SEED_IDS.staff.marcoBautista}'`],
        ['booking_attempts', `UPDATE booking_attempts SET unavailable_cause = 'timeout'`],
        ['booking_request_outcomes', `UPDATE booking_request_outcomes SET resulting_version = 99`],
      ] as const;

      /** One booking with a check, a failed attempt and a request outcome, so every table holds a row. */
      async function populatedBooking(): Promise<void> {
        const { applicationId, bookingId } = await mariaBooking();
        await insertCheck(bookingId, applicationId);
        await insertFailedBookAttempt(bookingId, applicationId);
        await insertRequestOutcome(bookingId, applicationId);
      }

      it.each(BOOKING_TABLES)('update of %s is refused with a permission error and the rows are unchanged', async (table, update) => {
        await populatedBooking();
        const before = await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t`);

        await expect(appLogin.query(update)).rejects.toThrow(PERMISSION);

        expect(await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t`)).toEqual(before);
      });

      it.each(BOOKING_TABLES)('delete of %s is refused with a permission error and the rows remain', async (table) => {
        await populatedBooking();

        await expect(appLogin.query(`DELETE FROM ${table}`)).rejects.toThrow(PERMISSION);

        expect(await count(table)).toBe(1);
      });

      it.each(BOOKING_TABLES)('truncate of %s is refused with a permission error and the rows remain', async (table) => {
        await populatedBooking();

        await expect(appLogin.query(`TRUNCATE ${table}`)).rejects.toThrow(PERMISSION);

        expect(await count(table)).toBe(1);
      });
    });

    it('Editing a request outcome is refused: an update of the outcome leaves it unchanged', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertCheck(bookingId, applicationId);
      const outcome = await insertRequestOutcome(bookingId, applicationId);
      const before = await row('booking_request_outcomes', outcome.id);

      await expect(
        owner.query(`UPDATE booking_request_outcomes SET resulting_version = 99 WHERE id = $1`, [outcome.id]),
      ).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_request_outcomes', outcome.id)).toEqual(before);
      expect(((await row('booking_request_outcomes', outcome.id)) as Row).payout_outcome).toBe('completed_by_another_request');
    });

    it('Editing a request outcome is refused: a delete leaves it in place', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertCheck(bookingId, applicationId);
      const outcome = await insertRequestOutcome(bookingId, applicationId);
      const before = await row('booking_request_outcomes', outcome.id);

      await expect(owner.query('DELETE FROM booking_request_outcomes WHERE id = $1', [outcome.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_request_outcomes', outcome.id)).toEqual(before);
    });
  });

  describe('loan-booking: the database enforces the booking rules', () => {
    it('Database refuses a check by the maker: Marco Bautista as checker of his own booking', async () => {
      const { applicationId, bookingId } = await mariaBooking({ maker_id: SEED_IDS.staff.marcoBautista });

      await expect(insertCheck(bookingId, applicationId, { checker_id: SEED_IDS.staff.marcoBautista })).rejects.toThrow(
        /the maker of a booking cannot check it/,
      );

      expect(await count('booking_checks')).toBe(0);
    });

    it('Database refuses a second booking for one application: the application still has one booking', async () => {
      const { applicationId, offerId } = await mariaCase();
      const first = await insertBooking(applicationId, offerId);

      await expect(insertBooking(applicationId, offerId)).rejects.toThrow(/unique constraint "bookings_(application_id|offer_id)_key"/);

      expect(await count('bookings', 'application_id = $1', [applicationId])).toBe(1);
      const stored: { id: string }[] = await owner.query('SELECT id FROM bookings WHERE application_id = $1', [applicationId]);
      expect(firstRow(stored).id).toBe(first.id);
    });

    it('bookings_application_id_key alone refuses a second booking for one application, even when the offer is not unique', async () => {
      // An application has one offer and one acceptance, so a second booking of it always repeats the offer too and
      // either unique constraint could refuse it. To isolate the application rule, bookings_offer_id_key is dropped
      // inside a transaction that is always rolled back (Postgres DDL is transactional), so no other test sees it.
      const { applicationId, offerId } = await mariaCase();
      await insertBooking(applicationId, offerId);
      const runner = owner.createQueryRunner();
      await runner.connect();
      try {
        await runner.startTransaction();
        await runner.query('ALTER TABLE bookings DROP CONSTRAINT bookings_offer_id_key');

        await expect(insertBooking(applicationId, offerId, {}, runner as unknown as Db)).rejects.toThrow(
          /unique constraint "bookings_application_id_key"/,
        );
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }

      const constraints: { conname: string }[] = await owner.query(
        `SELECT conname FROM pg_constraint WHERE conrelid = 'bookings'::regclass AND conname IN ('bookings_application_id_key', 'bookings_offer_id_key') ORDER BY conname`,
      );
      expect(constraints.map((constraint) => constraint.conname)).toEqual(['bookings_application_id_key', 'bookings_offer_id_key']);
      expect(await count('bookings', 'application_id = $1', [applicationId])).toBe(1);
    });

    it("Database refuses a booking of another case's offer: Joel Reyes's application naming Maria Santos's offer", async () => {
      const maria = await mariaCase();
      const joel = await joelCase();

      await expect(insertBooking(joel.applicationId, maria.offerId)).rejects.toThrow(
        /foreign key constraint "bookings_offer_id_application_id_tenant_id_fkey"/,
      );

      expect(await count('bookings')).toBe(0);
    });

    it("lets Joel Reyes's application book his own accepted offer (control for the other-offer refusal)", async () => {
      await mariaCase();
      const joel = await joelCase();

      const booking = await insertBooking(joel.applicationId, joel.offerId);

      expect(booking.offer_id).toBe(joel.offerId);
    });

    describe('Database refuses a reused booking or disbursement key', () => {
      async function mariaAndJoel(): Promise<{ maria: { applicationId: string; offerId: string; bookingKey: string; disbursementKey: string }; joel: { applicationId: string; offerId: string } }> {
        const bookingKey = crypto.randomUUID();
        const disbursementKey = crypto.randomUUID();
        const mariaIds = await mariaCase();
        await insertBooking(mariaIds.applicationId, mariaIds.offerId, { booking_key: bookingKey, disbursement_key: disbursementKey });
        const joel = await joelCase();
        return { maria: { ...mariaIds, bookingKey, disbursementKey }, joel };
      }

      it("refuses Joel Reyes's booking that uses Maria Santos's booking key B", async () => {
        const { maria, joel } = await mariaAndJoel();

        await expect(insertBooking(joel.applicationId, joel.offerId, { booking_key: maria.bookingKey })).rejects.toThrow(
          /unique constraint "bookings_booking_key_key"/,
        );

        expect(await count('bookings')).toBe(1);
      });

      it("refuses Joel Reyes's booking that uses Maria Santos's disbursement key D", async () => {
        const { maria, joel } = await mariaAndJoel();

        await expect(insertBooking(joel.applicationId, joel.offerId, { disbursement_key: maria.disbursementKey })).rejects.toThrow(
          /unique constraint "bookings_disbursement_key_key"/,
        );

        expect(await count('bookings')).toBe(1);
      });

      it("refuses Joel Reyes's booking that uses the same value for its own booking key and disbursement key", async () => {
        const { joel } = await mariaAndJoel();
        const same = crypto.randomUUID();

        await expect(insertBooking(joel.applicationId, joel.offerId, { booking_key: same, disbursement_key: same })).rejects.toThrow(
          /violates check constraint/,
        );

        expect(await count('bookings')).toBe(1);
      });
    });

    it('Database refuses a second successful booking outcome: a second successful book attempt for the same booking', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 1 });

      await expect(insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 2 })).rejects.toThrow(
        /unique constraint "booking_attempts_one_succeeded_book"/,
      );

      expect(await count('booking_attempts', `booking_id = $1 AND kind = 'book' AND outcome = 'succeeded'`, [bookingId])).toBe(1);
    });

    it('lets a booking have a failed book attempt followed by a successful one (control for the second-success refusal)', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertFailedBookAttempt(bookingId, applicationId, { sequence: 1 });

      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 2 });

      expect(await count('booking_attempts', 'booking_id = $1', [bookingId])).toBe(2);
    });
  });

  describe('loan-disbursement: payouts are append-only', () => {
    it('Editing a payout attempt is refused: an update of its cause leaves the attempt unchanged', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 1 });
      const payout = await insertFailedPayoutAttempt(bookingId, applicationId, { sequence: 2, unavailable_cause: 'outage' });
      const before = await row('booking_attempts', payout.id);

      await expect(owner.query(`UPDATE booking_attempts SET unavailable_cause = 'timeout' WHERE id = $1`, [payout.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_attempts', payout.id)).toEqual(before);
      expect(((await row('booking_attempts', payout.id)) as Row).unavailable_cause).toBe('outage');
    });

    it('Editing a payout attempt is refused: a delete leaves the attempt in place', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 1 });
      const payout = await insertFailedPayoutAttempt(bookingId, applicationId, { sequence: 2 });
      const before = await row('booking_attempts', payout.id);

      await expect(owner.query('DELETE FROM booking_attempts WHERE id = $1', [payout.id])).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_attempts', payout.id)).toEqual(before);
    });

    /** Maria Santos's stored payout outcome: the successful payout attempt of 147000.00. */
    async function storedPayout(): Promise<string> {
      const { applicationId, bookingId } = await mariaBooking();
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 1 });
      const payout = await insertSuccessfulPayoutAttempt(bookingId, applicationId, { sequence: 2 });
      return payout.id;
    }

    it('Editing a payout outcome is refused: an update of its amount leaves it at 147000.00', async () => {
      const payoutId = await storedPayout();
      const before = await row('booking_attempts', payoutId);

      await expect(owner.query(`UPDATE booking_attempts SET disbursed_amount = '1.00' WHERE id = $1`, [payoutId])).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_attempts', payoutId)).toEqual(before);
      const stored: { amount: string }[] = await owner.query('SELECT disbursed_amount::text AS amount FROM booking_attempts WHERE id = $1', [payoutId]);
      expect(firstRow(stored).amount).toBe('147000.00');
    });

    it('Editing a payout outcome is refused: an update of its reference leaves it unchanged', async () => {
      const payoutId = await storedPayout();
      const before = await row('booking_attempts', payoutId);

      await expect(owner.query(`UPDATE booking_attempts SET disbursement_reference = 'SIM-DB-999999' WHERE id = $1`, [payoutId])).rejects.toThrow(
        IMMUTABLE,
      );

      expect(await row('booking_attempts', payoutId)).toEqual(before);
    });

    it('Editing a payout outcome is refused: a delete leaves it in place', async () => {
      const payoutId = await storedPayout();
      const before = await row('booking_attempts', payoutId);

      await expect(owner.query('DELETE FROM booking_attempts WHERE id = $1', [payoutId])).rejects.toThrow(IMMUTABLE);

      expect(await row('booking_attempts', payoutId)).toEqual(before);
    });

    describe("The API's database login cannot change payouts", () => {
      const PAYOUT_TABLES = [
        ['booking_attempts', `UPDATE booking_attempts SET disbursed_amount = '1.00', disbursement_reference = 'SIM-DB-999999'`],
        ['booking_request_outcomes', `UPDATE booking_request_outcomes SET resulting_version = 99`],
      ] as const;

      async function populatedPayout(): Promise<void> {
        const { applicationId, bookingId } = await mariaBooking();
        await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 1 });
        await insertSuccessfulPayoutAttempt(bookingId, applicationId, { sequence: 2 });
        await insertRequestOutcome(bookingId, applicationId);
      }

      it.each(PAYOUT_TABLES)('update of %s is refused with a permission error and the rows are unchanged', async (table, update) => {
        await populatedPayout();
        const before = await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY id`);

        await expect(appLogin.query(update)).rejects.toThrow(PERMISSION);

        expect(await owner.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY id`)).toEqual(before);
      });

      it.each(PAYOUT_TABLES)('delete of %s is refused with a permission error and the rows remain', async (table) => {
        await populatedPayout();
        const before = await count(table);

        await expect(appLogin.query(`DELETE FROM ${table}`)).rejects.toThrow(PERMISSION);

        expect(await count(table)).toBe(before);
      });

      it.each(PAYOUT_TABLES)('truncate of %s is refused with a permission error and the rows remain', async (table) => {
        await populatedPayout();
        const before = await count(table);

        await expect(appLogin.query(`TRUNCATE ${table}`)).rejects.toThrow(PERMISSION);

        expect(await count(table)).toBe(before);
      });
    });
  });

  describe('loan-disbursement: the database enforces the payout rules', () => {
    it('Database refuses a payout attempt before the booking succeeded: the only book attempt failed with `unavailable`', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertFailedBookAttempt(bookingId, applicationId, { sequence: 1, unavailable_cause: 'outage' });

      await expect(insertFailedPayoutAttempt(bookingId, applicationId, { sequence: 2 })).rejects.toThrow(
        /a payout attempt must follow a successful book attempt of the same booking/,
      );

      expect(await count('booking_attempts', `booking_id = $1 AND kind = 'disburse'`, [bookingId])).toBe(0);
    });

    it('refuses a payout attempt for a booking that has no book attempt at all', async () => {
      const { applicationId, bookingId } = await mariaBooking();

      await expect(insertFailedPayoutAttempt(bookingId, applicationId, { sequence: 1 })).rejects.toThrow(
        /a payout attempt must follow a successful book attempt of the same booking/,
      );
    });

    it('refuses a payout attempt numbered before the successful book attempt', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 2 });

      await expect(insertFailedPayoutAttempt(bookingId, applicationId, { sequence: 1 })).rejects.toThrow(
        /a payout attempt must follow a successful book attempt of the same booking/,
      );
    });

    it('accepts a payout attempt after the booking succeeded (control for the refusal before it)', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertFailedBookAttempt(bookingId, applicationId, { sequence: 1 });
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 2 });

      const payout = await insertFailedPayoutAttempt(bookingId, applicationId, { sequence: 3 });

      expect(payout.kind).toBe('disburse');
    });

    it('Database refuses a second successful payout for a booking: the booking still has one successful payout', async () => {
      const { applicationId, bookingId } = await mariaBooking();
      await insertSuccessfulBookAttempt(bookingId, applicationId, { sequence: 1 });
      await insertSuccessfulPayoutAttempt(bookingId, applicationId, { sequence: 2 });

      await expect(
        insertSuccessfulPayoutAttempt(bookingId, applicationId, { sequence: 3, disbursement_reference: 'SIM-DB-200002' }),
      ).rejects.toThrow(/unique constraint "booking_attempts_one_succeeded_disburse"/);

      expect(await count('booking_attempts', `booking_id = $1 AND kind = 'disburse' AND outcome = 'succeeded'`, [bookingId])).toBe(1);
    });
  });

  describe('request keys are scoped to the tenant (follow-up migration ScopeBookingRequestKeysByTenant)', () => {
    const constraintNames = async (table: string): Promise<string[]> => {
      const rows: { conname: string }[] = await owner.query(
        `SELECT conname FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'u' ORDER BY conname`,
        [table],
      );
      return rows.map((row) => row.conname);
    };
    const uniqueColumns = async (table: string, name: string): Promise<string> => {
      const rows: { definition: string }[] = await owner.query(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2`,
        [table, name],
      );
      return firstRow(rows).definition;
    };

    it('stores each request key per tenant, and indexes the attempts by tenant and application', async () => {
      expect(await uniqueColumns('booking_attempts', 'booking_attempts_tenant_id_request_key_kind_key')).toBe('UNIQUE (tenant_id, request_key, kind)');
      expect(await uniqueColumns('booking_request_outcomes', 'booking_request_outcomes_tenant_id_request_key_key')).toBe(
        'UNIQUE (tenant_id, request_key)',
      );
      expect(await constraintNames('booking_attempts')).not.toContain('booking_attempts_request_key_kind_key');
      expect(await constraintNames('booking_request_outcomes')).not.toContain('booking_request_outcomes_request_key_key');
      const indexes: { indexdef: string }[] = await owner.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'booking_attempts' AND indexname = 'booking_attempts_tenant_application_idx'`,
      );
      expect(firstRow(indexes).indexdef).toContain('(tenant_id, application_id)');
    });

    it('goes down to the global uniques and up again without losing either, inside one rolled-back transaction', async () => {
      const migration = new ScopeBookingRequestKeysByTenant1796428800000();
      const runner = owner.createQueryRunner();
      await runner.connect();
      try {
        await runner.startTransaction();
        await migration.down(runner);
        const down: { conname: string }[] = await runner.query(
          `SELECT conname FROM pg_constraint WHERE conrelid IN ('booking_attempts'::regclass, 'booking_request_outcomes'::regclass) AND contype = 'u'`,
        );
        expect(down.map((row) => row.conname)).toEqual(
          expect.arrayContaining(['booking_attempts_request_key_kind_key', 'booking_request_outcomes_request_key_key']),
        );
        await migration.up(runner);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
      expect(await constraintNames('booking_attempts')).toContain('booking_attempts_tenant_id_request_key_kind_key');
    });
  });
});
