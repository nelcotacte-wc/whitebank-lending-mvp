import type { DecisionOutcome, DecisionRecordKind, ReasonCode, SimulatedServiceKey } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { JsonObject } from '../database/json-object';
import type { RiskGrade } from '../products/risk-grade';

/**
 * The stored inputs, versions and outcome of one decision, enough to reproduce
 * it. A case has one automated decision (sequence 1) and, after a provider
 * outage, a line of re-checks, each of one service (AIM-27); the newest by
 * sequence is the current decision. Insert-only: the database refuses UPDATE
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

  /** 'automated' for the decision made at submission; 'recheck' for a re-check of one unavailable service. */
  @Column({ type: 'text' })
  kind: DecisionRecordKind;

  /** 1 for the automated decision, then one more for each re-check. Unique per application. */
  @Column({ type: 'integer' })
  sequence: number;

  /** The record this re-check follows; null for the automated decision. */
  @Column({ name: 'supersedes_id', type: 'uuid', nullable: true })
  supersedesId: string | null;

  /** The one service this re-check called again; null for the automated decision. */
  @Column({ name: 'rechecked_service', type: 'text', nullable: true })
  recheckedService: SimulatedServiceKey | null;

  /** Who asked for the re-check, a staff user of the same tenant; null for the automated decision. */
  @Column({ name: 'requested_by_user_id', type: 'uuid', nullable: true })
  requestedByUserId: string | null;

  @Column({ name: 'requested_by_role', type: 'text', nullable: true })
  requestedByRole: string | null;

  /** Of the re-check request; unique per tenant. Null for the automated decision. */
  @Column({ name: 'idempotency_key', type: 'uuid', nullable: true })
  idempotencyKey: string | null;

  @Column({ name: 'request_fingerprint', type: 'text', nullable: true })
  requestFingerprint: string | null;
}
