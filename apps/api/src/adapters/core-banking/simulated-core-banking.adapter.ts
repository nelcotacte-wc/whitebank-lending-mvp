import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type CoreBankingPort,
  type CreateLoanAccountRequest,
  type LoanAccount,
  type LoanQuote,
  type LoanQuoteRequest,
  type PortCallOptions,
  ServiceRejectedError,
} from '@whitebank-lending-mvp/contracts';
import { type Clock, CLOCK, toDecimal } from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager } from 'typeorm';
import { applyCapturedFaultMode, throwIfAborted, waitForAbort } from '../simulated-fault';
import { type FaultMode, SimulatedServiceFaults } from '../simulated-service-faults';
import { canonicalTerms } from '../core-sim/canonical-terms';
import { CoreSimInsertReturnedNothingError } from '../core-sim/core-sim-insert-returned-nothing.error';
import { CoreSimRecordMissingError } from '../core-sim/core-sim-record-missing.error';
import { isReference } from '../core-sim/is-reference';
import { isUuid } from '../core-sim/is-uuid';
import { ProcessedKey } from '../core-sim/processed-key.entity';
import { rejectInvalid } from '../core-sim/reject-invalid';
import { fingerprintCreateLoanAccount, quoteReference } from '../core-sim/request-fingerprint';
import { isUniqueViolation } from '../core-sim/unique-violation';
import { invalidCreateFields, invalidScheduleTerms } from './invalid-create-fields';
import { LoanAccountRecord } from './loan-account.entity';
import { ScheduleLineRecord } from './schedule-line.entity';
import { calculateSchedule, type RepaymentSchedule } from './schedule/calculate-schedule';
import { ScheduleNotReconciledError } from './schedule/check-reconciliation';
import { ScheduleInputError } from './schedule/schedule-input';
import { CORE_BANKING_PROVIDER, toLoanAccount } from './to-loan-account';

const SERVICE = 'core_banking';
const MANILA_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' });

/** What one create call carries through its transaction. */
interface CreateContext {
  readonly request: CreateLoanAccountRequest;
  readonly fingerprint: string;
  readonly now: Date;
  readonly valueDate: string;
}

/**
 * The simulated core banking service (design D6). It calculates the schedule itself, stores the
 * account, its lines and the idempotency ledger row in one transaction, and labels every result as
 * simulated. It reaches no network: the only I/O is its own `core_sim` schema.
 *
 * Each call reads the fault mode once, when it starts, and that mode governs the whole call.
 *
 * It never logs a request body or an amount.
 */
@Injectable()
export class SimulatedCoreBankingAdapter implements CoreBankingPort {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly faults: SimulatedServiceFaults,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Prices the terms with the same calculation a booking uses (design D9). It opens no transaction and
   * touches no table, so repeating it has no effect. It never logs terms or amounts.
   */
  async quote(request: LoanQuoteRequest, options: PortCallOptions = {}): Promise<LoanQuote> {
    const mode = this.faults.getMode(SERVICE);
    await this.applyReadMode(mode, options);

    const valueDate = MANILA_DATE.format(this.clock.now());
    const invalidFields = invalidScheduleTerms(request, valueDate);
    if (invalidFields.length > 0) throw rejectInvalid(SERVICE, invalidFields);

    const schedule = this.scheduleFor(request, valueDate);
    return {
      simulated: true,
      provider: CORE_BANKING_PROVIDER,
      reference: quoteReference(request, valueDate),
      ...canonicalTerms(request),
      interest: schedule.interest,
      totalOfPayments: schedule.totalOfPayments,
      processingFee: schedule.processingFee,
      valueDate,
      maturityDate: schedule.maturityDate,
      schedule: schedule.lines,
    };
  }

