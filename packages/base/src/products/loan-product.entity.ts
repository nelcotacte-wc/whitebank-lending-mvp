import { type MoneyDecimal, numericTransformer } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * One immutable version of a loan product. A change is a new version; the
 * database refuses updates and deletes (design D7).
 */
@Entity({ name: 'loan_products' })
export class LoanProduct {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  name: string;

  @Column({ name: 'min_amount', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  minAmount: MoneyDecimal;

  @Column({ name: 'max_amount', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  maxAmount: MoneyDecimal;

  @Column({ name: 'auto_approval_limit', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  autoApprovalLimit: MoneyDecimal;

  @Column({ name: 'min_tenor_months', type: 'integer' })
  minTenorMonths: number;

  @Column({ name: 'max_tenor_months', type: 'integer' })
  maxTenorMonths: number;

  /** Percent of principal, e.g. 2.0000 (ADR-001 R1, R8). */
  @Column({ name: 'processing_fee_rate', type: 'numeric', precision: 7, scale: 4, transformer: numericTransformer(4) })
  processingFeeRate: MoneyDecimal;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
