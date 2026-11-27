import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { ScorecardDefinition } from './scorecard-definition';

/** One immutable scorecard version for a product version. The database refuses updates and deletes. */
@Entity({ name: 'scorecards' })
export class Scorecard {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'loan_product_id', type: 'uuid' })
  loanProductId: string;

  /** "v1", "v2", ... */
  @Column({ type: 'text' })
  version: string;

  @Column({ type: 'jsonb' })
  definition: ScorecardDefinition;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
