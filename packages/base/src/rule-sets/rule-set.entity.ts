import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { RuleSetDefinition } from './rule-set-definition';

/** One immutable rule set version for a product version (seed-data spec). */
@Entity({ name: 'rule_sets' })
export class RuleSet {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'loan_product_id', type: 'uuid' })
  loanProductId: string;

  @Column({ type: 'text' })
  version: string;

  @Column({ type: 'jsonb' })
  definition: RuleSetDefinition;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
