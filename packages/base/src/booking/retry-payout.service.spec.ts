import {
  type Disbursement,
  type DisbursementPort,
  type DisburseRequest,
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
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';
import { bookingActionFingerprint } from './booking-action-fingerprint';
import { BOOKING_ATTEMPT_REQUEST_CONSTRAINT } from './booking-attempts.repository';
import { PayoutStep } from './payout-step';
import { RetryPayoutService } from './retry-payout.service';
import { BookingReplay } from './booking-replay';

const APPLICATION_ID = 'a1000000-0000-4000-8000-000000000401';
const KEY = 'd1000000-0000-4000-8000-000000000001';
const request = { version: 6 } as const;
const fingerprint = bookingActionFingerprint('payout_retry', APPLICATION_ID, request);
const TIMEOUT_MS = 50;

const marco: Principal = { userId: 'u-3', tenantId: 't-1', displayName: 'Marco Bautista', role: Role.LoanOperations, console: 'backoffice' };
const nina: Principal = { ...marco, userId: 'u-7', displayName: 'Nina Cruz' };
const ella: Principal = { ...marco, userId: 'u-5', displayName: 'Ella Reyes', role: Role.LoanOperationsSupervisor };

const booking = { id: 'k-1', applicationId: APPLICATION_ID, makerId: 'u-3', bookingKey: 'bk-1', disbursementKey: 'dk-1', destinationAccount: '100200300401' };

function disbursement(overrides: Partial<Disbursement> = {}): Disbursement {
  return {
    simulated: true,
    provider: 'Simulated disbursement',
    reference: 'SIM-DB-000001',
    accountNumber: 'SIM-LA-000001',
    amount: '147000.00',
    destinationAccount: '100200300401',
    disbursedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function storedAttempt(overrides: object = {}) {
  return {
    id: 'att-x',
    applicationId: APPLICATION_ID,
    sequence: 2,
    kind: 'book',
    requestKind: 'check',
    requestKey: 'earlier-key',
    requestFingerprint: 'earlier-fp',
    triggeredBy: 'u-5',
    outcome: 'succeeded',
    unavailableCause: null,
    rejectionCode: null,
    mismatchFields: null,
    loanAccountNumber: 'SIM-LA-000001',
    netAmount: toDecimal('147000.00'),
    processingFee: toDecimal('3000.00'),
    disbursementReference: null,
    disbursedAmount: null,
    resultingStatus: 'BOOKED',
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
  status?: ApplicationStatus;
  version?: number;
  application?: object | null;
  /** The booking's latest payout attempt before the retry; none by default ("payout not started"). */
  latestPayout?: object | null;
  keyUse?: object | null;
  keyUseAfterLock?: object | null;
  keysAfterFailure?: object | null;
  disburse?: (request: DisburseRequest, state: { locked: { status: ApplicationStatus; version: number } | null }) => Promise<Disbursement>;
  locked?: { status: ApplicationStatus; version: number } | null;
}

function setup(options: Options = {}) {
  const status = options.status ?? ApplicationStatus.Booked;
  const version = options.version ?? 6;
  const state = { locked: options.locked === undefined ? { status, version } : options.locked };

  const payoutCalls: { request: DisburseRequest; options: PortCallOptions | undefined }[] = [];
  const disbursePort = {
    disburse: (req: DisburseRequest, callOptions?: PortCallOptions) => {
      payoutCalls.push({ request: req, options: callOptions });
      return (options.disburse ?? (() => Promise.resolve(disbursement())))(req, state);
    },
  } satisfies DisbursementPort;

  const manager = { findOne: jest.fn().mockImplementation(() => Promise.resolve(state.locked)) };
  const dataSource = { transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)) };
  const move = jest.fn().mockImplementation((_m: unknown, moved: { to: ApplicationStatus; expectedVersion: number }) => {
    state.locked = { status: moved.to, version: moved.expectedVersion + 1 };
    return Promise.resolve({ version: moved.expectedVersion + 1, sequence: 9 });
  });

  const find = jest.fn();
  find.mockResolvedValueOnce(options.keyUse ?? null);
  find.mockResolvedValueOnce(options.keyUseAfterLock ?? null);
  find.mockResolvedValue(options.keysAfterFailure ?? null);
  const keys = { find, lock: jest.fn().mockResolvedValue(undefined) };

  const attempts = {
    record: jest.fn().mockImplementation((_m: unknown, row: object) => Promise.resolve(storedAttempt({ id: 'att-pay', ...row }))),
    nextSequence: jest.fn().mockResolvedValue(3),
    findLatest: jest.fn().mockImplementation((_bookingId: string, kind: string) => {
      if (kind === 'book') {
        return Promise.resolve(storedAttempt());
      }
      return Promise.resolve(options.latestPayout ?? null);
    }),
  };
  const outcomes = { findByRequestKey: jest.fn().mockResolvedValue(null) };
  const applications = {
    findByIdInTenant: jest.fn().mockResolvedValue(options.application === undefined ? { id: APPLICATION_ID, tenantId: 't-1', status, version } : options.application),
  };
  const service = new RetryPayoutService(
    applications as never,
    { findByApplicationId: jest.fn().mockResolvedValue(booking) } as never,
    attempts as never,
    new BookingReplay(keys as never, attempts as never, outcomes as never, {} as never),
    new PayoutStep(dataSource as never, disbursePort, TIMEOUT_MS, { move } as never, attempts as never),
  );
  return { service, keys, move, attempts, outcomes, dataSource, payoutCalls, state };
}

function retry(s: ReturnType<typeof setup>, principal: Principal = marco, body: { version: number } = request) {
  return s.service.retry(principal, APPLICATION_ID, body, KEY);
}

function expectNothingSent(s: ReturnType<typeof setup>): void {
  expect(s.payoutCalls).toHaveLength(0);
  expect(s.dataSource.transaction).not.toHaveBeenCalled();
  expect(s.attempts.record).not.toHaveBeenCalled();
}

describe('RetryPayoutService: pre-checks send nothing to the payout service (loan-disbursement spec)', () => {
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
    const s = setup({ version: 5, status: ApplicationStatus.BookingPendingCheck });
    await expect(retry(s)).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expectNothingSent(s);
  });

  it.each([ApplicationStatus.Disbursed, ApplicationStatus.OfferAccepted, ApplicationStatus.BookingFailed])(
    'refuses a %s case at the current version with INVALID_STATUS_TRANSITION',
    async (status) => {
      const s = setup({ status });
      await expect(retry(s)).rejects.toBeInstanceOf(InvalidStatusTransitionError);
      expectNothingSent(s);
    },
  );

  it.each(['rejected', 'mismatch'] as const)('refuses a latest payout cause of %s with RETRY_NOT_AVAILABLE naming it', async (outcome) => {
    const s = setup({ latestPayout: storedAttempt({ kind: 'disburse', outcome }) });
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
      'a booking retry (its fingerprint names another action)',
      { action: 'retry', attempts: [storedAttempt({ triggeredBy: 'u-3', requestFingerprint: bookingActionFingerprint('booking_retry', APPLICATION_ID, request) })] },
    ],
    [
      'a payout retry of another case',
      { action: 'retry', attempts: [storedAttempt({ triggeredBy: 'u-3', requestFingerprint: bookingActionFingerprint('payout_retry', 'a1000000-0000-4000-8000-000000000402', request) })] },
    ],
  ])('refuses a key used for %s with IDEMPOTENCY_KEY_REUSED, before any other check', async (_name, keyUse) => {
    const s = setup({ keyUse, status: ApplicationStatus.Disbursed });
    await expect(retry(s)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expectNothingSent(s);
  });
});

