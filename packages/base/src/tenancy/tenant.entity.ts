import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** A bank using the system. One per deployment in this MVP (prd-analysis A-12). */
@Entity({ name: 'tenants' })
export class Tenant {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'text', unique: true })
  code: string;

  @Column({ type: 'text' })
  name: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
