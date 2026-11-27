import { type ApplicationStatus, type MoneyDecimal, numericTransformer } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * A loan application and the versions it was decided with (design D3). The
 * request, the pinned versions and the submission key are set at insert and
 * never change; the API login may only update status, version and updated_at,
 * and only through ApplicationLifecycle (conditional on status and version).
 */
@Entity({ name: 'applications' })
export class Application {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  /** "APP-1001", assigned by the database from application_reference_seq. */
  @Column({ type: 'text', insert: false, update: false })
  reference: string;

  @Column({ name: 'applicant_id', type: 'uuid' })
  applicantId: string;

  @Column({ name: 'loan_product_id', type: 'uuid' })
  loanProductId: string;

  @Column({ name: 'product_code', type: 'text' })
  productCode: string;

  @Column({ name: 'rule_set_id', type: 'uuid' })
  ruleSetId: string;

  @Column({ name: 'scorecard_id', type: 'uuid' })
  scorecardId: string;

  @Column({ type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  amount: MoneyDecimal;

  @Column({ name: 'tenor_months', type: 'integer' })
  tenorMonths: number;

  @Column({
    name: 'declared_monthly_income',
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: numericTransformer(2),
  })
  declaredMonthlyIncome: MoneyDecimal;

  /** Entered by the loan officer from the payslip they checked (A-24). */
  @Column({
    name: 'verified_monthly_income',
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: numericTransformer(2),
  })
  verifiedMonthlyIncome: MoneyDecimal;

  @Column({ type: 'text' })
  status: ApplicationStatus;

  /** Starts at 1; every status move adds 1. A stale writer loses with CONCURRENT_UPDATE. */
  @Column({ type: 'integer' })
  version: number;

  @Column({ name: 'submission_key', type: 'uuid' })
  submissionKey: string;

  /** SHA-256 of the canonical request body, so a replay can be told from a reused key. */
  @Column({ name: 'submission_fingerprint', type: 'text' })
  submissionFingerprint: string;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