  async createLoanAccount(request: CreateLoanAccountRequest, options: PortCallOptions = {}): Promise<LoanAccount> {
    // A deadline that has already passed wins over every fault mode, so nothing is stored (and an outage is not reported).
    throwIfAborted(options);
    const mode = this.faults.getMode(SERVICE);
    await applyCapturedFaultMode(SERVICE, mode, options);

    const now = this.clock.now();
    const valueDate = MANILA_DATE.format(now);
    const invalidFields = invalidCreateFields(request, valueDate);
    if (invalidFields.length > 0) throw rejectInvalid(SERVICE, invalidFields);

    const fingerprint = fingerprintCreateLoanAccount(request);
    throwIfAborted(options);
    const account = await this.store({ request, fingerprint, now, valueDate });

    // The account is committed by now; waiting here is what makes a caller's retry a replay.
    if (mode === 'timeout_after_commit') {
      await waitForAbort(options.signal);
    }
    return account;
  }

  async findLoanAccount(
    query: { readonly tenantId: string; readonly accountNumber: string },
    options: PortCallOptions = {},
  ): Promise<LoanAccount | null> {
    const mode = this.faults.getMode(SERVICE);
    await this.applyReadMode(mode, options);
    // TypeORM drops an undefined or null filter, so a missing number would match the tenant's first account.
    if (!isUuid(query.tenantId) || !isReference(query.accountNumber)) return null;
    return this.findAccount(this.dataSource.manager, query.tenantId, query.accountNumber);
  }

  /** A read has nothing to commit, so `timeout_after_commit` hangs like `timeout`. */
  private async applyReadMode(mode: FaultMode, options: PortCallOptions): Promise<void> {
    await applyCapturedFaultMode(SERVICE, mode, options);
    if (mode === 'timeout_after_commit') {
      await waitForAbort(options.signal);
    }
  }

  /** Runs the create transaction; on a unique violation (a concurrent winner) re-reads once, outside the failed transaction. */
  private async store(context: CreateContext): Promise<LoanAccount> {
    try {
      return await this.dataSource.transaction((manager) => this.createIn({ manager, ...context }));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const winner = await this.resolveConflict(this.dataSource.manager, context.request, context.fingerprint);
      if (winner === undefined) throw error;
      return winner;
    }
  }

  private async createIn(context: CreateContext & { readonly manager: EntityManager }): Promise<LoanAccount> {
    const { manager, request, fingerprint, now, valueDate } = context;
    const replay = await this.resolveConflict(manager, request, fingerprint);
    if (replay !== undefined) return replay;

    const schedule = this.scheduleFor(request, valueDate);
    const { id, accountNumber } = await this.insertAccount({ manager, request, schedule, now, valueDate });
    await manager.insert(ScheduleLineRecord, this.lineRecords(id, schedule));
    await manager.insert(ProcessedKey, {
      service: SERVICE,
      tenantId: request.tenantId,
      idempotencyKey: request.idempotencyKey,
      requestFingerprint: fingerprint,
      resourceReference: accountNumber,
      processedAt: now,
    });
    return this.getAccount(manager, request.tenantId, accountNumber);
  }

  /**
   * Steps 4a and 4b of design D6, read-only. Returns the first account when this key was already
   * processed with this request; throws when the key or the external reference is taken by another
   * request; returns undefined when neither is, so the caller can create.
   */
  private async resolveConflict(manager: EntityManager, request: CreateLoanAccountRequest, fingerprint: string): Promise<LoanAccount | undefined> {
    const replay = await this.replayFromLedger(manager, request, fingerprint);
    if (replay !== undefined) return replay;

    const booked = await manager.findOneBy(LoanAccountRecord, {
      tenantId: request.tenantId,
      externalReference: request.externalReference,
    });
    if (booked === null) return undefined;

    // Each statement has its own snapshot, so a winner can commit between the ledger read above and
    // this one. It writes the account and its ledger row together: read the ledger again, and only a
    // key that is still absent means another request holds this external reference.
    const lateReplay = await this.replayFromLedger(manager, request, fingerprint);
    if (lateReplay !== undefined) return lateReplay;
    throw new ServiceRejectedError(SERVICE, 'ALREADY_BOOKED', { existingReference: booked.accountNumber });
  }

