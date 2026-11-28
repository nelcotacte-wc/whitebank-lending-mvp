import { type MoneyDecimal, numericTransformer, type RecommendDecision, type ReviewReasonCode } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * One loan officer recommendation on a referred case (AIM-4). Insert-only: the
 * database refuses UPDATE and DELETE. The newest is the one with the highest
 * `sequence`; a case returned by the approver keeps its earlier ones.
 */
@Entity({ name: 'recommendations' })
export class Recommendation {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  /** 1, 2, 3, ... per application. Unique with the application id. */
  @Column({ type: 'integer' })
  sequence: number;

  @Column({ name: 'recommender_id', type: 'uuid' })
  recommenderId: string;

  @Column({ type: 'text' })
  decision: RecommendDecision;

  /** Null for a decline. */
  @Column({ type: 'numeric', precision: 15, scale: 2, nullable: true, transformer: numericTransformer(2) })
  amount: MoneyDecimal | null;

  @Column({ name: 'tenor_months', type: 'integer', nullable: true })
  tenorMonths: number | null;

  /** True only for an approval of the automated recommendation's terms. */
  @Column({ name: 'matches_automated', type: 'boolean' })
  matchesAutomated: boolean;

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
