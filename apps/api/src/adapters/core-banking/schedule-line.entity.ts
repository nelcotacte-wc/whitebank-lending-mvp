import { type MoneyDecimal, numericTransformer } from '@whitebank-lending-mvp/core';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One instalment of a loan account's schedule in the simulated core's store. Immutable. */
@Entity({ schema: 'core_sim', name: 'schedule_lines' })
export class ScheduleLineRecord {
  @PrimaryColumn({ name: 'loan_account_id', type: 'uuid' })
  loanAccountId: string;

  @PrimaryColumn({ name: 'instalment_number', type: 'integer' })
  instalmentNumber: number;

  /** YYYY-MM-DD. */
  @Column({ name: 'due_date', type: 'date' })
  dueDate: string;

  @Column({ type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  instalment: MoneyDecimal;

  @Column({ name: 'principal_part', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  principalPart: MoneyDecimal;

  @Column({ name: 'interest_part', type: 'numeric', precision: 15, scale: 2, transformer: numericTransformer(2) })
  interestPart: MoneyDecimal;
}
