import {
  type CoreBankingPort,
  type CreateLoanAccountRequest,
  type Disbursement,
  type DisbursementPort,
  type DisburseRequest,
  type LoanAccount,
  type PortCallOptions,
  ServiceRejectedError,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  type BookingActionResult,
  type BookingAttemptView,
  ConcurrentUpdateError,
  IdempotencyKeyReusedError,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  RetryNotAvailableError,
  Role,
  RoleNotAllowedError,
  SelfCheckNotAllowedError,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';
import { Offer } from '../offers/offer.entity';
import { bookingActionFingerprint } from './booking-action-fingerprint';
import { BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT } from './booking-attempts.repository';
import { CoreBookingCall, loanAccountRequestFor } from './core-booking-call';
import { PayoutStep } from './payout-step';
import { RetryBookingService } from './retry-booking.service';
import { BookingReplay } from './booking-replay';

const APPLICATION_ID = 'a1000000-0000-4000-8000-000000000401';
const KEY = 'c1000000-0000-4000-8000-000000000001';
const request = { version: 6 } as const;
const fingerprint = bookingActionFingerprint('booking_retry', APPLICATION_ID, request);
const TIMEOUT_MS = 50;

const marco: Principal = { userId: 'u-3', tenantId: 't-1', displayName: 'Marco Bautista', role: Role.LoanOperations, console: 'backoffice' };
const nina: Principal = { ...marco, userId: 'u-7', displayName: 'Nina Cruz' };
const ella: Principal = { ...marco, userId: 'u-5', displayName: 'Ella Reyes', role: Role.LoanOperationsSupervisor };

const LINES = [
  { instalmentNumber: 1, dueDate: '2027-01-28', instalment: '5000.00', principalPart: '4000.00', interestPart: '1000.00' },
  { instalmentNumber: 2, dueDate: '2027-02-28', instalment: '5000.00', principalPart: '4000.00', interestPart: '1000.00' },
];
const offer = Object.assign(new Offer(), {
  amount: toDecimal('10000.00'),
  tenorMonths: 2,
  monthlyAddOnRate: toDecimal('1.6'),
  processingFeeRate: toDecimal('2'),
  interest: toDecimal('2000.00'),
  totalOfPayments: toDecimal('10000.00'),
  processingFee: toDecimal('200.00'),
  schedule: LINES,
});
const application = { id: APPLICATION_ID, tenantId: 't-1', applicantId: 'p-1' };
const booking = { id: 'k-1', applicationId: APPLICATION_ID, makerId: 'u-3', bookingKey: 'bk-1', disbursementKey: 'dk-1', destinationAccount: '100200300401' };

function account(overrides: Partial<LoanAccount> = {}): LoanAccount {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: 'SIM-LA-000001',
    accountNumber: 'SIM-LA-000001',
    externalReference: APPLICATION_ID,
    borrowerReference: 'p-1',
    principal: '10000.00',
    tenorMonths: 2,
    monthlyAddOnRatePercent: '1.6000',
    processingFeeRatePercent: '2.0000',
    interest: '2000.00',
    totalOfPayments: '10000.00',
    processingFee: '200.00',
    valueDate: '2026-12-01',
    maturityDate: '2027-02-28',
    createdAt: '2026-12-01T00:00:00.000Z',
    schedule: LINES,
    ...overrides,
  };
}

function disbursement(): Disbursement {
  return {
    simulated: true,
    provider: 'Simulated disbursement',
    reference: 'SIM-DB-000001',
    accountNumber: 'SIM-LA-000001',
    amount: '9800.00',
    destinationAccount: '100200300401',
    disbursedAt: '2026-12-01T00:00:00.000Z',
  };
}

