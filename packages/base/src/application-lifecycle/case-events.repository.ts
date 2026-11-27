import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ApplicationStatus, Role } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import type { JsonObject } from '../database/json-object';
import { CaseEvent } from './case-event.entity';

export interface NewCaseEvent {
  readonly tenantId: string;
  readonly applicationId: string;
  /** The user and role for a staff entry; both null for a system entry (database CHECK). */
  readonly actor: { readonly userId: string; readonly role: Role } | null;
  readonly fromStatus: ApplicationStatus | null;
  readonly toStatus: ApplicationStatus;
  readonly reason: string;
  readonly changes: JsonObject;
}

/** History is append-only; there is no update or delete path. */
@Injectable()
export class CaseEventsRepository {
  constructor(@InjectRepository(CaseEvent) private readonly events: Repository<CaseEvent>) {}

  /**
   * Appends an entry with the next sequence for the application, in the
   * caller's transaction, and returns that sequence. The unique key on
   * (application_id, sequence) refuses two writers claiming the same number;
   * ApplicationLifecycle also serialises moves with its conditional UPDATE.
   */
  async append(manager: EntityManager, event: NewCaseEvent): Promise<number> {
    const rows: { sequence: number }[] = await manager.query(
      `INSERT INTO case_events
         (id, tenant_id, application_id, sequence, actor_type, actor_user_id, actor_role,
          from_status, to_status, reason, changes)
       SELECT $1::uuid, $2::uuid, $3::uuid, COALESCE(MAX(sequence), 0) + 1, $4::text, $5::uuid, $6::text,
              $7::text, $8::text, $9::text, $10::jsonb
       FROM case_events WHERE application_id = $3::uuid
       RETURNING sequence`,
      [
        randomUUID(),
        event.tenantId,
        event.applicationId,
        event.actor ? 'staff' : 'system',
        event.actor?.userId ?? null,
        event.actor?.role ?? null,
        event.fromStatus,
        event.toStatus,
        event.reason,
        JSON.stringify(event.changes),
      ],
    );
    const [inserted] = rows;
    if (!inserted) {
      throw new Error('The case history entry was not stored');
    }
    return inserted.sequence;
  }

  /** Oldest first, by sequence. */
  listForApplication(applicationId: string, manager?: EntityManager): Promise<CaseEvent[]> {
    const repository = manager ? manager.getRepository(CaseEvent) : this.events;
    return repository.find({ where: { applicationId }, order: { sequence: 'ASC' } });
  }
}
