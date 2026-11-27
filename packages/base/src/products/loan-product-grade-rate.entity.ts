import { type MoneyDecimal, numericTransformer } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { RiskGrade } from './risk-grade';

/** Monthly add-on rate for one grade of one product version. Immutable. */
@Entity({ name: 'loan_product_grade_rates' })
export class LoanProductGradeRate {
  @PrimaryColumn({ name: 'loan_product_id', type: 'uuid' })
  loanProductId: string;

  @PrimaryColumn({ type: 'text' })
  grade: RiskGrade;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  /** Percent per month, e.g. 1.6000 (ADR-001 R1, R4). */
  @Column({ name: 'monthly_add_on_rate', type: 'numeric', precision: 7, scale: 4, transformer: numericTransformer(4) })
  monthlyAddOnRate: MoneyDecimal;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
