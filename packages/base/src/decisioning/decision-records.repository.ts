import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DecisionRecordKind, type DecisionOutcome, type ReasonCode, type SimulatedServiceKey } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { JsonObject } from '../database/json-object';
import type { RiskGrade } from '../products/risk-grade';
import { DecisionRecord } from './decision-record.entity';

export interface NewDecisionRecord {
  readonly tenantId: string;
  readonly applicationId: string;
  readonly outcome: DecisionOutcome;
  readonly score: number | null;
  readonly grade: RiskGrade | null;
  readonly reasonCodes: readonly ReasonCode[];
  readonly loanProductId: string;
  readonly ruleSetId: string;
  readonly scorecardId: string;
  readonly engineVersion: string;
  readonly inputs: JsonObject;
  readonly serviceResults: JsonObject;
  readonly evaluation: JsonObject;
}

/** A re-check of one unavailable service: the next record of the case's line (AIM-27). */
export interface NewRecheckRecord extends NewDecisionRecord {
  readonly supersedesId: string;
  readonly sequence: number;
  readonly recheckedService: SimulatedServiceKey;
  readonly requestedByUserId: string;
  readonly requestedByRole: string;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
}

/**
 * The unique keys a concurrent re-check can collide on, as the AddDecisionRechecks migration names them.
 * DecisionRecheckService turns a violation of one of them into a replay or a CONCURRENT_UPDATE.
 */
export const DECISION_RECORD_KEY_CONSTRAINT = 'decision_records_tenant_id_idempotency_key_key';
export const DECISION_RECORD_SEQUENCE_CONSTRAINT = 'decision_records_application_id_sequence_key';
export const DECISION_RECORD_SUPERSEDES_CONSTRAINT = 'decision_records_supersedes_id_key';

interface RowToInsert extends NewDecisionRecord {
  readonly kind: DecisionRecordKind;
  readonly sequence: number;
}

/**
 * The case's current decision, its newest record, read in the caller's transaction. The one rule for "newest"
 * (highest sequence), shared by the repository and by the transition guards, which hold only an EntityManager.
 */
export function findCurrentDecisionRecord(manager: EntityManager, applicationId: string): Promise<DecisionRecord | null> {
  return manager.findOne(DecisionRecord, { where: { applicationId }, order: { sequence: 'DESC' } });
}

/**
 * Decision records are insert-only; there is no update or delete path. A case's records are a line ordered by
 * `sequence`: the automated decision first, then one record per re-check. The current decision is the newest.
 */
@Injectable()
export class DecisionRecordsRepository {
  constructor(@InjectRepository(DecisionRecord) private readonly records: Repository<DecisionRecord>) {}

  /**
   * Stores the automated decision in the caller's transaction. A second automated record for one application is
   * refused by the database.
   */
  insertRecord(manager: EntityManager, record: NewDecisionRecord): Promise<DecisionRecord> {
    return this.insertRow(manager, { ...record, kind: DecisionRecordKind.Automated, sequence: 1 });
  }

  /**
   * Stores a re-check in the caller's transaction. The database refuses one that does not follow the newest record,
   * re-checks a record already re-checked, changes anything but the re-checked service's result, or is for a case
   * that is not REFERRED.
   */
  insertRecheck(manager: EntityManager, record: NewRecheckRecord): Promise<DecisionRecord> {
    return this.insertRow(manager, { ...record, kind: DecisionRecordKind.Recheck });
  }

  /** The case's current decision: its newest record. */
  findCurrentByApplicationId(applicationId: string, manager?: EntityManager): Promise<DecisionRecord | null> {
    return findCurrentDecisionRecord(manager ?? this.records.manager, applicationId);
  }

  /** Every record of the case, newest first. */
  findAllByApplicationId(applicationId: string, manager?: EntityManager): Promise<DecisionRecord[]> {
    return this.repository(manager).find({ where: { applicationId }, order: { sequence: 'DESC' } });
  }

  /** The current decision of each application, for the case list: one row per application that has a record. */
  findCurrentByApplicationIds(applicationIds: readonly string[]): Promise<DecisionRecord[]> {
    if (applicationIds.length === 0) {
      return Promise.resolve([]);
    }
    return this.records
      .createQueryBuilder('record')
      .distinctOn(['record.application_id'])
      .where('record.application_id IN (:...applicationIds)', { applicationIds: [...applicationIds] })
      .orderBy('record.application_id')
      .addOrderBy('record.sequence', 'DESC')
      .getMany();
  }

  /** The re-check stored for this tenant's idempotency key, if any. The key is unique per tenant. */
  findByIdempotencyKey(tenantId: string, idempotencyKey: string, manager?: EntityManager): Promise<DecisionRecord | null> {
    return this.repository(manager).findOneBy({ tenantId, idempotencyKey });
  }

  private repository(manager?: EntityManager): Repository<DecisionRecord> {
    return manager ? manager.getRepository(DecisionRecord) : this.records;
  }

  private async insertRow(manager: EntityManager, record: RowToInsert): Promise<DecisionRecord> {
    const id = randomUUID();
    // jsonb values are opaque to TypeORM's deep-partial typing, so the row is asserted once here.
    const row = { ...record, reasonCodes: [...record.reasonCodes], id } as QueryDeepPartialEntity<DecisionRecord>;
    await manager.insert(DecisionRecord, row);
    return manager.findOneByOrFail(DecisionRecord, { id });
  }
}