  /** Step 4a of design D6: the same key with the same request returns the first account; with another request it is refused. */
  private async replayFromLedger(manager: EntityManager, request: CreateLoanAccountRequest, fingerprint: string): Promise<LoanAccount | undefined> {
    const processed = await manager.findOneBy(ProcessedKey, {
      service: SERVICE,
      tenantId: request.tenantId,
      idempotencyKey: request.idempotencyKey,
    });
    if (processed === null) return undefined;
    if (processed.requestFingerprint !== fingerprint) {
      throw new ServiceRejectedError(SERVICE, 'IDEMPOTENCY_KEY_REUSED');
    }
    return this.getAccount(manager, request.tenantId, processed.resourceReference);
  }

  private scheduleFor(request: LoanQuoteRequest, valueDate: string): RepaymentSchedule {
    try {
      return calculateSchedule({
        principal: request.principal,
        monthlyAddOnRatePercent: request.monthlyAddOnRatePercent,
        processingFeeRatePercent: request.processingFeeRatePercent,
        tenorMonths: request.tenorMonths,
        valueDate,
      });
    } catch (error) {
      if (error instanceof ScheduleInputError) throw rejectInvalid(SERVICE, error.invalidInputs);
      if (error instanceof ScheduleNotReconciledError) throw rejectInvalid(SERVICE, ['schedule']);
      throw error;
    }
  }

  private async insertAccount(context: {
    readonly manager: EntityManager;
    readonly request: CreateLoanAccountRequest;
    readonly schedule: RepaymentSchedule;
    readonly now: Date;
    readonly valueDate: string;
  }): Promise<{ readonly id: string; readonly accountNumber: string }> {
    const { manager, request, schedule, now, valueDate } = context;
    const id = randomUUID();
    // account_number is left out: the database assigns it from its sequence, and RETURNING hands it back.
    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(LoanAccountRecord)
      .values({
        id,
        tenantId: request.tenantId,
        idempotencyKey: request.idempotencyKey,
        externalReference: request.externalReference,
        borrowerReference: request.borrowerReference,
        principal: toDecimal(request.principal),
        tenorMonths: request.tenorMonths,
        monthlyAddOnRate: toDecimal(request.monthlyAddOnRatePercent),
        processingFeeRate: toDecimal(request.processingFeeRatePercent),
        interest: toDecimal(schedule.interest),
        totalOfPayments: toDecimal(schedule.totalOfPayments),
        processingFee: toDecimal(schedule.processingFee),
        valueDate,
        maturityDate: schedule.maturityDate,
        createdAt: now,
      })
      .returning('account_number')
      .execute();
    const [row] = inserted.raw as { account_number: string }[];
    if (row === undefined) throw new CoreSimInsertReturnedNothingError('loan account');
    return { id, accountNumber: row.account_number };
  }

  private lineRecords(loanAccountId: string, schedule: RepaymentSchedule): ScheduleLineRecord[] {
    return schedule.lines.map((line) => ({
      loanAccountId,
      instalmentNumber: line.instalmentNumber,
      dueDate: line.dueDate,
      instalment: toDecimal(line.instalment),
      principalPart: toDecimal(line.principalPart),
      interestPart: toDecimal(line.interestPart),
    }));
  }

  private async findAccount(manager: EntityManager, tenantId: string, accountNumber: string): Promise<LoanAccount | null> {
    const account = await manager.findOneBy(LoanAccountRecord, { tenantId, accountNumber });
    if (account === null) return null;
    const lines = await manager.find(ScheduleLineRecord, { where: { loanAccountId: account.id } });
    return toLoanAccount(account, lines);
  }

  private async getAccount(manager: EntityManager, tenantId: string, accountNumber: string): Promise<LoanAccount> {
    const account = await this.findAccount(manager, tenantId, accountNumber);
    if (account === null) throw new CoreSimRecordMissingError('loan account');
    return account;
  }
}
