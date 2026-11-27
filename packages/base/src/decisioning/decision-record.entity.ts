import type { DecisionOutcome, ReasonCode } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { JsonObject } from '../database/json-object';
import type { RiskGrade } from '../products/risk-grade';

/**
 * The stored inputs, versions and outcome of one automated decision, enough to
 * reproduce it. One per application, insert-only: the database refuses UPDATE
 * and DELETE. Amounts and ratios inside the jsonb columns are decimal strings.
 */
@Entity({ name: 'decision_records' })
export class DecisionRecord {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  @Column({ type: 'text' })
  outcome: DecisionOutcome;

  /** Null when no score was computed (knockout, or the bureau was unavailable). */
  @Column({ type: 'integer', nullable: true })
  score: number | null;

  @Column({ type: 'text', nullable: true })
  grade: RiskGrade | null;

  /** Empty only for AUTO_APPROVED (database CHECK). */
  @Column({ name: 'reason_codes', type: 'text', array: true })
  reasonCodes: ReasonCode[];

  @Column({ name: 'loan_product_id', type: 'uuid' })
  loanProductId: string;

  @Column({ name: 'rule_set_id', type: 'uuid' })
  ruleSetId: string;

  @Column({ name: 'scorecard_id', type: 'uuid' })
  scorecardId: string;

  @Column({ name: 'engine_version', type: 'text' })
  engineVersion: string;

  /** The application block the engine decided on. */
  @Column({ type: 'jsonb' })
  inputs: JsonObject;

  /** Each service's full result or its unavailable cause, labelled simulated. */
  @Column({ name: 'service_results', type: 'jsonb' })
  serviceResults: JsonObject;

  /** Derived values, rule results, score breakdown, reasons and recommended terms. */
  @Column({ type: 'jsonb' })
  evaluation: JsonObject;

  @CreateDateColumn({ name: 'recorded_at', type: 'timestamptz' })
  recordedAt: Date;
}
