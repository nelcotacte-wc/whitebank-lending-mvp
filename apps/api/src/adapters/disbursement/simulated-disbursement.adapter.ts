import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type Disbursement,
  type DisbursementPort,
  type DisburseRequest,
  type PortCallOptions,
  ServiceRejectedError,
} from '@whitebank-lending-mvp/contracts';
import { type Clock, CLOCK, toDecimal } from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager } from 'typeorm';
import { LoanAccountRecord } from '../core-banking/loan-account.entity';
import { CoreSimInsertReturnedNothingError } from '../core-sim/core-sim-insert-returned-nothing.error';
import { CoreSimRecordMissingError } from '../core-sim/core-sim-record-missing.error';
import { ProcessedKey } from '../core-sim/processed-key.entity';
import { rejectInvalid } from '../core-sim/reject-invalid';
import { fingerprintDisburse } from '../core-sim/request-fingerprint';
import { isUniqueViolation } from '../core-sim/unique-violation';
import { applyCapturedFaultMode, throwIfAborted } from '../simulated-fault';
import { SimulatedServiceFaults } from '../simulated-service-faults';
import { DisbursementRecord } from './disbursement.entity';
import { invalidDisburseFields } from './invalid-disburse-fields';
import { toDisbursement } from './to-disbursement';

const SERVICE = 'disbursement';

/** What one disburse call carries through its transaction. */
interface DisburseContext {
  readonly request: DisburseRequest;
  readonly fingerprint: string;
  readonly now: Date;
}

/**
 * The simulated disbursement service (design D6). It pays exactly the amount it is given against a
 * loan account the simulated core holds, stores the disbursement and the idempotency ledger row in
 * one transaction, and labels every result as simulated. It reaches no network: the only I/O is its
 * own `core_sim` schema.
 *
 * Each call reads the fault mode once, when it starts, and that mode governs the whole call.
 *
 * It never logs a request body or an amount.
 */
@Injectable()
export class SimulatedDisbursementAdapter implements DisbursementPort {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly faults: SimulatedServiceFaults,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async disburse(request: DisburseRequest, options: PortCallOptions = {}): Promise<Disbursement> {
    // A deadline that has already passed wins over every fault mode, so nothing is stored (and an outage is not reported).
    throwIfAborted(options);
    await applyCapturedFaultMode(SERVICE, this.faults.getMode(SERVICE), options);

    const invalidFields = invalidDisburseFields(request);
    if (invalidFields.length > 0) throw rejectInvalid(SERVICE, invalidFields);

    const fingerprint = fingerprintDisburse(request);
    throwIfAborted(options);
    return this.store({ request, fingerprint, now: this.clock.now() });
  }

  /** Runs the disburse transaction; on a unique violation (a concurrent winner) re-reads once, outside the failed transaction. */
  private async store(context: DisburseContext): Promise<Disbursement> {
    try {
      return await this.dataSource.transaction((manager) => this.disburseIn({ manager, ...context }));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const winner = await this.resolveConflict(this.dataSource.manager, context.request, context.fingerprint);
      if (winner === undefined) throw error;
      return winner;
    }
  }

  private async disburseIn(context: DisburseContext & { readonly manager: EntityManager }): Promise<Disbursement> {
    const { manager, request, fingerprint, now } = context;
    const replay = await this.replayFromLedger(manager, request, fingerprint);
    if (replay !== undefined) return replay;

    const account = await manager.findOneBy(LoanAccountRecord, { tenantId: request.tenantId, accountNumber: request.accountNumber });
    if (account === null) throw new ServiceRejectedError(SERVICE, 'ACCOUNT_NOT_FOUND');
    // The request amount has at most two decimal places (validated above), so it is what the numeric(15,2) column holds.
    const amount = toDecimal(request.amount);
    // Accounts are immutable, so the principal read here cannot change before the insert.
    if (amount.greaterThan(account.principal)) throw rejectInvalid(SERVICE, ['amount']);
    const lateReplay = await this.rejectIfDisbursed({ manager, account, request, fingerprint });
    if (lateReplay !== undefined) return lateReplay;

    const stored = await this.insertDisbursement({ manager, request, amount, account, now });
    await manager.insert(ProcessedKey, {
      service: SERVICE,
      tenantId: request.tenantId,
      idempotencyKey: request.idempotencyKey,
      requestFingerprint: fingerprint,
      resourceReference: stored.reference,
      processedAt: now,
    });
    return toDisbursement(stored, account.accountNumber);
  }

