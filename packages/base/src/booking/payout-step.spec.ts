import {
  type Disbursement,
  type DisburseRequest,
  type PortCallOptions,
  ServiceRejectedError,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { ApplicationStatus, type Principal, RetryNotAvailableError, Role, toDecimal } from '@whitebank-lending-mvp/core';
import type { BookingAttempt } from './booking-attempt.entity';
import type { Booking } from './booking.entity';
import { disburseRequestFor, PayoutStep, type PayoutRequest } from './payout-step';

const ella: Principal = { userId: 'u-5', tenantId: 't-1', displayName: 'Ella Reyes', role: Role.LoanOperationsSupervisor, console: 'backoffice' };
const booking = {
  id: 'k-1',
  applicationId: 'a-1',
  disbursementKey: 'd1000000-0000-4000-8000-000000000001',
  destinationAccount: '100200300401',
} as Booking;
const bookAttempt = {
  loanAccountNumber: 'SIM-LA-000001',
  netAmount: toDecimal('147000.00'),
  processingFee: toDecimal('3000.00'),
} as BookingAttempt;
const START_VERSION = 6;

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

function setup(
  behaviour: (request: DisburseRequest, options: PortCallOptions | undefined) => Promise<Disbursement>,
  locked: { status: ApplicationStatus; version: number } | null = { status: ApplicationStatus.Booked, version: START_VERSION },
  latestPayout: Partial<BookingAttempt> | null = null,
) {
  const calls: { request: DisburseRequest; options: PortCallOptions | undefined }[] = [];
  const port = {
    disburse: (request: DisburseRequest, options?: PortCallOptions) => {
      calls.push({ request, options });
      return behaviour(request, options);
    },
  };
  const manager = { findOne: jest.fn().mockResolvedValue(locked) };
  const dataSource = { transaction: jest.fn((work: (m: unknown) => unknown) => work(manager)) };
  const record = jest.fn().mockImplementation((_m: unknown, attempt: object) => Promise.resolve({ id: 'p-1', ...attempt }));
  const findLatest = jest.fn().mockResolvedValue(latestPayout);
  const attempts = { record, nextSequence: jest.fn().mockResolvedValue(2), findLatest };
  const move = jest.fn().mockResolvedValue({ version: START_VERSION + 1, sequence: 9 });
  const step = new PayoutStep(dataSource as never, port, 50, { move } as never, attempts as never);
  const run = (extra: Partial<PayoutRequest> = {}) =>
    step.run({ principal: ella, booking, bookAttempt, requestKind: 'check', requestKey: 'key-c', requestFingerprint: 'fp', startVersion: START_VERSION, ...extra });
  return { calls, manager, record, move, findLatest, run };
}

describe('disburseRequestFor (loan-disbursement spec: net proceeds come from the stored attempt)', () => {
  it('sends key D, the stored net amount, the booked account and the destination', () => {
    expect(disburseRequestFor('t-1', booking, bookAttempt)).toEqual({
      tenantId: 't-1',
      idempotencyKey: booking.disbursementKey,
      accountNumber: 'SIM-LA-000001',
      amount: '147000.00',
      destinationAccount: '100200300401',
    });
  });
});

describe('PayoutStep', () => {
  it('passes an AbortSignal on every disburse call (G-14)', async () => {
    const { calls, run } = setup(() => Promise.resolve(disbursement()));
    await run();
    await run();
    expect(calls).toHaveLength(2);
    for (const { options } of calls) {
      expect(options?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('stores the attempt and moves BOOKED to DISBURSED as the requesting user when the payout agrees', async () => {
    const { calls, record, move, run } = setup(() => Promise.resolve(disbursement()));
    const result = await run();

    expect(calls[0]?.request.amount).toBe('147000.00');
    expect(result).toMatchObject({ kind: 'recorded', status: 'DISBURSED', version: 7 });
    expect(record.mock.calls[0]?.[1]).toMatchObject({
      kind: 'disburse',
      triggeredBy: 'u-5',
      requestKind: 'check',
      requestKey: 'key-c',
      sequence: 2,
      outcome: 'succeeded',
      disbursementReference: 'SIM-DB-000001',
      resultingStatus: 'DISBURSED',
      resultingVersion: 7,
    });
    expect(move).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        from: 'BOOKED',
        to: 'DISBURSED',
        expectedVersion: START_VERSION,
        actor: { type: 'staff', userId: 'u-5', role: Role.LoanOperationsSupervisor },
        reason: 'Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference SIM-DB-000001 (Simulated disbursement).',
        changes: expect.objectContaining({ after: expect.objectContaining({ bookingId: 'k-1', attemptId: 'p-1' }) }),
      }),
    );
  });

  it.each([
    ['amount', { amount: '147000.01' }],
    ['destination', { destinationAccount: '100200300499' }],
    ['accountNumber', { accountNumber: 'SIM-LA-000999' }],
  ] as const)('keeps the case BOOKED and stores a mismatch attempt when the payout differs in %s', async (field, change) => {
    const { record, move, run } = setup(() => Promise.resolve(disbursement(change)));
    const result = await run();

    expect(result).toMatchObject({ kind: 'recorded', status: 'BOOKED', version: START_VERSION });
    expect(record.mock.calls[0]?.[1]).toMatchObject({ outcome: 'mismatch', mismatchFields: [field], loanAccountNumber: 'SIM-LA-000001', resultingStatus: 'BOOKED' });
    expect(move).not.toHaveBeenCalled();
  });

  it.each(['outage', 'timeout'] as const)('stores an unavailable (%s) attempt only, writing no history', async (cause) => {
    const { record, move, run } = setup(() => Promise.reject(new ServiceUnavailableError('disbursement', cause)));
    const result = await run();

    expect(result).toMatchObject({ kind: 'recorded', status: 'BOOKED', version: START_VERSION });
    expect(record.mock.calls[0]?.[1]).toMatchObject({ outcome: 'unavailable', unavailableCause: cause, resultingVersion: START_VERSION });
    expect(move).not.toHaveBeenCalled();
  });

  it('stores a rejected attempt with the service code', async () => {
    const { record, run } = setup(() => Promise.reject(new ServiceRejectedError('disbursement', 'ALREADY_DISBURSED')));
    await run();
    expect(record.mock.calls[0]?.[1]).toMatchObject({ outcome: 'rejected', rejectionCode: 'ALREADY_DISBURSED' });
  });

  it('locks the application row and stores nothing when the case is no longer at the starting version, after a payout that succeeded', async () => {
    const { manager, record, move, run } = setup(() => Promise.resolve(disbursement()), { status: ApplicationStatus.Disbursed, version: START_VERSION + 1 });
    await expect(run()).resolves.toEqual({ kind: 'case_moved' });
    expect(manager.findOne).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ lock: { mode: 'pessimistic_write' } }));
    expect(record).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
  });

  it.each(['rejected', 'mismatch'] as const)(
    'does not refuse a check or a booking retry whose payout overlaps an earlier %s attempt from another request: the payout records by the usual rules',
    async (outcome) => {
      const { findLatest, record, move, run } = setup(() => Promise.resolve(disbursement()), undefined, { outcome });

      await expect(run({ requestKind: 'check' })).resolves.toMatchObject({ kind: 'recorded', status: 'DISBURSED', version: START_VERSION + 1 });
      await expect(run({ requestKind: 'booking_retry' })).resolves.toMatchObject({ kind: 'recorded', status: 'DISBURSED' });

      expect(findLatest).not.toHaveBeenCalled();
      expect(record).toHaveBeenCalledTimes(2);
      expect(move).toHaveBeenCalledTimes(2);
    },
  );

  it('answers case_moved for a check whose case another request moved, even when an earlier attempt was rejected', async () => {
    const { record, run } = setup(() => Promise.resolve(disbursement()), { status: ApplicationStatus.Disbursed, version: START_VERSION + 1 }, { outcome: 'rejected' });

    await expect(run({ requestKind: 'check' })).resolves.toEqual({ kind: 'case_moved' });
    expect(record).not.toHaveBeenCalled();
  });

  it.each(['rejected', 'mismatch'] as const)(
    'abandons a payout retry, storing nothing, when its afterLock re-check refuses a %s attempt a racing request stored',
    async (outcome) => {
      const { manager, record, move, run } = setup(() => Promise.resolve(disbursement()));
      const afterLock = jest.fn().mockRejectedValue(new RetryNotAvailableError(outcome));

      await expect(run({ requestKind: 'payout_retry', afterLock })).rejects.toBeInstanceOf(RetryNotAvailableError);

      expect(afterLock).toHaveBeenCalledWith(manager);
      expect(afterLock.mock.invocationCallOrder[0]).toBeGreaterThan(manager.findOne.mock.invocationCallOrder[0] as number);
      expect(record).not.toHaveBeenCalled();
      expect(move).not.toHaveBeenCalled();
    },
  );

  it('does not run afterLock when the case moved', async () => {
    const { run } = setup(() => Promise.resolve(disbursement()), { status: ApplicationStatus.Disbursed, version: START_VERSION + 1 });
    const afterLock = jest.fn().mockResolvedValue(undefined);

    await expect(run({ requestKind: 'payout_retry', afterLock })).resolves.toEqual({ kind: 'case_moved' });
    expect(afterLock).not.toHaveBeenCalled();
  });

  it('goes on to store the attempt when afterLock passes', async () => {
    const { record, run } = setup(() => Promise.resolve(disbursement()));
    const afterLock = jest.fn().mockResolvedValue(undefined);

    await expect(run({ requestKind: 'payout_retry', afterLock })).resolves.toMatchObject({ kind: 'recorded', status: 'DISBURSED' });
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('stores no failed attempt either when the case moved while the call failed', async () => {
    const { record, run } = setup(() => Promise.reject(new ServiceUnavailableError('disbursement', 'timeout')), {
      status: ApplicationStatus.Disbursed,
      version: START_VERSION + 1,
    });
    await expect(run()).resolves.toEqual({ kind: 'case_moved' });
    expect(record).not.toHaveBeenCalled();
  });

  it('throws anything that is not an answer, a refusal or an outage, storing nothing', async () => {
    const { record, run } = setup(() => Promise.reject(new TypeError('a bug')));
    await expect(run()).rejects.toThrow('a bug');
    expect(record).not.toHaveBeenCalled();
  });

  it('runs beforeRecord first in the transaction, before the application row is locked', async () => {
    const { manager, record, run } = setup(() => Promise.resolve(disbursement()));
    const beforeRecord = jest.fn().mockResolvedValue(undefined);
    await run({ beforeRecord });

    expect(beforeRecord).toHaveBeenCalledWith(manager);
    expect(beforeRecord.mock.invocationCallOrder[0]).toBeLessThan(manager.findOne.mock.invocationCallOrder[0] as number);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('stores nothing and moves nothing when beforeRecord throws', async () => {
    const { record, move, run } = setup(() => Promise.resolve(disbursement()));
    await expect(run({ beforeRecord: () => Promise.reject(new Error('key used')) })).rejects.toThrow('key used');

    expect(record).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
  });
});