function storedAttempt(overrides: object = {}) {
  return {
    id: 'att-x',
    applicationId: APPLICATION_ID,
    sequence: 1,
    kind: 'book',
    requestKind: 'check',
    requestKey: 'earlier-key',
    requestFingerprint: 'earlier-fp',
    triggeredBy: 'u-5',
    outcome: 'unavailable',
    unavailableCause: 'outage',
    rejectionCode: null,
    mismatchFields: null,
    loanAccountNumber: null,
    netAmount: null,
    processingFee: null,
    disbursementReference: null,
    disbursedAmount: null,
    resultingStatus: 'BOOKING_FAILED',
    resultingVersion: 6,
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    ...overrides,
  };
}

/** A retry's outcome is always its attempts (only a submit's is the booking). */
function attemptsOf(result: BookingActionResult): readonly BookingAttemptView[] {
  return result.outcome as readonly BookingAttemptView[];
}

function uniqueViolation(constraint: string): QueryFailedError {
  return new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate'), { code: '23505', constraint }));
}

interface Options {
  role?: Principal['role'];
  status?: ApplicationStatus;
  version?: number;
  application?: object | null;
  /** The latest book attempt before the retry. */
  latestBook?: object | null;
  keyUse?: object | null;
  keyUseAfterLock?: object | null;
  keysAfterFailure?: object | null;
  core?: (request: CreateLoanAccountRequest, options: PortCallOptions | undefined) => Promise<LoanAccount>;
  disburse?: (request: DisburseRequest, state: { locked: { status: ApplicationStatus; version: number } | null }) => Promise<Disbursement>;
  check?: object | null;
  storedBooking?: object;
  /** The application row as it is when the retry locks it. */
  locked?: { status: ApplicationStatus; version: number } | null;
}

function setup(options: Options = {}) {
  const status = options.status ?? ApplicationStatus.BookingFailed;
  const version = options.version ?? 6;
  const state = { locked: options.locked === undefined ? { status, version } : options.locked };

  const coreCalls: { request: CreateLoanAccountRequest; options: PortCallOptions | undefined }[] = [];
  const corePort = {
    createLoanAccount: (req: CreateLoanAccountRequest, callOptions?: PortCallOptions) => {
      coreCalls.push({ request: req, options: callOptions });
      return (options.core ?? (() => Promise.resolve(account())))(req, callOptions);
    },
  } as unknown as CoreBankingPort;
  const payoutCalls: { request: DisburseRequest; options: PortCallOptions | undefined }[] = [];
  const disbursePort = {
    disburse: (req: DisburseRequest, callOptions?: PortCallOptions) => {
      payoutCalls.push({ request: req, options: callOptions });
      return (options.disburse ?? (() => Promise.resolve(disbursement())))(req, state);
    },
  } satisfies DisbursementPort;

  const manager = { findOne: jest.fn().mockImplementation(() => Promise.resolve(state.locked)) };
  const dataSource = { transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)) };
  // Moving the case changes what the next lock reads, as the database would.
  const move = jest.fn().mockImplementation((_m: unknown, moved: { to: ApplicationStatus; expectedVersion: number }) => {
    state.locked = { status: moved.to, version: moved.expectedVersion + 1 };
    return Promise.resolve({ version: moved.expectedVersion + 1, sequence: 9 });
  });

  const find = jest.fn();
  find.mockResolvedValueOnce(options.keyUse ?? null);
  find.mockResolvedValueOnce(options.keyUseAfterLock ?? null);
  find.mockResolvedValue(options.keysAfterFailure ?? null);
  const keys = { find, lock: jest.fn().mockResolvedValue(undefined) };

  let next = 0;
  const attempts = {
    record: jest.fn().mockImplementation((_m: unknown, row: object) => Promise.resolve(storedAttempt({ id: `att-${++next}`, ...row }))),
    nextSequence: jest.fn().mockImplementation(() => Promise.resolve(next + 2)),
    findLatest: jest
      .fn()
      .mockResolvedValue(options.latestBook === undefined ? storedAttempt() : options.latestBook),
  };
  const outcomes = {
    record: jest.fn().mockImplementation((_m: unknown, row: object) => Promise.resolve({ ...row, resultingStatus: 'BOOKED' })),
    findByRequestKey: jest.fn().mockResolvedValue(null),
  };
  const checks = { findByBookingId: jest.fn().mockResolvedValue(options.check === undefined ? { id: 'chk-1', checkerId: 'u-5' } : options.check) };
  const bookings = {
    findByApplicationId: jest.fn().mockResolvedValue(booking),
    findById: jest.fn().mockResolvedValue(options.storedBooking ?? booking),
  };
  const applications = {
    findByIdInTenant: jest.fn().mockResolvedValue(options.application === undefined ? { ...application, status, version } : options.application),
  };
  const lifecycle = { move };

  const payoutStep = new PayoutStep(dataSource as never, disbursePort, TIMEOUT_MS, lifecycle as never, attempts as never);
  const offers = { findByApplicationId: jest.fn().mockResolvedValue(offer) };
  const service = new RetryBookingService(
    dataSource as never,
    applications as never,
    lifecycle as never,
    bookings as never,
    checks as never,
    attempts as never,
    outcomes as never,
    offers as never,
    new BookingReplay(keys as never, attempts as never, outcomes as never, offers as never),
    new CoreBookingCall(corePort, TIMEOUT_MS),
    payoutStep,
  );
  return { service, keys, move, attempts, outcomes, dataSource, coreCalls, payoutCalls, state };
}