  private async insertDisbursement(context: {
    readonly manager: EntityManager;
    readonly request: DisburseRequest;
    readonly amount: DisbursementRecord['amount'];
    readonly account: LoanAccountRecord;
    readonly now: Date;
  }): Promise<DisbursementRecord> {
    const { manager, request, amount, account, now } = context;
    const id = randomUUID();
    // reference is left out: the database assigns it from its sequence, and RETURNING hands it back.
    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(DisbursementRecord)
      .values({
        id,
        tenantId: request.tenantId,
        idempotencyKey: request.idempotencyKey,
        loanAccountId: account.id,
        amount,
        destinationAccount: request.destinationAccount,
        disbursedAt: now,
      })
      .returning('reference')
      .execute();
    const [row] = inserted.raw as { reference: string }[];
    if (row === undefined) throw new CoreSimInsertReturnedNothingError('disbursement');
    return {
      id,
      reference: row.reference,
      tenantId: request.tenantId,
      idempotencyKey: request.idempotencyKey,
      loanAccountId: account.id,
      amount,
      destinationAccount: request.destinationAccount,
      disbursedAt: now,
    };
  }

  /**
   * The re-read after a unique violation, read-only: the ledger first (same key: replay or
   * IDEMPOTENCY_KEY_REUSED), then the account's existing disbursement (another key: ALREADY_DISBURSED).
   * Returns undefined when neither explains the violation, so the caller rethrows it.
   */
  private async resolveConflict(manager: EntityManager, request: DisburseRequest, fingerprint: string): Promise<Disbursement | undefined> {
    const replay = await this.replayFromLedger(manager, request, fingerprint);
    if (replay !== undefined) return replay;

    const account = await manager.findOneBy(LoanAccountRecord, { tenantId: request.tenantId, accountNumber: request.accountNumber });
    if (account === null) return undefined;
    return this.rejectIfDisbursed({ manager, account, request, fingerprint });
  }

  /** Step 4a of design D6: the same key with the same request returns the first disbursement; with another request it is refused. */
  private async replayFromLedger(manager: EntityManager, request: DisburseRequest, fingerprint: string): Promise<Disbursement | undefined> {
    const processed = await manager.findOneBy(ProcessedKey, {
      service: SERVICE,
      tenantId: request.tenantId,
      idempotencyKey: request.idempotencyKey,
    });
    if (processed === null) return undefined;
    if (processed.requestFingerprint !== fingerprint) {
      throw new ServiceRejectedError(SERVICE, 'IDEMPOTENCY_KEY_REUSED');
    }
    const stored = await manager.findOneBy(DisbursementRecord, { tenantId: request.tenantId, reference: processed.resourceReference });
    if (stored === null) throw new CoreSimRecordMissingError('disbursement');
    const account = await manager.findOneBy(LoanAccountRecord, { id: stored.loanAccountId });
    if (account === null) throw new CoreSimRecordMissingError('loan account');
    return toDisbursement(stored, account.accountNumber);
  }

  /**
   * Refuses with ALREADY_DISBURSED when the account has a disbursement. Each statement has its own
   * snapshot, so a winner can commit between the ledger read before this and the read here. It writes
   * the disbursement and its ledger row together: read the ledger again, and only a key that is still
   * absent means another request paid this account. Returns the replayed disbursement in that late
   * case, and undefined when the account has no disbursement.
   */
  private async rejectIfDisbursed(context: {
    readonly manager: EntityManager;
    readonly account: LoanAccountRecord;
    readonly request: DisburseRequest;
    readonly fingerprint: string;
  }): Promise<Disbursement | undefined> {
    const { manager, account, request, fingerprint } = context;
    const existing = await manager.findOneBy(DisbursementRecord, { loanAccountId: account.id });
    if (existing === null) return undefined;

    const lateReplay = await this.replayFromLedger(manager, request, fingerprint);
    if (lateReplay !== undefined) return lateReplay;
    throw new ServiceRejectedError(SERVICE, 'ALREADY_DISBURSED', { existingReference: existing.reference });
  }
}
