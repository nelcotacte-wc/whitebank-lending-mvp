import {
  ApplicationStatus,
  ConcurrentUpdateError,
  IdempotencyKeyReusedError,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  Role,
  RoleNotAllowedError,
  ValidationFailedError,
} from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';
import { BOOKING_APPLICATION_CONSTRAINT, BOOKING_IDEMPOTENCY_CONSTRAINT } from './bookings.repository';
import { submitBookingFingerprint } from './submit-booking-fingerprint';
import { SubmitBookingService } from './submit-booking.service';

const APPLICATION_ID = 'a1000000-0000-4000-8000-000000000401';
const KEY = 'b1000000-0000-4000-8000-000000000001';
const request = { version: 4, destinationAccount: '100200300401' } as const;
const marco: Principal = { userId: 'u-3', tenantId: 't-1', displayName: 'Marco Bautista', role: Role.LoanOperations, console: 'backoffice' };
const nina: Principal = { ...marco, userId: 'u-4', displayName: 'Nina Cruz' };
const ella: Principal = { ...marco, userId: 'u-5', displayName: 'Ella Reyes', role: Role.LoanOperationsSupervisor };

function uniqueViolation(constraint: string): QueryFailedError {
  return new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate'), { code: '23505', constraint }));
}

function storedBooking(overrides: object = {}) {
  return {
    id: 'k-1',
    tenantId: 't-1',
    applicationId: APPLICATION_ID,
    offerId: 'o-1',
    makerId: 'u-3',
    destinationAccount: '100200300401',
    bookingKey: 'bk',
    disbursementKey: 'dk',
    idempotencyKey: KEY,
    requestFingerprint: submitBookingFingerprint(APPLICATION_ID, request),
    resultingVersion: 5,
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    ...overrides,
  };
}

function setup(
  options: {
    status?: ApplicationStatus;
    version?: number;
    application?: object | null;
    keyUse?: object | null;
    keyUseAfterLock?: object | null;
    keysAfterFailure?: object | null;
    moveImpl?: jest.Mock;
    recordImpl?: jest.Mock;
  } = {},
) {
  const application =
    options.application === undefined
      ? { id: APPLICATION_ID, tenantId: 't-1', status: options.status ?? ApplicationStatus.OfferAccepted, version: options.version ?? 4 }
      : options.application;
  const manager = { tx: true };
  const find = jest.fn();
  find.mockResolvedValueOnce(options.keyUse ?? null);
  find.mockResolvedValueOnce(options.keyUseAfterLock ?? null);
  find.mockResolvedValue(options.keysAfterFailure ?? null);
  const keys = { find, lock: jest.fn().mockResolvedValue(undefined) };
  const lifecycle = { move: options.moveImpl ?? jest.fn().mockResolvedValue({ version: 5, sequence: 4 }) };
  const bookings = { record: options.recordImpl ?? jest.fn().mockImplementation((_m: unknown, booking: object) => Promise.resolve(storedBooking(booking))) };
  const dataSource = { transaction: jest.fn((work: (manager: unknown) => unknown) => work(manager)) };
  const service = new SubmitBookingService(
    dataSource as never,
    { findByIdInTenant: jest.fn().mockResolvedValue(application) } as never,
    lifecycle as never,
    bookings as never,
    keys as never,
    { findByApplicationId: jest.fn().mockResolvedValue({ offerId: 'o-1' }) } as never,
  );
  return { service, keys, lifecycle, bookings, dataSource, manager };
}

