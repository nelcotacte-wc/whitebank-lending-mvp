import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DecisionOutcome, ReasonCode } from '@whitebank-lending-mvp/core';
import { type EntityManager, In, Repository } from 'typeorm';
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

/** Decision records are insert-only; there is no update or delete path. */
@Injectable()
export class DecisionRecordsRepository {
  constructor(@InjectRepository(DecisionRecord) private readonly records: Repository<DecisionRecord>) {}

  /** Stores the record in the caller's transaction. A second record for one application is refused by the database. */
  async insertRecord(manager: EntityManager, record: NewDecisionRecord): Promise<DecisionRecord> {
    const id = randomUUID();
    // jsonb values are opaque to TypeORM's deep-partial typing, so the row is asserted once here.
    const row = { ...record, reasonCodes: [...record.reasonCodes], id } as QueryDeepPartialEntity<DecisionRecord>;
    await manager.insert(DecisionRecord, row);
    return manager.findOneByOrFail(DecisionRecord, { id });
  }

  findByApplicationId(applicationId: string, manager?: EntityManager): Promise<DecisionRecord | null> {
    const repository = manager ? manager.getRepository(DecisionRecord) : this.records;
    return repository.findOneBy({ applicationId });
  }

  /** The records of several applications, for the case list. */
  findByApplicationIds(applicationIds: readonly string[]): Promise<DecisionRecord[]> {
    if (applicationIds.length === 0) {
      return Promise.resolve([]);
    }
    return this.records.findBy({ applicationId: In([...applicationIds]) });
  }
}