describe('RetryPayoutService: a payout retry that succeeds', () => {
  it.each([
    ['after an unavailable attempt', storedAttempt({ kind: 'disburse', outcome: 'unavailable', unavailableCause: 'timeout' })],
    ['when the payout never started', null],
  ])('sends key D, the stored net amount and the destination with an AbortSignal %s (G-14)', async (_name, latestPayout) => {
    const s = setup({ latestPayout });
    await retry(s);

    expect(s.payoutCalls).toHaveLength(1);
    expect(s.payoutCalls[0]?.request).toEqual({
      tenantId: 't-1',
      idempotencyKey: 'dk-1',
      accountNumber: 'SIM-LA-000001',
      amount: '147000.00',
      destinationAccount: '100200300401',
    });
    expect(s.payoutCalls[0]?.options?.signal).toBeInstanceOf(AbortSignal);
  });

  it('stores the attempt and moves BOOKED to DISBURSED as the retrier, naming no person', async () => {
    const s = setup();
    const { result, replayed } = await retry(s);

    expect(replayed).toBe(false);
    expect(s.keys.lock).toHaveBeenCalledWith(expect.anything(), KEY);
    expect(s.keys.find).toHaveBeenNthCalledWith(2, 't-1', KEY, expect.anything());
    expect(s.attempts.record.mock.calls[0]?.[1]).toMatchObject({
      kind: 'disburse',
      triggeredBy: 'u-3',
      requestKind: 'payout_retry',
      requestKey: KEY,
      requestFingerprint: fingerprint,
      outcome: 'succeeded',
      resultingStatus: 'DISBURSED',
      resultingVersion: 7,
    });
    expect(s.move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'BOOKED',
        to: 'DISBURSED',
        expectedVersion: 6,
        actor: { type: 'staff', userId: 'u-3', role: Role.LoanOperations },
        reason: 'Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference SIM-DB-000001 (Simulated disbursement).',
      }),
    );
    expect(result).toMatchObject({ applicationId: APPLICATION_ID, status: 'DISBURSED', version: 7 });
    expect(attemptsOf(result)).toHaveLength(1);
    expect(attemptsOf(result)[0]).toMatchObject({ kind: 'disburse', requestKind: 'payout_retry', disbursementReference: 'SIM-DB-000001' });
  });
});

