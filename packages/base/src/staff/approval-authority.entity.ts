import { type MoneyDecimal, numericTransformer } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { RiskGrade } from '../products/risk-grade';

/** How much, and for which grades, an approver may approve. Enforced from AIM-5. */
@Entity({ name: 'approval_authorities' })
export class ApprovalAuthority {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'staff_user_id', type: 'uuid', unique: true })
  staffUserId: string;

  @Column({ name: 'max_amount', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  maxAmount: MoneyDecimal;

  @Column({ type: 'text', array: true })
  grades: RiskGrade[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
