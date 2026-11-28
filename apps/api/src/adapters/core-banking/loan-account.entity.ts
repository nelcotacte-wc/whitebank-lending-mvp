import { type MoneyDecimal, numericTransformer } from '@whitebank-lending-mvp/core';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A loan account in the simulated core's own store (design D5). Immutable: the
 * database refuses updates and deletes. `tenantId` and the references are
 * opaque values, with no foreign keys to the lending tables.
 */
@Entity({ schema: 'core_sim', name: 'loan_accounts' })
export class LoanAccountRecord {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  /** Assigned by the database ("SIM-LA-000001"), so the adapter never makes one up. */
  @Column({ name: 'account_number', type: 'text' })
  accountNumber: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'idempotency_key', type: 'uuid' })
  idempotencyKey: string;

  @Column({ name: 'external_reference', type: 'text' })
  externalReference: string;

  @Column({ name: 'borrower_reference', type: 'text' })
  borrowerReference: string;

  @Column({ type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  principal: MoneyDecimal;

  @Column({ name: 'tenor_months', type: 'integer' })
  tenorMonths: number;

  /** Percent per month, e.g. 1.6000 (ADR-001 R4). */
  @Column({ name: 'monthly_add_on_rate', type: 'numeric', precision: 7, scale: 4, transformer: numericTransformer(4) })
  monthlyAddOnRate: MoneyDecimal;

  @Column({ name: 'processing_fee_rate', type: 'numeric', precision: 7, scale: 4, transformer: numericTransformer(4) })
  processingFeeRate: MoneyDecimal;

  @Column({ type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  interest: MoneyDecimal;

  @Column({ name: 'total_of_payments', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  totalOfPayments: MoneyDecimal;

  @Column({ name: 'processing_fee', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  processingFee: MoneyDecimal;

  /** YYYY-MM-DD, the booking date in Asia/Manila. */
  @Column({ name: 'value_date', type: 'date' })
  valueDate: string;

  /** YYYY-MM-DD. */
  @Column({ name: 'maturity_date', type: 'date' })
  maturityDate: string;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
