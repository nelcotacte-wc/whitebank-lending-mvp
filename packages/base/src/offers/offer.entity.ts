import { type MoneyDecimal, numericTransformer, type OfferBasis, type OfferScheduleLineView } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { RiskGrade } from '../products/risk-grade';

/**
 * The offer for one application, with every figure as the simulated core
 * banking service quoted it (ADR-004 R1, R2). One per application. Insert-only:
 * the database refuses UPDATE and DELETE, a second offer, and terms other than
 * the ones the case was approved or auto-approved on.
 */
@Entity({ name: 'offers' })
export class Offer {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  @Column({ type: 'text' })
  basis: OfferBasis;

  /** The approve row the offer is made from; null for `recommended_terms`. */
  @Column({ name: 'approval_decision_id', type: 'uuid', nullable: true })
  approvalDecisionId: string | null;

  @Column({ type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  amount: MoneyDecimal;

  @Column({ name: 'tenor_months', type: 'integer' })
  tenorMonths: number;

  @Column({ type: 'text' })
  grade: RiskGrade;

  /** Percent a month, for example 1.6000. */
  @Column({ name: 'monthly_add_on_rate', type: 'numeric', precision: 7, scale: 4, transformer: numericTransformer(4) })
  monthlyAddOnRate: MoneyDecimal;

  /** Percent of the amount, for example 2.0000. */
  @Column({ name: 'processing_fee_rate', type: 'numeric', precision: 7, scale: 4, transformer: numericTransformer(4) })
  processingFeeRate: MoneyDecimal;

  @Column({ type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  interest: MoneyDecimal;

  @Column({ name: 'total_of_payments', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  totalOfPayments: MoneyDecimal;

  @Column({ name: 'processing_fee', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  processingFee: MoneyDecimal;

  /** Instalments 1 to n-1, read from the quote's schedule. */
  @Column({ name: 'regular_instalment', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  regularInstalment: MoneyDecimal;

  /** Instalment n, read from the quote's schedule. */
  @Column({ name: 'final_instalment', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  finalInstalment: MoneyDecimal;

  @Column({ name: 'instalment_count', type: 'integer' })
  instalmentCount: number;

  /** YYYY-MM-DD, the date the quote was valued at. */
  @Column({ name: 'value_date', type: 'date' })
  valueDate: string;

  @Column({ name: 'maturity_date', type: 'date' })
  maturityDate: string;

  /** The whole schedule, as the core returned it. */
  @Column({ type: 'jsonb' })
  schedule: readonly OfferScheduleLineView[];

  @Column({ name: 'quote_provider', type: 'text' })
  quoteProvider: string;

  @Column({ name: 'quote_reference', type: 'text' })
  quoteReference: string;

  /** Always true: the quote is simulated (database CHECK). */
  @Column({ type: 'boolean' })
  simulated: true;

  @Column({ name: 'prepared_by', type: 'uuid' })
  preparedBy: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
