import {
  ApplicationStatus,
  ConcurrentUpdateError,
  IdempotencyKeyReusedError,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  Role,
  RoleNotAllowedError,
  SelfCheckNotAllowedError,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';
import { bookingActionFingerprint } from './booking-action-fingerprint';
import { BOOKING_CHECK_BOOKING_CONSTRAINT } from './booking-checks.repository';
import { BookingReplay } from './booking-replay';
import { BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT } from './booking-request-outcomes.repository';
import { CheckBookingService } from './check-booking.service';

const APPLICATION_ID = 'a1000000-0000-4000-8000-000000000401';
const KEY = 'b1000000-0000-4000-8000-000000000001';
const request = { version: 5 } as const;
const fingerprint = bookingActionFingerprint('check', APPLICATION_ID, request);
const ella: Principal = { userId: 'u-5', tenantId: 't-1', displayName: 'Ella Reyes', role: Role.LoanOperationsSupervisor, console: 'backoffice' };
const lito: Principal = { ...ella, userId: 'u-6', displayName: 'Lito Ramos' };
const marcoPromoted: Principal = { ...ella, userId: 'u-3', displayName: 'Marco Bautista' };

const booking = { id: 'k-1', applicationId: APPLICATION_ID, makerId: 'u-3', bookingKey: 'bk', disbursementKey: 'dk', destinationAccount: '100200300401' };
const offer = { amount: toDecimal('150000.00'), tenorMonths: 24, monthlyAddOnRate: toDecimal('1.6'), processingFeeRate: toDecimal('2') };

function attempt(overrides: object = {}) {
  return {
    id: 'att-1',
    sequence: 1,
    kind: 'book',
    requestKind: 'check',
    requestKey: KEY,
    triggeredBy: 'u-5',
    outcome: 'succeeded',
    unavailableCause: null,
    rejectionCode: null,
    mismatchFields: null,
    loanAccountNumber: 'SIM-LA-000001',
    netAmount: null,
    processingFee: null,
    disbursementReference: null,
    disbursedAmount: null,
    resultingStatus: 'BOOKED',
    resultingVersion: 6,
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    ...overrides,
  };
}

function uniqueViolation(constraint: string): QueryFailedError {
  return new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate'), { code: '23505', constraint }));
}

function setup(
  options: {
    status?: ApplicationStatus;
    version?: number;
    application?: object | null;
    keyUse?: object | null;
    keyUseAfterLock?: object | null;
    keysAfterFailure?: object | null;
    bookAnswer?: object;
    payout?: object;
    moveImpl?: jest.Mock;
    checkImpl?: jest.Mock;
    storedBooking?: object | null;
  } = {},
) {
  const application =
    options.application === undefined
      ? { id: APPLICATION_ID, tenantId: 't-1', applicantId: 'p-1', status: options.status ?? ApplicationStatus.BookingPendingCheck, version: options.version ?? 5 }
      : options.application;
  const find = jest.fn();
  find.mockResolvedValueOnce(options.keyUse ?? null);
  find.mockResolvedValueOnce(options.keyUseAfterLock ?? null);
  find.mockResolvedValue(options.keysAfterFailure ?? null);
  const keys = { find, lock: jest.fn().mockResolvedValue(undefined) };
  const book = jest.fn().mockResolvedValue(options.bookAnswer ?? { outcome: 'succeeded', account: { accountNumber: 'SIM-LA-000001', provider: 'Simulated core banking' }, netAmount: '147000.00', processingFee: '3000.00' });
  const move = options.moveImpl ?? jest.fn().mockResolvedValue({ version: 6, sequence: 5 });
  const manager = { tx: true };
  const dataSource = { transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)) };
  const checks = { record: options.checkImpl ?? jest.fn().mockResolvedValue({ id: 'chk-1' }) };
  const attempts = {
    record: jest.fn().mockImplementation((_m: unknown, row: object) => Promise.resolve(attempt(row))),
    nextSequence: jest.fn().mockResolvedValue(1),
    listForRequestKey: jest.fn().mockResolvedValue([attempt()]),
  };
  const outcomes = { record: jest.fn().mockImplementation((_m: unknown, row: object) => Promise.resolve({ ...row, resultingStatus: 'BOOKED' })), findByRequestKey: jest.fn().mockResolvedValue(null) };
  const payout = { run: jest.fn().mockResolvedValue(options.payout ?? { kind: 'recorded', attempt: attempt({ id: 'att-2', sequence: 2, kind: 'disburse', resultingStatus: 'DISBURSED', resultingVersion: 7 }), status: 'DISBURSED', version: 7 }) };
  const offers = { findByApplicationId: jest.fn().mockResolvedValue(offer) };
  const service = new CheckBookingService(
    dataSource as never,
    { findByIdInTenant: jest.fn().mockResolvedValue(application) } as never,
    { move } as never,
    {
      findByApplicationId: jest.fn().mockResolvedValue(booking),
      findById: jest.fn().mockResolvedValue(options.storedBooking === undefined ? booking : options.storedBooking),
    } as never,
    checks as never,
    attempts as never,
    outcomes as never,
    offers as never,
    new BookingReplay(keys as never, attempts as never, outcomes as never, offers as never),
    { book } as never,
    payout as never,
  );
  return { service, keys, book, move, checks, attempts, outcomes, payout, dataSource };
}