function retry(setupResult: ReturnType<typeof setup>, principal: Principal = marco, body: { version: number } = request) {
  return setupResult.service.retry(principal, APPLICATION_ID, body, KEY);
}

function expectNothingSent(s: ReturnType<typeof setup>): void {
  expect(s.coreCalls).toHaveLength(0);
  expect(s.payoutCalls).toHaveLength(0);
  expect(s.dataSource.transaction).not.toHaveBeenCalled();
  expect(s.attempts.record).not.toHaveBeenCalled();
}

describe('RetryBookingService: pre-checks send nothing to any service (loan-booking spec)', () => {
  it.each([
    ['a supervisor', ella],
    ['a loan officer', { ...marco, role: Role.LoanOfficer }],
  ])('refuses %s with ROLE_NOT_ALLOWED', async (_name, principal) => {
    const s = setup();
    await expect(retry(s, principal)).rejects.toBeInstanceOf(RoleNotAllowedError);
    expectNothingSent(s);
  });

  it('refuses an unknown case with NOT_FOUND', async () => {
    const s = setup({ application: null });
    await expect(retry(s)).rejects.toBeInstanceOf(NotFoundError);
    expectNothingSent(s);
  });

  it('refuses a stale version with CONCURRENT_UPDATE, before the status', async () => {
    const s = setup({ version: 7, status: ApplicationStatus.Booked });
    await expect(retry(s)).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expectNothingSent(s);
  });

  it.each([ApplicationStatus.Disbursed, ApplicationStatus.Booked, ApplicationStatus.BookingPendingCheck])(
    'refuses a %s case at the current version with INVALID_STATUS_TRANSITION, before any attempt is looked at',
    async (status) => {
      const s = setup({ status, latestBook: storedAttempt({ outcome: 'rejected' }) });
      await expect(retry(s)).rejects.toBeInstanceOf(InvalidStatusTransitionError);
      expectNothingSent(s);
    },
  );

  it.each(['rejected', 'mismatch'] as const)('refuses a latest cause of %s with RETRY_NOT_AVAILABLE naming it', async (outcome) => {
    const s = setup({ latestBook: storedAttempt({ outcome }) });
    const error = await retry(s).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RetryNotAvailableError);
    expect((error as RetryNotAvailableError).blockingCause).toBe(outcome);
    expectNothingSent(s);
  });

  it.each([
    ['a submit', { action: 'submit', booking: {} }],
    ['a check', { action: 'check', check: {} }],
    ['a retry by another user', { action: 'retry', attempts: [storedAttempt({ triggeredBy: 'u-7', requestFingerprint: fingerprint })] }],
    [
      'a payout retry (its fingerprint names another action)',
      { action: 'retry', attempts: [storedAttempt({ triggeredBy: 'u-3', requestFingerprint: bookingActionFingerprint('payout_retry', APPLICATION_ID, request) })] },
    ],
    ['a retry of another case', { action: 'retry', attempts: [storedAttempt({ triggeredBy: 'u-3', requestFingerprint: bookingActionFingerprint('booking_retry', 'a1000000-0000-4000-8000-000000000402', request) })] }],
    ['a retry sent for another version', { action: 'retry', attempts: [storedAttempt({ triggeredBy: 'u-3', requestFingerprint: bookingActionFingerprint('booking_retry', APPLICATION_ID, { version: 5 }) })] }],
  ])('refuses a key used for %s with IDEMPOTENCY_KEY_REUSED, before any other check', async (_name, keyUse) => {
    const s = setup({ keyUse, status: ApplicationStatus.Disbursed });
    await expect(retry(s)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expectNothingSent(s);
  });
});

