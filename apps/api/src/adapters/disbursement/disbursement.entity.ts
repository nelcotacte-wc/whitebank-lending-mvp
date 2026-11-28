import { type MoneyDecimal, numericTransformer } from '@whitebank-lending-mvp/core';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A disbursement in the simulated core's own store (design D5). Immutable: the database refuses
 * updates and deletes. There is at most one per loan account (unique `loan_account_id`).
 */
@Entity({ schema: 'core_sim', name: 'disbursements' })
export class DisbursementRecord {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  /** Assigned by the database ("SIM-DB-000001"), so the adapter never makes one up. */
  @Column({ type: 'text' })
  reference: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'idempotency_key', type: 'uuid' })
  idempotencyKey: string;

  @Column({ name: 'loan_account_id', type: 'uuid' })
  loanAccountId: string;

  @Column({ type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  amount: MoneyDecimal;

  /**
   * A synthetic account number (10 to 16 digits). The column is nullable only because rows made before
   * AIM-8 have none; the database check refuses a new row without one (design D10).
   */
  @Column({ name: 'destination_account', type: 'text', nullable: true })
  destinationAccount: string | null;

  @Column({ name: 'disbursed_at', type: 'timestamptz' })
  disbursedAt: Date;
}