describe('SubmitBookingService.submit (loan-booking spec)', () => {
  it('stores the booking and moves the case in one transaction after taking the key lock (F1)', async () => {
    const { service, keys, bookings, lifecycle, dataSource, manager } = setup();

    const { result, replayed } = await service.submit(marco, APPLICATION_ID, request, KEY);

    expect(replayed).toBe(false);
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(keys.lock).toHaveBeenCalledWith(manager, KEY);
    expect(bookings.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        tenantId: 't-1',
        applicationId: APPLICATION_ID,
        offerId: 'o-1',
        makerId: 'u-3',
        destinationAccount: '100200300401',
        idempotencyKey: KEY,
        resultingVersion: 5,
        requestFingerprint: submitBookingFingerprint(APPLICATION_ID, request),
      }),
    );
    expect(lifecycle.move).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        from: ApplicationStatus.OfferAccepted,
        to: ApplicationStatus.BookingPendingCheck,
        expectedVersion: 4,
        actor: { type: 'staff', userId: 'u-3', role: Role.LoanOperations },
        reason: 'Booking submitted for check. Payout to synthetic account ending 0401.',
      }),
    );
    expect(result).toMatchObject({
      applicationId: APPLICATION_ID,
      status: ApplicationStatus.BookingPendingCheck,
      version: 5,
      outcome: { maker: { displayName: 'Marco Bautista', roleLabel: 'Loan operations' }, checker: null, destinationAccount: '100200300401', attempts: [] },
    });
  });

  it('creates two different server keys that are not the request\'s', async () => {
    const { service, bookings } = setup();

    await service.submit(marco, APPLICATION_ID, request, KEY);

    const stored = (bookings.record.mock.calls[0] as unknown[])[1] as { bookingKey: string; disbursementKey: string };
    expect(stored.bookingKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(stored.disbursementKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set([stored.bookingKey, stored.disbursementKey, KEY]).size).toBe(3);
  });

  it('keeps the whole destination out of the history entry\'s changes', async () => {
    const { service, lifecycle } = setup();

    await service.submit(marco, APPLICATION_ID, request, KEY);

    expect(JSON.stringify((lifecycle.move.mock.calls[0] as unknown[])[1])).not.toContain('1002003004');
  });

  it('answers the original result for the same key, user and body and writes nothing (Submit sent twice)', async () => {
    const { service, bookings, lifecycle, dataSource } = setup({ keyUse: { action: 'submit', booking: storedBooking() } });

    const { result, replayed } = await service.submit(marco, APPLICATION_ID, request, KEY);

    expect(replayed).toBe(true);
    expect(result).toMatchObject({ status: ApplicationStatus.BookingPendingCheck, version: 5, outcome: { checker: null, attempts: [] } });
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(bookings.record).not.toHaveBeenCalled();
    expect(lifecycle.move).not.toHaveBeenCalled();
  });

  it('refuses the same key from another loan operations user (Same submit key from another loan operations user)', async () => {
    const { service, bookings } = setup({ keyUse: { action: 'submit', booking: storedBooking() } });

    await expect(service.submit(nina, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(bookings.record).not.toHaveBeenCalled();
  });

  it('refuses the same key with another destination, and for another case', async () => {
    const stored = { action: 'submit', booking: storedBooking() };

    await expect(setup({ keyUse: stored }).service.submit(marco, APPLICATION_ID, { ...request, destinationAccount: '100200300499' }, KEY)).rejects.toBeInstanceOf(
      IdempotencyKeyReusedError,
    );
    await expect(setup({ keyUse: stored }).service.submit(marco, 'a1000000-0000-4000-8000-000000000402', request, KEY)).rejects.toBeInstanceOf(
      IdempotencyKeyReusedError,
    );
  });

  it.each([
    ['a check', { action: 'check', check: { id: 'c-1' } }],
    ['a retry', { action: 'retry', attempts: [{ sequence: 1 }] }],
  ])('refuses a key already used for %s (Submit key reused for a check)', async (_name, keyUse) => {
    const { service, bookings } = setup({ keyUse });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(bookings.record).not.toHaveBeenCalled();
  });

  it('looks the key up again after the lock, and refuses what a concurrent request stored under it', async () => {
    const { service, bookings, lifecycle } = setup({ keyUseAfterLock: { action: 'check', check: { id: 'c-1' } } });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(bookings.record).not.toHaveBeenCalled();
    expect(lifecycle.move).not.toHaveBeenCalled();
  });

  it('refuses a supervisor with ROLE_NOT_ALLOWED before reading the case', async () => {
    const { service, bookings } = setup();

    await expect(service.submit(ella, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(RoleNotAllowedError);
    expect(bookings.record).not.toHaveBeenCalled();
  });

  it('answers NOT_FOUND for an unknown case', async () => {
    await expect(setup({ application: null }).service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses a stale version with CONCURRENT_UPDATE, before the status and the destination (Submit from a stale page)', async () => {
    const { service, bookings } = setup({ version: 4, status: ApplicationStatus.BookingFailed });

    await expect(service.submit(marco, APPLICATION_ID, { version: 3, destinationAccount: 'bad' }, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expect(bookings.record).not.toHaveBeenCalled();
  });

  it.each([ApplicationStatus.BookingPendingCheck, ApplicationStatus.BookingFailed, ApplicationStatus.Booked, ApplicationStatus.Disbursed])(
    'refuses a %s case at the current version with INVALID_STATUS_TRANSITION, before the destination',
    async (status) => {
      const { service, bookings } = setup({ status });

      await expect(service.submit(marco, APPLICATION_ID, { version: 4, destinationAccount: 'bad' }, KEY)).rejects.toBeInstanceOf(InvalidStatusTransitionError);
      expect(bookings.record).not.toHaveBeenCalled();
    },
  );

  it('refuses a case outside the loan operations view with ROLE_NOT_ALLOWED', async () => {
    const { service } = setup({ status: ApplicationStatus.Approved });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(RoleNotAllowedError);
  });

  it.each(['100200300', '10020030040100000', '10020030040A', '1002-0030-0401', undefined, 100200300401])(
    'refuses the destination %p with 422 and stores nothing',
    async (destinationAccount) => {
      const { service, bookings, lifecycle } = setup();

      await expect(service.submit(marco, APPLICATION_ID, { version: 4, destinationAccount } as never, KEY)).rejects.toBeInstanceOf(ValidationFailedError);
      expect(bookings.record).not.toHaveBeenCalled();
      expect(lifecycle.move).not.toHaveBeenCalled();
    },
  );

  it.each(['1002003004', '1002003004010000'])('accepts the destination %s on the limit', async (destinationAccount) => {
    const { service, bookings } = setup();

    await service.submit(marco, APPLICATION_ID, { version: 4, destinationAccount }, KEY);

    expect(bookings.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ destinationAccount }));
  });

  it('answers a replay when a concurrent request with the same key, user and body stored the booking first', async () => {
    const { service } = setup({
      recordImpl: jest.fn().mockRejectedValue(uniqueViolation(BOOKING_IDEMPOTENCY_CONSTRAINT)),
      keysAfterFailure: { action: 'submit', booking: storedBooking() },
    });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).resolves.toMatchObject({ replayed: true, result: { version: 5 } });
  });

  it('refuses the key as reused when the concurrent request that stored it was another user\'s', async () => {
    const { service } = setup({
      recordImpl: jest.fn().mockRejectedValue(uniqueViolation(BOOKING_IDEMPOTENCY_CONSTRAINT)),
      keysAfterFailure: { action: 'submit', booking: storedBooking({ makerId: 'u-9' }) },
    });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
  });

  it('answers CONCURRENT_UPDATE when another submit with a different key booked the case first (Two submits at the same time)', async () => {
    const { service } = setup({
      recordImpl: jest.fn().mockRejectedValue(uniqueViolation(BOOKING_APPLICATION_CONSTRAINT)),
      keysAfterFailure: null,
    });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('lets a lost conditional update from the lifecycle through as the lifecycle refused it', async () => {
    const { service } = setup({ moveImpl: jest.fn().mockRejectedValue(new ConcurrentUpdateError()) });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('fails when the move leaves an unexpected version, so the transaction rolls back', async () => {
    const { service } = setup({ moveImpl: jest.fn().mockResolvedValue({ version: 9, sequence: 4 }) });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toThrow('unexpected version');
  });

  it('rethrows any other database error', async () => {
    const { service } = setup({ recordImpl: jest.fn().mockRejectedValue(uniqueViolation('some_other_constraint')) });

    await expect(service.submit(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(QueryFailedError);
  });
});