describe('RetryBookingService: a successful retry', () => {
  it('sends the core the booking key and the identical request, with an AbortSignal (G-14)', async () => {
    const s = setup();
    await retry(s);

    expect(s.coreCalls).toHaveLength(1);
    expect(s.coreCalls[0]?.request).toEqual(loanAccountRequestFor('t-1', application, booking, offer));
    expect(s.coreCalls[0]?.request.idempotencyKey).toBe('bk-1');
    expect(s.coreCalls[0]?.options?.signal).toBeInstanceOf(AbortSignal);
  });

  it('stores the attempt, moves BOOKING_FAILED to BOOKED as the retrier naming no person, and stores no check', async () => {
    const s = setup();
    await retry(s);

    expect(s.attempts.record.mock.calls[0]?.[1]).toMatchObject({
      kind: 'book',
      triggeredBy: 'u-3',
      requestKind: 'booking_retry',
      requestKey: KEY,
      requestFingerprint: fingerprint,
      outcome: 'succeeded',
      loanAccountNumber: 'SIM-LA-000001',
      resultingStatus: 'BOOKED',
      resultingVersion: 7,
    });
    expect(s.move).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        from: 'BOOKING_FAILED',
        to: 'BOOKED',
        expectedVersion: 6,
        actor: { type: 'staff', userId: 'u-3', role: Role.LoanOperations },
        reason: 'Booking retried with the same key; the earlier check stands. Loan account SIM-LA-000001 (Simulated core banking).',
        changes: { before: { status: 'BOOKING_FAILED' }, after: { status: 'BOOKED', bookingId: 'k-1', checkId: 'chk-1', attemptId: 'att-1' } },
      }),
    );
  });

  it('takes the key lock and looks the key up again, in the transaction, before it stores anything', async () => {
    const s = setup();
    await retry(s);

    expect(s.keys.lock).toHaveBeenCalledWith(expect.anything(), KEY);
    expect(s.keys.find).toHaveBeenNthCalledWith(2, 't-1', KEY, expect.anything());
    expect(s.keys.lock.mock.invocationCallOrder[0]).toBeLessThan(s.attempts.record.mock.invocationCallOrder[0] as number);
  });

  it('then pays out as the retrier with an AbortSignal, ending DISBURSED with both attempts', async () => {
    const s = setup();
    const { result, replayed } = await retry(s);

    expect(replayed).toBe(false);
    expect(s.payoutCalls).toHaveLength(1);
    expect(s.payoutCalls[0]?.request).toMatchObject({ idempotencyKey: 'dk-1', amount: '9800.00', destinationAccount: '100200300401' });
    expect(s.payoutCalls[0]?.options?.signal).toBeInstanceOf(AbortSignal);
    expect(s.attempts.record.mock.calls[1]?.[1]).toMatchObject({ kind: 'disburse', triggeredBy: 'u-3', requestKind: 'booking_retry', requestKey: KEY, resultingStatus: 'DISBURSED', resultingVersion: 8 });
    expect(s.move).toHaveBeenNthCalledWith(2, expect.anything(), expect.objectContaining({ from: 'BOOKED', to: 'DISBURSED', expectedVersion: 7, actor: { type: 'staff', userId: 'u-3', role: Role.LoanOperations } }));
    expect(result).toMatchObject({ applicationId: APPLICATION_ID, status: 'DISBURSED', version: 8 });
    expect(attemptsOf(result).map((attempt) => attempt.kind)).toEqual(['book', 'disburse']);
    expect(result.payout).toBeUndefined();
  });

  it('answers BOOKED at the booking version when the payout fails, keeping the booking', async () => {
    const s = setup({ disburse: () => Promise.reject(new ServiceUnavailableError('disbursement', 'outage')) });
    const { result } = await retry(s);

    expect(result).toMatchObject({ status: 'BOOKED', version: 7 });
    expect(attemptsOf(result).map((attempt) => attempt.kind)).toEqual(['book', 'disburse']);
    expect(s.move).toHaveBeenCalledTimes(1);
  });

  it('writes its own outcome row, no payout attempt, and answers BOOKED with the note when another request disbursed the case', async () => {
    const s = setup({
      disburse: (_request, state) => {
        state.locked = { status: ApplicationStatus.Disbursed, version: 8 };
        return Promise.resolve(disbursement());
      },
    });
    const { result } = await retry(s);

    expect(s.outcomes.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ requestKey: KEY, requestKind: 'booking_retry', payoutOutcome: 'completed_by_another_request', resultingVersion: 7 }),
    );
    expect(s.attempts.record).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: 'BOOKED', version: 7, payout: 'completed by another request' });
    expect(attemptsOf(result)).toHaveLength(1);
  });
});

