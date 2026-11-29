import type { FaultMode, ServiceName } from '@whitebank-lending-mvp/contracts';
import type { Role, SimulatedServiceModeChangeSource } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * One change of a simulated service's fault mode: made by a tenant administrator, or by the API when a
 * restart reset the mode (ADR-006 R3, R4). Append-only: the database refuses UPDATE and DELETE, and the
 * API login can only SELECT and INSERT. The record never drives the live mode.
 */
@Entity({ name: 'simulated_service_mode_changes' })
export class SimulatedServiceModeChange {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'text' })
  service: ServiceName;

  @Column({ name: 'from_mode', type: 'text' })
  fromMode: FaultMode;

  @Column({ name: 'to_mode', type: 'text' })
  toMode: FaultMode;

  @Column({ type: 'text' })
  source: SimulatedServiceModeChangeSource;

  /** Null when the API made the change (source `start_up`). */
  @Column({ name: 'changed_by_user_id', type: 'uuid', nullable: true })
  changedByUserId: string | null;

  /** The administrator's role when they made the change; null for `start_up`. */
  @Column({ name: 'changed_by_role', type: 'text', nullable: true })
  changedByRole: Role | null;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @CreateDateColumn({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date;
}
