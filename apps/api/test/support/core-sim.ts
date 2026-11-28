import { randomUUID } from 'node:crypto';
import { type CreateLoanAccountRequest, ServiceRejectedError } from '@whitebank-lending-mvp/contracts';
import type { DataSource, QueryRunner } from 'typeorm';
import type { FakeClock } from './test-app';

/** The four tables of the simulated core's own schema. */
export type CoreSimTable = 'loan_accounts' | 'schedule_lines' | 'disbursements' | 'processed_keys';

/** The message Postgres gives when the API's limited login touches what only the owner may. */
export const PERMISSION = /permission denied|must be owner of|insufficient privilege/i;

/** Empties the simulated core's tables as the owner (TRUNCATE is not blocked by the row triggers). */
export async function truncateCoreSim(owner: DataSource): Promise<void> {
  await owner.query(
    'TRUNCATE core_sim.loan_accounts, core_sim.schedule_lines, core_sim.disbursements, core_sim.processed_keys CASCADE',
  );
}

/** Counts rows in a core_sim table as the owner, optionally where one column equals a value. */
export async function countRows(owner: DataSource, table: CoreSimTable, filter?: { readonly column: string; readonly value: string }): Promise<number> {
  const rows: { count: string }[] = filter
    ? await owner.query(`SELECT count(*)::text AS count FROM core_sim.${table} WHERE ${filter.column} = $1`, [filter.value])
    : await owner.query(`SELECT count(*)::text AS count FROM core_sim.${table}`);
  return Number(rows[0]?.count);
}

/** Row counts of the whole simulated core schema, read as the owner. */
export async function tableCounts(owner: DataSource): Promise<Record<CoreSimTable, number>> {
  return {
    loan_accounts: await countRows(owner, 'loan_accounts'),
    schedule_lines: await countRows(owner, 'schedule_lines'),
    disbursements: await countRows(owner, 'disbursements'),
    processed_keys: await countRows(owner, 'processed_keys'),
  };
}

/** A caller deadline that fired before the call: aborted with a TimeoutError, as AbortSignal.timeout does. */
export function passedDeadline(): { readonly signal: AbortSignal } {
  const controller = new AbortController();
  controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
  return { signal: controller.signal };
}

/** Moves the test app's clock (the CLOCK provider the adapters read) to an absolute instant. */
export function setClockTo(clock: FakeClock, instant: string): void {
  clock.advanceSeconds((Date.parse(instant) - clock.now().getTime()) / 1000);
}

/** A valid create request for the ADR-001 worked example, with a fresh key and external reference unless overridden. */
export function createRequest(tenantId: string, overrides: Partial<CreateLoanAccountRequest> = {}): CreateLoanAccountRequest {
  return {
    tenantId,
    idempotencyKey: randomUUID(),
    externalReference: `APP-${randomUUID()}`,
    borrowerReference: `BORROWER-${randomUUID()}`,
    principal: '120000.00',
    tenorMonths: 36,
    monthlyAddOnRatePercent: '1.6000',
    processingFeeRatePercent: '2.0000',
    ...overrides,
  };
}

/** Awaits a promise that must reject and returns what it rejected with. */
export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to be rejected, but it resolved');
}

/** Awaits a promise that must reject with the simulated service's own refusal. */
export async function refusalOf(promise: Promise<unknown>): Promise<ServiceRejectedError> {
  const error = await rejectionOf(promise);
  if (error instanceof ServiceRejectedError) return error;
  throw new Error(`Expected a ServiceRejectedError, got: ${String(error)}`, { cause: error });
}

/** How long, in milliseconds, a promise takes to settle, and what it rejected with if it did. */
export async function settleTime(promise: Promise<unknown>): Promise<{ readonly elapsedMs: number; readonly error: unknown }> {
  const started = performance.now();
  const error = await rejectionOf(promise);
  return { elapsedMs: performance.now() - started, error };
}

/**
 * Polls (real time, database side) until some session is waiting on a lock, which is how a test
 * knows an adapter call is parked on a unique index held by another transaction.
 */
export async function waitUntilBlockedOnLock(owner: DataSource, timeoutMs = 5000): Promise<void> {
  const giveUpAt = Date.now() + timeoutMs;
  while (Date.now() < giveUpAt) {
    const rows: { blocked: number }[] = await owner.query(
      `SELECT count(*)::int AS blocked FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if ((rows[0]?.blocked ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('The adapter call never blocked on the lock held by the owner transaction');
}

/**
 * Forces the unique-violation path: with the owner login it opens a transaction, lets `plant` insert
 * the conflicting rows (uncommitted, so invisible to the adapter), starts `call`, waits until the call
 * is blocked on the unique index, then commits the owner transaction. Returns how the call settled.
 * The owner transaction is rolled back if anything fails first, so no lock is left behind.
 */
export async function settleAfterOwnerCommits<T>(
  owner: DataSource,
  plant: (runner: QueryRunner) => Promise<void>,
  call: () => Promise<T>,
): Promise<PromiseSettledResult<T>> {
  const runner = owner.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  let pending: Promise<PromiseSettledResult<T>> | undefined;
  try {
    await plant(runner);
    pending = call().then(
      (value): PromiseSettledResult<T> => ({ status: 'fulfilled', value }),
      (reason: unknown): PromiseSettledResult<T> => ({ status: 'rejected', reason }),
    );
    await waitUntilBlockedOnLock(owner);
    await runner.commitTransaction();
  } catch (error) {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await pending;
    throw error;
  } finally {
    await runner.release();
  }
  return pending;
}

/** The caller deadline the specs use: 200 ms. */
export function deadline(): { readonly signal: AbortSignal } {
  return { signal: AbortSignal.timeout(200) };
}
