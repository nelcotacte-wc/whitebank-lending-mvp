import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ApproverDecisionKind, MoneyDecimal, ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import type { RiskGrade } from '../products/risk-grade';
import { ApprovalDecision } from './approval-decision.entity';

/** UNIQUE (tenant_id, idempotency_key): a violation means the key was used before. */
export const APPROVAL_DECISION_KEY_CONSTRAINT = 'approval_decisions_tenant_id_idempotency_key_key';

/** What the caller decides. The id and timestamp are set here or by the database. */
export interface NewApprovalDecision {
  readonly tenantId: string;
  readonly applicationId: string;
  readonly recommendationId: string;
  readonly approverId: string;
  readonly decision: ApproverDecisionKind;
  /** Terms, grade and authority are set on an approval and null otherwise (database CHECK). */
  readonly amount: MoneyDecimal | null;
  readonly tenorMonths: number | null;
  readonly grade: RiskGrade | null;
  readonly authorityId: string | null;
  readonly authorityMaxAmount: MoneyDecimal | null;
  readonly authorityGrades: readonly RiskGrade[] | null;
  readonly reasonCode: ReviewReasonCode | null;
  readonly note: string | null;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
}

/** Approver decisions are insert-only; there is no update or delete path. */
@Injectable()
export class ApprovalDecisionsRepository {
  constructor(@InjectRepository(ApprovalDecision) private readonly decisions: Repository<ApprovalDecision>) {}

  /**
   * Stores the decision in the caller's transaction and returns it. The database
   * refuses one that is not the newest recommendation's, is by its recommender,
   * or carries a grade, authority or terms that differ from the records.
   */
  async record(manager: EntityManager, decision: NewApprovalDecision): Promise<ApprovalDecision> {
    const id = randomUUID();
    await manager.insert(ApprovalDecision, {
      ...decision,
      authorityGrades: decision.authorityGrades ? [...decision.authorityGrades] : null,
      id,
    });
    return manager.findOneByOrFail(ApprovalDecision, { id });
  }

  /** Oldest first. */
  listForApplication(applicationId: string, manager?: EntityManager): Promise<ApprovalDecision[]> {
    return this.repository(manager).find({ where: { applicationId }, order: { createdAt: 'ASC', id: 'ASC' } });
  }

  /** The application's newest decision (by creation time), if any. */
  findNewestForApplication(applicationId: string, manager?: EntityManager): Promise<ApprovalDecision | null> {
    return this.repository(manager).findOne({ where: { applicationId }, order: { createdAt: 'DESC', id: 'DESC' } });
  }

  /** The decision a key already created, if any (idempotent replay). */
  findByIdempotencyKey(tenantId: string, idempotencyKey: string, manager?: EntityManager): Promise<ApprovalDecision | null> {
    return this.repository(manager).findOneBy({ tenantId, idempotencyKey });
  }

  private repository(manager: EntityManager | undefined): Repository<ApprovalDecision> {
    return manager ? manager.getRepository(ApprovalDecision) : this.decisions;
  }
}
