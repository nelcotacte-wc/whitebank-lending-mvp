import { type ApproverDecisionKind, type MoneyDecimal, numericTransformer, type ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { RiskGrade } from '../products/risk-grade';

/**
 * An approver's decision on a recommendation (AIM-5). Insert-only: the database
 * refuses UPDATE and DELETE. An approval keeps the authority it was checked
 * against (`authority*`), so a later change to the authority does not touch it (G-23).
 * The terms, grade and authority are null on a decline or a return.
 */
@Entity({ name: 'approval_decisions' })
export class ApprovalDecision {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  @Column({ name: 'recommendation_id', type: 'uuid' })
  recommendationId: string;

  @Column({ name: 'approver_id', type: 'uuid' })
  approverId: string;

  @Column({ type: 'text' })
  decision: ApproverDecisionKind;

  @Column({ type: 'numeric', precision: 15, scale: 2, nullable: true, transformer: numericTransformer(2) })
  amount: MoneyDecimal | null;

  @Column({ name: 'tenor_months', type: 'integer', nullable: true })
  tenorMonths: number | null;

  /** The decision record's grade, on an approval. */
  @Column({ type: 'text', nullable: true })
  grade: RiskGrade | null;

  @Column({ name: 'authority_id', type: 'uuid', nullable: true })
  authorityId: string | null;

  @Column({
    name: 'authority_max_amount',
    type: 'numeric',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: numericTransformer(2),
  })
  authorityMaxAmount: MoneyDecimal | null;

  @Column({ name: 'authority_grades', type: 'text', array: true, nullable: true })
  authorityGrades: RiskGrade[] | null;

  @Column({ name: 'reason_code', type: 'text', nullable: true })
  reasonCode: ReviewReasonCode | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'idempotency_key', type: 'uuid' })
  idempotencyKey: string;

  /** SHA-256 of the canonical request, so a replay can be told from a reused key. */
  @Column({ name: 'request_fingerprint', type: 'text' })
  requestFingerprint: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
