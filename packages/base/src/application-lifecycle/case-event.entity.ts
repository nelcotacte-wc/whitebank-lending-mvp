import type { ApplicationStatus, Role } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { JsonObject } from '../database/json-object';

export type CaseEventActorType = 'staff' | 'system';

/**
 * One entry of a case's history: who, in which role, when, from, to, why.
 * Insert-only: the database refuses UPDATE and DELETE. System entries have no
 * user and no role (design D3, D7).
 */
@Entity({ name: 'case_events' })
export class CaseEvent {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  /** 1, 2, 3, ... per application. Unique with the application id. */
  @Column({ type: 'integer' })
  sequence: number;

  @Column({ name: 'actor_type', type: 'text' })
  actorType: CaseEventActorType;

  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId: string | null;

  @Column({ name: 'actor_role', type: 'text', nullable: true })
  actorRole: Role | null;

  /** Null for the first entry, when the case is created. */
  @Column({ name: 'from_status', type: 'text', nullable: true })
  fromStatus: ApplicationStatus | null;

  @Column({ name: 'to_status', type: 'text' })
  toStatus: ApplicationStatus;

  @Column({ type: 'text' })
  reason: string;

  /** Before and after values of what the move changed. */
  @Column({ type: 'jsonb' })
  changes: JsonObject;

  /** Transaction time: entries written in one transaction share it, so order by `sequence`. */
  @CreateDateColumn({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt: Date;
}