describe('CheckBookingService: pre-checks send nothing to the core (loan-booking spec)', () => {
  it('refuses a role that is not a supervisor with ROLE_NOT_ALLOWED', async () => {
    const { service, book } = setup();
    await expect(service.check({ ...ella, role: Role.LoanOperations }, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(RoleNotAllowedError);
    expect(book).not.toHaveBeenCalled();
  });

  it('refuses an unknown case with NOT_FOUND', async () => {
    const { service, book } = setup({ application: null });
    await expect(service.check(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(NotFoundError);
    expect(book).not.toHaveBeenCalled();
  });

  it('refuses a stale version with CONCURRENT_UPDATE, before the status', async () => {
    const { service, book } = setup({ version: 6, status: ApplicationStatus.OfferAccepted });
    await expect(service.check(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expect(book).not.toHaveBeenCalled();
  });

  it('refuses a case that is not BOOKING_PENDING_CHECK at the current version with INVALID_STATUS_TRANSITION', async () => {
    const { service, book } = setup({ status: ApplicationStatus.Booked });
    await expect(service.check(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(InvalidStatusTransitionError);
    expect(book).not.toHaveBeenCalled();
  });

  it('refuses the maker, whatever role they hold now, with SELF_CHECK_NOT_ALLOWED and sends nothing', async () => {
    const { service, book, dataSource } = setup();
    await expect(service.check(marcoPromoted, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(SelfCheckNotAllowedError);
    expect(book).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['a submit', { action: 'submit', booking: {} }],
    ['a retry', { action: 'retry', attempts: [] }],
  ])('refuses a key used for %s with IDEMPOTENCY_KEY_REUSED, before any other check', async (_name, keyUse) => {
    const { service, book } = setup({ keyUse, status: ApplicationStatus.OfferAccepted });
    await expect(service.check(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(book).not.toHaveBeenCalled();
  });
});

describe('CheckBookingService: a performed check', () => {
  it('books, then pays out: the result is DISBURSED at the payout version with both attempts, as one request', async () => {
    const { service, book, move, checks, attempts, payout } = setup();
    const { result, replayed } = await service.check(ella, APPLICATION_ID, request, KEY);

    expect(replayed).toBe(false);
    expect(book).toHaveBeenCalledTimes(1);
    expect(checks.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ checkerId: 'u-5', idempotencyKey: KEY, requestFingerprint: fingerprint }));
    expect(attempts.record.mock.calls[0]?.[1]).toMatchObject({ kind: 'book', requestKind: 'check', requestKey: KEY, resultingStatus: 'BOOKED', resultingVersion: 6 });
    expect(move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'BOOKING_PENDING_CHECK',
        to: 'BOOKED',
        expectedVersion: 5,
        actor: { type: 'staff', userId: 'u-5', role: Role.LoanOperationsSupervisor },
        reason: 'Checked and booked. Loan account SIM-LA-000001 (Simulated core banking).',
      }),
    );
    expect(payout.run).toHaveBeenCalledWith(expect.objectContaining({ requestKind: 'check', requestKey: KEY, startVersion: 6 }));
    expect(result).toMatchObject({ applicationId: APPLICATION_ID, status: 'DISBURSED', version: 7 });
    expect(result.outcome).toHaveLength(2);
    expect(result.payout).toBeUndefined();
  });

  it('answers BOOKED at the booking version with a failed payout attempt', async () => {
    const failed = attempt({ id: 'att-2', sequence: 2, kind: 'disburse', outcome: 'unavailable', unavailableCause: 'outage', resultingStatus: 'BOOKED', resultingVersion: 6 });
    const { service } = setup({ payout: { kind: 'recorded', attempt: failed, status: 'BOOKED', version: 6 } });
    const { result } = await service.check(ella, APPLICATION_ID, request, KEY);
    expect(result).toMatchObject({ status: 'BOOKED', version: 6 });
    expect(result.outcome).toHaveLength(2);
  });

  it('moves to BOOKING_FAILED without a payout when the core does not agree, naming the cause and no person', async () => {
    const { service, move, payout } = setup({ bookAnswer: { outcome: 'unavailable', cause: 'outage' } });
    const { result } = await service.check(ella, APPLICATION_ID, request, KEY);

    expect(move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ to: 'BOOKING_FAILED', reason: 'Core banking (simulated) is unavailable (outage); no account was created.' }),
    );
    expect(payout.run).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'BOOKING_FAILED', version: 6 });
  });

  it('writes its own outcome row and answers BOOKED with the note when another request disbursed the case meanwhile', async () => {
    const { service, outcomes, attempts } = setup({ payout: { kind: 'case_moved' } });
    const { result } = await service.check(ella, APPLICATION_ID, request, KEY);

    expect(outcomes.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ requestKey: KEY, requestKind: 'check', payoutOutcome: 'completed_by_another_request', resultingVersion: 6 }),
    );
    expect(attempts.record).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'BOOKED', version: 6, payout: 'completed by another request' });
    expect(result.outcome).toHaveLength(1);
  });

  it('reads back an outcome row a concurrent write of the same key stored first', async () => {
    const { service, outcomes } = setup({ payout: { kind: 'case_moved' } });
    outcomes.record.mockRejectedValueOnce(uniqueViolation(BOOKING_REQUEST_OUTCOME_KEY_CONSTRAINT));
    outcomes.findByRequestKey.mockResolvedValueOnce({ resultingStatus: 'BOOKED', resultingVersion: 6 });
    const { result } = await service.check(ella, APPLICATION_ID, request, KEY);
    expect(result.payout).toBe('completed by another request');
  });
});

