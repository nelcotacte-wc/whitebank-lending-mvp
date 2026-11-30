import { randomUUID } from 'node:crypto';
import {
  ApplicationStatus,
  BookingAttemptKind,
  BookingAttemptOutcome,
  type Principal,
  Role,
  ValidationFailedError,
} from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import type { BookingAttempt } from '../booking/booking-attempt.entity';
import type { BookingAttemptsRepository } from '../booking/booking-attempts.repository';
import type { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { ApplicationReadService } from './application-read.service';
import { Application } from './application.entity';
import { ApplicationsRepository } from './applications.repository';
import { CASE_LIST_LIMIT, EXCEPTIONS_SCAN_BATCH, EXCEPTIONS_SCAN_BOUND } from './case-views';

// The paged case list (loan-applications and loan-booking specs, AIM-34): keyset pages, the checked cursor and the
// booking exceptions scan, against a real database. Cases are inserted as the owner, so statuses and timestamps
// can be set directly. The booking attempts are a stub: a case listed in `paid` has a succeeded payout attempt,
// which is what makes a BOOKED case not an exception.

const principal = (role: Role, userId: string): Principal => ({
  userId,
  tenantId: SEED_IDS.tenant,
  displayName: 'Test user',
  role,
  console: role === Role.TenantAdmin ? 'admin' : 'backoffice',
});
const paolo = principal(Role.LoanOfficer, SEED_IDS.staff.paoloTan);
const rina = principal(Role.Approver, SEED_IDS.staff.rinaAquino);
const marco = principal(Role.LoanOperations, SEED_IDS.staff.marcoBautista);

const OTHER_TENANT = 'b2000000-0000-4000-8000-000000000001';
const OTHER_APPLICANT = 'b2000000-0000-4000-8000-000000000301';
const T0 = '2026-11-01T00:00:00.000Z';

interface NewCase {
  readonly status: ApplicationStatus;
  /** A SQL timestamp literal with microseconds; defaults to one second after the previous case. */
  readonly createdAt?: string;
}

describe('ApplicationReadService.listPageForView (loan-applications and loan-booking specs, database)', () => {
  let dataSource: DataSource;
  let applications: ApplicationsRepository;
  let service: ApplicationReadService;
  let paid = new Set<string>();
  let sequence = 0;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    applications = new ApplicationsRepository(dataSource.getRepository(Application));
    const attempts = {
      listForApplications: (_tenantId: string, ids: readonly string[]): Promise<BookingAttempt[]> =>
        Promise.resolve(
          ids
            .filter((id) => paid.has(id))
            .map((id) => ({ applicationId: id, kind: BookingAttemptKind.Disburse, outcome: BookingAttemptOutcome.Succeeded, sequence: 1 }) as BookingAttempt),
        ),
    } as unknown as BookingAttemptsRepository;
    const noDecisions = { findCurrentByApplicationIds: () => Promise.resolve([]) } as unknown as DecisionRecordsRepository;
    const unused = undefined as never;
    service = new ApplicationReadService(
      applications,
      unused,
      unused,
      noDecisions,
      unused,
      unused,
      unused,
      dataSource.getRepository(Applicant),
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      attempts,
      unused,
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
    paid = new Set();
    sequence = 0;
  });

  /**
   * Inserts one case as the owner and returns its id. An open status needs its own product code (one open case per
   * applicant and product), so every case gets a code of its own.
   */
  async function insertCase(spec: NewCase, tenantId: string = SEED_IDS.tenant): Promise<string> {
    sequence += 1;
    const id = randomUUID();
    const applicantId = tenantId === SEED_IDS.tenant ? SEED_IDS.applicants.mariaSantos : OTHER_APPLICANT;
    await dataSource.query(
      `INSERT INTO applications (id, tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id, amount, tenor_months,
         declared_monthly_income, verified_monthly_income, status, submission_key, submission_fingerprint, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 50000, 12, 50000, 50000, $8, $9, 'fp', $10, $11::timestamptz)`,
      [
        id,
        tenantId,
        applicantId,
        SEED_IDS.personalLoanV1,
        `T${sequence}`,
        SEED_IDS.ruleSetV1,
        SEED_IDS.scorecardV1,
        spec.status,
        randomUUID(),
        SEED_IDS.staff.paoloTan,
        spec.createdAt ?? new Date(Date.parse(T0) + sequence * 1000).toISOString(),
      ],
    );
    return id;
  }

  async function insertCases(count: number, status: ApplicationStatus = ApplicationStatus.Declined): Promise<string[]> {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      ids.push(await insertCase({ status }));
    }
    return ids;
  }

  /** The ids of a single unpaged read: newest first. */
  async function allIds(user: Principal, view?: 'booking-exceptions'): Promise<string[]> {
    return (await service.listForView(user, view)).map((row) => row.id);
  }

  /** Follows every next page with `limit`, returning the pages of ids. */
  async function readPages(user: Principal, limit: number, view?: 'booking-exceptions'): Promise<string[][]> {
    const pages: string[][] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 200; guard += 1) {
      const page = await service.listPageForView(user, { limit, cursor, view });
      pages.push(page.items.map((row) => row.id));
      if (page.nextCursor === null) {
        return pages;
      }
      cursor = page.nextCursor;
    }
    throw new Error('The pages never ended');
  }

  async function expectCursorRefused(cursor: string): Promise<void> {
    const failure = await service.listPageForView(paolo, { limit: 5, cursor }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ValidationFailedError);
    expect((failure as ValidationFailedError).fieldErrors.map((entry) => entry.field)).toEqual(['cursor']);
  }

  describe('the plain list', () => {
    it('First page: 20 of 25, newest first, with the id of the 20th as the next cursor', async () => {
      await insertCases(25);
      const expected = await allIds(paolo);

      const page = await service.listPageForView(paolo, { limit: 20 });

      expect(page.items.map((row) => row.id)).toEqual(expected.slice(0, 20));
      expect(page.nextCursor).toBe(expected[19]);
    });

    it('Next and last page: the 5 remaining cases and no next cursor', async () => {
      await insertCases(25);
      const expected = await allIds(paolo);
      const first = await service.listPageForView(paolo, { limit: 20 });

      const last = await service.listPageForView(paolo, { limit: 20, cursor: first.nextCursor ?? undefined });

      expect(last.items.map((row) => row.id)).toEqual(expected.slice(20));
      expect(last.nextCursor).toBeNull();
    });

    it('A last page that is exactly full has no next cursor', async () => {
      await insertCases(20);

      const page = await service.listPageForView(paolo, { limit: 20 });

      expect(page.items).toHaveLength(20);
      expect(page.nextCursor).toBeNull();
    });

    it('Neither input behaves as before: every case, newest first, no next cursor', async () => {
      await insertCases(25);

      const page = await service.listPageForView(paolo, {});

      expect(page.items.map((row) => row.id)).toEqual(await allIds(paolo));
      expect(page.items).toHaveLength(25);
      expect(page.nextCursor).toBeNull();
    });

    it('stops at CASE_LIST_LIMIT with neither input, and reads the cases after a cursor with no limit, with no next cursor', async () => {
      await insertCases(CASE_LIST_LIMIT + 5);
      const all = await service.listPageForView(paolo, {});
      expect(all.items).toHaveLength(CASE_LIST_LIMIT);
      expect(all.nextCursor).toBeNull();

      const cursor = all.items[9]?.id;
      const after = await service.listPageForView(paolo, { cursor });

      expect(after.items.map((row) => row.id)).toEqual(all.items.slice(10).map((row) => row.id).concat(
        (await applications.listPage({ tenantId: SEED_IDS.tenant, statuses: [ApplicationStatus.Declined], limit: 5, cursorId: all.items[CASE_LIST_LIMIT - 1]?.id })).map((row) => row.id),
      ));
      expect(after.nextCursor).toBeNull();
    });

    it('Pages stay stable while cases arrive: a new case repeats nothing and skips nothing', async () => {
      await insertCases(25);
      const before = await allIds(paolo);
      const first = await service.listPageForView(paolo, { limit: 20 });

      await insertCase({ status: ApplicationStatus.Declined, createdAt: '2026-12-01T00:00:00.000000+00' });
      const second = await service.listPageForView(paolo, { limit: 20, cursor: first.nextCursor ?? undefined });

      expect(first.items.map((row) => row.id)).toEqual(before.slice(0, 20));
      expect(second.items.map((row) => row.id)).toEqual(before.slice(20));
    });

    it('A case that leaves the view between pages: the next page continues from its position', async () => {
      const recommended = [];
      for (let index = 0; index < 9; index += 1) {
        recommended.push(await insertCase({ status: ApplicationStatus.Recommended }));
      }
      const before = await allIds(rina);
      const first = await service.listPageForView(rina, { limit: 4 });
      const lastOfFirst = first.nextCursor ?? '';
      expect(lastOfFirst).toBe(before[3]);

      await dataSource.query(`UPDATE applications SET status = 'OFFER_ACCEPTED', version = version + 1 WHERE id = $1`, [lastOfFirst]);
      const second = await service.listPageForView(rina, { limit: 4, cursor: lastOfFirst });

      expect(second.items.map((row) => row.id)).toEqual(before.slice(4, 8));
      // A fresh walk from the first page no longer holds the case that left, and repeats or skips nothing else.
      const remaining = before.filter((id) => id !== lastOfFirst);
      expect(remaining).toHaveLength(8);
      expect(await readPages(rina, 4)).toEqual([remaining.slice(0, 4), remaining.slice(4, 8)]);
    });

    it('Cases created in the same millisecond are not skipped: ties and microsecond neighbours appear once, in order', async () => {
      const ties = '2026-11-15T00:00:00.123400+00';
      const specs: NewCase[] = [];
      for (let index = 0; index < 8; index += 1) {
        specs.push({ status: ApplicationStatus.Declined, createdAt: ties });
      }
      for (let index = 0; index < 8; index += 1) {
        specs.push({ status: ApplicationStatus.Declined, createdAt: `2026-11-15T00:00:00.1234${String(index + 1).padStart(2, '0')}+00` });
      }
      for (let index = 0; index < 9; index += 1) {
        specs.push({ status: ApplicationStatus.Declined });
      }
      for (const spec of specs) {
        await insertCase(spec);
      }
      const expected = await allIds(paolo);

      const pages = await readPages(paolo, 7);

      expect(expected).toHaveLength(25);
      expect(pages.flat()).toEqual(expected);
      expect(new Set(pages.flat()).size).toBe(25);
    });

    it('reads the same order as the database for rows one microsecond apart', async () => {
      const ids = [
        await insertCase({ status: ApplicationStatus.Declined, createdAt: '2026-11-15T00:00:00.000001+00' }),
        await insertCase({ status: ApplicationStatus.Declined, createdAt: '2026-11-15T00:00:00.000002+00' }),
        await insertCase({ status: ApplicationStatus.Declined, createdAt: '2026-11-15T00:00:00.000003+00' }),
      ];

      const pages = await readPages(paolo, 1);

      expect(pages).toEqual([[ids[2]], [ids[1]], [ids[0]]]);
    });
  });

  describe('the checked cursor (design D6)', () => {
    it('Unknown cursor: ValidationFailedError naming cursor', async () => {
      await insertCases(3);

      await expectCursorRefused(randomUUID());
    });

    it("Another tenant's case as cursor: the same refusal as an unknown id", async () => {
      await dataSource.query(`INSERT INTO tenants (id, code, name) VALUES ($1, 'other', 'Other tenant')`, [OTHER_TENANT]);
      await dataSource.query(
        `INSERT INTO applicants (id, tenant_id, customer_ref, full_name, date_of_birth, employment_type) VALUES ($1, $2, 'SYN-9999', 'Other Person', '1990-01-01', 'employed')`,
        [OTHER_APPLICANT, OTHER_TENANT],
      );
      const foreign = await insertCase({ status: ApplicationStatus.Declined }, OTHER_TENANT);
      await insertCases(3);
      const unknown = await service.listPageForView(paolo, { limit: 5, cursor: randomUUID() }).catch((error: unknown) => error);
      const other = await service.listPageForView(paolo, { limit: 5, cursor: foreign }).catch((error: unknown) => error);

      expect(other).toBeInstanceOf(ValidationFailedError);
      expect((other as ValidationFailedError).fieldErrors).toEqual((unknown as ValidationFailedError).fieldErrors);
      expect((other as ValidationFailedError).message).toBe((unknown as ValidationFailedError).message);
    });

    it("A cursor outside the caller's view still continues: the approver's older cases, none of the cursor case's fields", async () => {
      const first = await insertCase({ status: ApplicationStatus.Recommended });
      const outside = await insertCase({ status: ApplicationStatus.Submitted });
      const newer = await insertCase({ status: ApplicationStatus.Recommended });

      const page = await service.listPageForView(rina, { limit: 10, cursor: outside });

      expect(page.items.map((row) => row.id)).toEqual([first]);
      expect(newer).not.toBe(first);
      expect(page.nextCursor).toBeNull();
    });
  });

  describe('the booking exceptions scan (design D3)', () => {
    async function failures(count: number): Promise<string[]> {
      return insertCases(count, ApplicationStatus.BookingFailed);
    }

    it('Exceptions in pages: 30 failures give 20 with a cursor, then 10 with none', async () => {
      await failures(30);
      const expected = await allIds(marco, 'booking-exceptions');

      const pages = await readPages(marco, 20, 'booking-exceptions');

      expect(pages.map((page) => page.length)).toEqual([20, 10]);
      expect(pages.flat()).toEqual(expected);
    });

    it('with neither input keeps reading up to the list limit and filtering, with no next cursor', async () => {
      const ids = await failures(3);
      const [booked] = await insertCases(1, ApplicationStatus.Booked);
      paid.add(booked ?? '');

      const page = await service.listPageForView(marco, { view: 'booking-exceptions' });

      expect(page.items.map((row) => row.id)).toEqual([...ids].reverse());
      expect(page.nextCursor).toBeNull();
    });

    it('A short page that still has a next page: booked-and-paid rows between failures, following the links returns every exception once', async () => {
      const exceptions: string[] = [];
      for (let group = 0; group < 4; group += 1) {
        exceptions.push(await insertCase({ status: ApplicationStatus.BookingFailed }));
        for (let index = 0; index < 150; index += 1) {
          paid.add(await insertCase({ status: ApplicationStatus.Booked }));
        }
      }
      // A booked case with no succeeded payout is itself an exception.
      exceptions.push(await insertCase({ status: ApplicationStatus.Booked }));
      const expected = exceptions.slice().reverse();

      const pages = await readPages(marco, 2, 'booking-exceptions');

      expect(pages.flat()).toEqual(expected);
      expect(new Set(pages.flat()).size).toBe(expected.length);
      expect(pages.every((page) => page.length <= 2)).toBe(true);
    });

    it('A short non-empty page at the scan bound: fewer than limit exceptions and a next cursor, and following it loses none', async () => {
      // Chronological insert order, oldest first. Two exceptions older than the bound, then the newest 500 rows
      // (newest first: paid, exception at 100, paid, exception at 300, paid), so the first scan ends at the bound
      // holding exactly two exceptions with limit 5, and one more row exists.
      const older = [
        await insertCase({ status: ApplicationStatus.BookingFailed }),
        await insertCase({ status: ApplicationStatus.BookingFailed }),
      ];
      const newestFirst: string[] = [];
      const inBound: string[] = [];
      for (let position = 0; position < EXCEPTIONS_SCAN_BOUND; position += 1) {
        inBound.push(position === 100 || position === 300 ? 'exception' : 'paid');
      }
      for (const kind of [...inBound].reverse()) {
        if (kind === 'exception') {
          newestFirst.unshift(await insertCase({ status: ApplicationStatus.BookingFailed }));
        } else {
          paid.add(await insertCase({ status: ApplicationStatus.Booked }));
        }
      }
      const expected = [...newestFirst, ...older.slice().reverse()];
      expect(expected).toHaveLength(4);

      const first = await service.listPageForView(marco, { limit: 5, view: 'booking-exceptions' });

      expect(first.items).toHaveLength(2);
      expect(first.items.length).toBeLessThan(5);
      expect(first.nextCursor).not.toBeNull();
      const pages = await readPages(marco, 5, 'booking-exceptions');
      expect(pages[0]).toEqual(first.items.map((row) => row.id));
      expect(pages.flat()).toEqual(expected);
      expect(new Set(pages.flat()).size).toBe(4);
    });

    it('An empty page that still has a next page: 500 paid rows scanned, one more row exists', async () => {
      const older = await insertCase({ status: ApplicationStatus.BookingFailed, createdAt: '2026-10-01T00:00:00.000000+00' });
      for (let index = 0; index < EXCEPTIONS_SCAN_BOUND; index += 1) {
        paid.add(await insertCase({ status: ApplicationStatus.Booked }));
      }
      const spy = jest.spyOn(applications, 'listPage');

      const first = await service.listPageForView(marco, { limit: 5, view: 'booking-exceptions' });

      expect(first.items).toEqual([]);
      expect(first.nextCursor).not.toBeNull();
      expect(spy.mock.calls.map((call) => call[0].limit)).toEqual([
        ...Array.from({ length: EXCEPTIONS_SCAN_BOUND / EXCEPTIONS_SCAN_BATCH }, () => EXCEPTIONS_SCAN_BATCH),
        1,
      ]);
      const second = await service.listPageForView(marco, { limit: 5, cursor: first.nextCursor ?? undefined, view: 'booking-exceptions' });
      expect(second.items.map((row) => row.id)).toEqual([older]);
      expect(second.nextCursor).toBeNull();
      spy.mockRestore();
    });

    it('sends no next cursor when exactly the scan bound of rows exist and none is left to read', async () => {
      for (let index = 0; index < EXCEPTIONS_SCAN_BOUND; index += 1) {
        paid.add(await insertCase({ status: ApplicationStatus.Booked }));
      }

      const page = await service.listPageForView(marco, { limit: 5, view: 'booking-exceptions' });

      expect(page.items).toEqual([]);
      expect(page.nextCursor).toBeNull();
    });

    it('stops at limit + 1 exceptions and names the last one returned as the cursor', async () => {
      const ids = await failures(6);

      const page = await service.listPageForView(marco, { limit: 3, view: 'booking-exceptions' });

      expect(page.items.map((row) => row.id)).toEqual([ids[5], ids[4], ids[3]]);
      expect(page.nextCursor).toBe(ids[3]);
    });

    it('Approver and administrator: the approver view holds no exception and gets an empty page with no cursor', async () => {
      await failures(3);

      const page = await service.listPageForView(rina, { limit: 20, view: 'booking-exceptions' });

      expect(page.items).toEqual([]);
      expect(page.nextCursor).toBeNull();
    });

    it('checks the cursor for the exceptions list too', async () => {
      await failures(2);

      const failure = await service.listPageForView(marco, { limit: 5, cursor: randomUUID(), view: 'booking-exceptions' }).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ValidationFailedError);
    });
  });
});