describe('RetryPayoutService: a payout retry that fails again records its attempt and keeps the case BOOKED', () => {
  it.each([
    ['unavailable', () => Promise.reject(new ServiceUnavailableError('disbursement', 'outage')), { unavailableCause: 'outage' }],
    ['rejected', () => Promise.reject(new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED')), { rejectionCode: 'ALREADY_DISBURSED' }],
    ['mismatch', () => Promise.resolve(disbursement({ amount: '147000.01' })), { mismatchFields: ['amount'] }],
  ] as const)('stores one %s attempt at the starting version, with no move', async (outcome, disburse, columns) => {
    const s = setup({ disburse });
    const { result } = await retry(s);

    expect(s.attempts.record).toHaveBeenCalledTimes(1);
    expect(s.attempts.record.mock.calls[0]?.[1]).toMatchObject({ outcome, ...columns, requestKind: 'payout_retry', resultingStatus: 'BOOKED', resultingVersion: 6 });
    expect(s.move).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'BOOKED', version: 6 });
    expect(attemptsOf(result)[0]).toMatchObject({ outcome });
  });
});

describe('RetryPayoutService: concurrency and idempotency', () => {
  it.each([
    ['succeeds', () => Promise.resolve(disbursement())],
    ['fails', () => Promise.reject(new ServiceUnavailableError('disbursement', 'outage'))],
  ] as const)('answers 409 CONCURRENT_UPDATE and records nothing when its payout %s after another request disbursed the case', async (_name, answer) => {
    const s = setup({
      disburse: (_request, state) => {
        state.locked = { status: ApplicationStatus.Disbursed, version: 7 };
        return answer();
      },
    });
    await expect(retry(s)).rejects.toBeInstanceOf(ConcurrentUpdateError);

    expect(s.payoutCalls).toHaveLength(1);
    expect(s.attempts.record).not.toHaveBeenCalled();
    expect(s.move).not.toHaveBeenCalled();
  });

  it('answers a replay, storing nothing, when the key was used since the pre-check', async () => {
    const used = { action: 'retry', attempts: [storedAttempt({ kind: 'disburse', requestKey: KEY, requestFingerprint: fingerprint, triggeredBy: 'u-3', outcome: 'succeeded', resultingStatus: 'DISBURSED', resultingVersion: 7 })] };
    const s = setup({ keyUseAfterLock: used });
    const { result, replayed } = await retry(s);

    expect(replayed).toBe(true);
    expect(result).toMatchObject({ status: 'DISBURSED', version: 7 });
    expect(s.attempts.record).not.toHaveBeenCalled();
    expect(s.move).not.toHaveBeenCalled();
  });

  it.each(['rejected', 'mismatch'] as const)(
    'refuses with RETRY_NOT_AVAILABLE and stores nothing when a racing retry stored a %s payout after the pre-check',
    async (outcome) => {
      const s = setup();
      // The pre-check sees no payout attempt; by the time this request holds the row lock, a racing request has stored one.
      s.attempts.findLatest.mockImplementation((_bookingId: string, kind: string, manager?: unknown) => {
        if (kind === 'book') {
          return Promise.resolve(storedAttempt());
        }
        return Promise.resolve(manager === undefined ? null : storedAttempt({ kind: 'disburse', outcome }));
      });

      const error = await retry(s).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RetryNotAvailableError);
      expect((error as RetryNotAvailableError).blockingCause).toBe(outcome);
      expect(s.attempts.record).not.toHaveBeenCalled();
      expect(s.move).not.toHaveBeenCalled();
      expect(s.state.locked).toEqual({ status: ApplicationStatus.Booked, version: 6 });
    },
  );

  it('refuses with IDEMPOTENCY_KEY_REUSED when the key found under the lock belongs to a check', async () => {
    const s = setup({ keyUseAfterLock: { action: 'check', check: {} } });
    await expect(retry(s)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(s.attempts.record).not.toHaveBeenCalled();
  });

  it('treats a request-key collision as a concurrent request: a replay if it used this key, else CONCURRENT_UPDATE', async () => {
    const used = { action: 'retry', attempts: [storedAttempt({ kind: 'disburse', requestKey: KEY, requestFingerprint: fingerprint, triggeredBy: 'u-3', resultingStatus: 'DISBURSED', resultingVersion: 7 })] };
    const replayed = setup({ keysAfterFailure: used });
    replayed.attempts.record.mockRejectedValueOnce(uniqueViolation(BOOKING_ATTEMPT_REQUEST_CONSTRAINT));
    expect((await retry(replayed)).replayed).toBe(true);

    const lost = setup();
    lost.attempts.record.mockRejectedValueOnce(uniqueViolation(BOOKING_ATTEMPT_REQUEST_CONSTRAINT));
    await expect(retry(lost)).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('answers the original result for a replay, calling nothing and storing nothing', async () => {
    const original = storedAttempt({ id: 'p-1', sequence: 3, kind: 'disburse', requestKind: 'payout_retry', requestKey: KEY, requestFingerprint: fingerprint, triggeredBy: 'u-3', disbursementReference: 'SIM-DB-000001', resultingStatus: 'DISBURSED', resultingVersion: 7 });
    const s = setup({ keyUse: { action: 'retry', attempts: [original] }, status: ApplicationStatus.Disbursed, version: 7 });

    const { result, replayed } = await retry(s);

    expect(replayed).toBe(true);
    expect(result).toMatchObject({ applicationId: APPLICATION_ID, status: 'DISBURSED', version: 7 });
    expect(attemptsOf(result)).toHaveLength(1);
    expectNothingSent(s);
  });

  it('refuses the same key from another loan operations user', async () => {
    const original = storedAttempt({ kind: 'disburse', requestKey: KEY, requestFingerprint: fingerprint, triggeredBy: 'u-3' });
    const s = setup({ keyUse: { action: 'retry', attempts: [original] } });
    await expect(retry(s, nina)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expectNothingSent(s);
  });
});