describe('CheckBookingService: concurrency and idempotency', () => {
  it('compares maker and checker again in the transaction, storing nothing for the maker', async () => {
    const { service, checks } = setup({ storedBooking: { ...booking, makerId: 'u-5' } });
    await expect(service.check(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(SelfCheckNotAllowedError);
    expect(checks.record).not.toHaveBeenCalled();
  });

  it('fails as a defect, not as a self-check refusal, when the booking is no longer stored in the transaction', async () => {
    const { service, checks } = setup({ storedBooking: null });
    const error = await service.check(ella, APPLICATION_ID, request, KEY).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SelfCheckNotAllowedError);
    expect(checks.record).not.toHaveBeenCalled();
  });

  it('answers 409 CONCURRENT_UPDATE when another check won the booking under another key', async () => {
    const { service, payout } = setup({ checkImpl: jest.fn().mockRejectedValue(uniqueViolation(BOOKING_CHECK_BOOKING_CONSTRAINT)) });
    await expect(service.check(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expect(payout.run).not.toHaveBeenCalled();
  });

  it('answers 409 CONCURRENT_UPDATE when the move loses the version', async () => {
    const { service } = setup({ moveImpl: jest.fn().mockRejectedValue(new ConcurrentUpdateError()) });
    await expect(service.check(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('replays when a concurrent request with the same key, user and body stored first', async () => {
    const check = { idempotencyKey: KEY, checkerId: 'u-5', applicationId: APPLICATION_ID, requestFingerprint: fingerprint };
    const { service, book } = setup({ checkImpl: jest.fn().mockRejectedValue(uniqueViolation(BOOKING_CHECK_BOOKING_CONSTRAINT)), keysAfterFailure: { action: 'check', check } });
    const { replayed } = await service.check(ella, APPLICATION_ID, request, KEY);
    expect(replayed).toBe(true);
    expect(book).toHaveBeenCalledTimes(1);
  });

  it('answers the original result for a replay, calling nothing and storing nothing', async () => {
    const check = { idempotencyKey: KEY, checkerId: 'u-5', applicationId: APPLICATION_ID, requestFingerprint: fingerprint };
    const { service, book, payout, dataSource, attempts, outcomes } = setup({ keyUse: { action: 'check', check } });
    outcomes.findByRequestKey.mockResolvedValue({ resultingStatus: 'BOOKED', resultingVersion: 6 });

    const { result, replayed } = await service.check(ella, APPLICATION_ID, request, KEY);

    expect(replayed).toBe(true);
    expect(attempts.listForRequestKey).toHaveBeenCalledWith('t-1', KEY);
    expect(result).toMatchObject({ applicationId: APPLICATION_ID, status: 'BOOKED', version: 6, payout: 'completed by another request' });
    expect(book).not.toHaveBeenCalled();
    expect(payout.run).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('refuses the key from another supervisor, for another case or for another version with IDEMPOTENCY_KEY_REUSED', async () => {
    const check = { idempotencyKey: KEY, checkerId: 'u-5', applicationId: APPLICATION_ID, requestFingerprint: fingerprint };
    const { service, book, keys } = setup();
    keys.find.mockReset();
    keys.find.mockResolvedValue({ action: 'check', check });
    await expect(service.check(lito, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    await expect(service.check(ella, 'a1000000-0000-4000-8000-000000000402', request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    await expect(service.check(ella, APPLICATION_ID, { version: 6 }, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(book).not.toHaveBeenCalled();
  });
});