describe('RetryBookingService: a retry that fails again records its attempt only', () => {
  it.each([
    ['unavailable', () => Promise.reject(new ServiceUnavailableError('core_banking', 'outage')), { unavailableCause: 'outage' }],
    ['rejected', () => Promise.reject(new ServiceRejectedError('core_banking', 'INVALID_REQUEST')), { rejectionCode: 'INVALID_REQUEST' }],
    ['mismatch', () => Promise.resolve(account({ interest: '2000.01' })), { mismatchFields: ['interest'], loanAccountNumber: 'SIM-LA-000001' }],
  ] as const)('stores one %s attempt at the starting version, with no move, no payout and no history', async (outcome, core, columns) => {
    const s = setup({ core });
    const { result, replayed } = await retry(s);

    expect(replayed).toBe(false);
    expect(s.attempts.record).toHaveBeenCalledTimes(1);
    expect(s.attempts.record.mock.calls[0]?.[1]).toMatchObject({ outcome, ...columns, requestKind: 'booking_retry', resultingStatus: 'BOOKING_FAILED', resultingVersion: 6 });
    expect(s.move).not.toHaveBeenCalled();
    expect(s.payoutCalls).toHaveLength(0);
    expect(result).toMatchObject({ status: 'BOOKING_FAILED', version: 6 });
    expect(attemptsOf(result)).toHaveLength(1);
    expect(attemptsOf(result)[0]).toMatchObject({ outcome });
  });
});

describe('RetryBookingService: concurrency', () => {
  it.each([
    ['failed', () => Promise.reject(new ServiceUnavailableError('core_banking', 'outage'))],
    ['succeeded', () => Promise.resolve(account())],
  ] as const)('answers 409 CONCURRENT_UPDATE and stores nothing when the core call %s and another request moved the case meanwhile', async (_name, core) => {
    const s = setup({ core, locked: { status: ApplicationStatus.Disbursed, version: 8 } });
    await expect(retry(s)).rejects.toBeInstanceOf(ConcurrentUpdateError);

    expect(s.coreCalls).toHaveLength(1);
    expect(s.attempts.record).not.toHaveBeenCalled();
    expect(s.move).not.toHaveBeenCalled();
    expect(s.payoutCalls).toHaveLength(0);
  });

  it('refuses with SELF_CHECK_NOT_ALLOWED and stores nothing if the stored check is by the booking maker', async () => {
    const s = setup({ check: { id: 'chk-1', checkerId: 'u-3' } });
    await expect(retry(s)).rejects.toBeInstanceOf(SelfCheckNotAllowedError);
    expect(s.attempts.record).not.toHaveBeenCalled();
    expect(s.move).not.toHaveBeenCalled();
  });

  it('lets the maker retry: Marco, who submitted the booking, is not refused', async () => {
    const s = setup();
    const { result } = await retry(s, marco);
    expect(result.status).toBe('DISBURSED');
  });

  it('answers a replay, storing nothing, when the key was used since the pre-check', async () => {
    const used = { action: 'retry', attempts: [storedAttempt({ requestKey: KEY, requestFingerprint: fingerprint, triggeredBy: 'u-3', resultingStatus: 'BOOKED', resultingVersion: 7, outcome: 'succeeded', loanAccountNumber: 'SIM-LA-000001' })] };
    const s = setup({ keyUseAfterLock: used });
    const { result, replayed } = await retry(s);

    expect(replayed).toBe(true);
    expect(result).toMatchObject({ status: 'BOOKED', version: 7 });
    expect(s.attempts.record).not.toHaveBeenCalled();
    expect(s.move).not.toHaveBeenCalled();
    expect(s.payoutCalls).toHaveLength(0);
  });

  it('refuses with IDEMPOTENCY_KEY_REUSED when the key found under the lock belongs to a check', async () => {
    const s = setup({ keyUseAfterLock: { action: 'check', check: {} } });
    await expect(retry(s)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(s.attempts.record).not.toHaveBeenCalled();
  });

  it('treats a sequence collision as a concurrent request: a replay if it used this key, else CONCURRENT_UPDATE', async () => {
    const used = { action: 'retry', attempts: [storedAttempt({ requestKey: KEY, requestFingerprint: fingerprint, triggeredBy: 'u-3' })] };
    const replayed = setup({ keysAfterFailure: used });
    replayed.attempts.record.mockRejectedValueOnce(uniqueViolation(BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT));
    expect((await retry(replayed)).replayed).toBe(true);

    const lost = setup();
    lost.attempts.record.mockRejectedValueOnce(uniqueViolation(BOOKING_ATTEMPT_SEQUENCE_CONSTRAINT));
    await expect(retry(lost)).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('lets another unique violation surface as the defect it is', async () => {
    const s = setup();
    s.attempts.record.mockRejectedValueOnce(uniqueViolation('some_other_key'));
    await expect(retry(s)).rejects.toBeInstanceOf(QueryFailedError);
  });
});

describe('RetryBookingService: a replay returns what the request recorded and calls nothing', () => {
  const replayedAttempts = [
    storedAttempt({ id: 'a-1', sequence: 2, requestKind: 'booking_retry', requestKey: KEY, requestFingerprint: fingerprint, triggeredBy: 'u-3', outcome: 'succeeded', loanAccountNumber: 'SIM-LA-000001', resultingStatus: 'BOOKED', resultingVersion: 7 }),
  ];

  it('rebuilds a request whose payout lost the race from its attempt and its outcome row', async () => {
    const s = setup({ keyUse: { action: 'retry', attempts: replayedAttempts }, status: ApplicationStatus.Disbursed, version: 8 });
    s.outcomes.findByRequestKey.mockResolvedValue({ resultingStatus: 'BOOKED', resultingVersion: 7 });

    const { result, replayed } = await retry(s);

    expect(replayed).toBe(true);
    expect(s.outcomes.findByRequestKey).toHaveBeenCalledWith('t-1', KEY);
    expect(result).toMatchObject({ applicationId: APPLICATION_ID, status: 'BOOKED', version: 7, payout: 'completed by another request' });
    expectNothingSent(s);
  });

  it('refuses the same key from another loan operations user', async () => {
    const s = setup({ keyUse: { action: 'retry', attempts: replayedAttempts } });
    await expect(retry(s, nina)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expectNothingSent(s);
  });
});
