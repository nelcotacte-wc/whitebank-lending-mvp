import { Injectable } from '@nestjs/common';
import {
  ApplicationStatus,
  ConcurrentUpdateError,
  InvalidStatusTransitionError,
  type Role,
  RoleNotAllowedError,
} from '@whitebank-lending-mvp/core';
import type { EntityManager } from 'typeorm';
import type { JsonObject } from '../database/json-object';
import { Application } from '../applications/application.entity';
import { ApplicationsRepository, type NewApplication } from '../applications/applications.repository';
import { CaseEventsRepository } from './case-events.repository';
import {
  actorMayMakeTransition,
  type ApplicationTransition,
  findTransition,
  type LifecycleActor,
} from './transitions';

export interface CreateApplicationMove {
  readonly application: NewApplication;
  readonly actor: LifecycleActor;
  readonly reason: string;
  /** Before and after values for the history entry. */
  readonly changes?: JsonObject;
}

export interface CreatedApplication {
  /** The stored row at DRAFT, version 1, with its database-assigned reference. */
  readonly application: Application;
  readonly version: number;
  /** The sequence of the history entry written for the creation (1). */
  readonly sequence: number;
}

export interface MoveApplication {
  readonly applicationId: string;
  readonly tenantId: string;
  readonly from: ApplicationStatus;
  readonly to: ApplicationStatus;
  readonly actor: LifecycleActor;
  /** The version the caller read the application at. A newer version means another move won. */
  readonly expectedVersion: number;
  readonly reason: string;
  /** Before and after values for the history entry. */
  readonly changes?: JsonObject;
}

export interface MovedApplication {
  /** The application's version after the move. */
  readonly version: number;
  /** The sequence of the history entry written for the move. */
  readonly sequence: number;
}

/**
 * The only writer of an application's status and version (design D1). Both
 * methods run on the caller's EntityManager and open no transaction of their
 * own, so the status change and its history entry commit or roll back together.
 * A refused move writes nothing.
 */
@Injectable()
export class ApplicationLifecycle {
  constructor(
    private readonly applications: ApplicationsRepository,
    private readonly events: CaseEventsRepository,
  ) {}

  /** The "(new) -> DRAFT" move: checks the table and actor, inserts the application and writes history entry 1. */
  async create(manager: EntityManager, move: CreateApplicationMove): Promise<CreatedApplication> {
    const transition = this.authorise(null, ApplicationStatus.Draft, move.actor);
    const changes = move.changes ?? {};

    // A guard on a creation row would see no stored application yet; none exists in this release.
    if (transition.guard) {
      throw new Error('Guards on the creation move are not supported');
    }

    const application = await this.applications.insertDraft(manager, move.application);
    const sequence = await this.events.append(manager, {
      tenantId: application.tenantId,
      applicationId: application.id,
      actor: staffOrNull(move.actor),
      fromStatus: null,
      toStatus: ApplicationStatus.Draft,
      reason: move.reason,
      changes,
    });
    return { application, version: application.version, sequence };
  }

  /**
   * Moves an application: table lookup, actor check, guard, then an UPDATE
   * conditional on status and version, then the history entry.
   *
   * @throws InvalidStatusTransitionError (409) when the move is not in the table,
   *   or the application is in another status at the version the caller read.
   * @throws RoleNotAllowedError (403) when the actor is not the one the row names.
   * @throws ConcurrentUpdateError (409) when the application's version is no longer `expectedVersion`.
   */
  async move(manager: EntityManager, move: MoveApplication): Promise<MovedApplication> {
    const transition = this.authorise(move.from, move.to, move.actor);
    const changes = move.changes ?? {};

    if (transition.guard) {
      const application = await this.applications.findByIdInTenant(move.applicationId, move.tenantId, manager);
      if (!application) {
        throw missingApplication();
      }
      await transition.guard({
        manager,
        application,
        actor: move.actor,
        to: move.to,
        reason: move.reason,
        changes,
      });
    }

    const version = await this.updateStatus(manager, move);
    if (version === null) {
      throw await this.refusalForLostUpdate(manager, move);
    }

    const sequence = await this.events.append(manager, {
      tenantId: move.tenantId,
      applicationId: move.applicationId,
      actor: staffOrNull(move.actor),
      fromStatus: move.from,
      toStatus: move.to,
      reason: move.reason,
      changes,
    });
    return { version, sequence };
  }

  /**
   * Raises the version by one without a status move and without a history entry (AIM-27 design D10: a re-check
   * records who, role, when and what in its decision record). The UPDATE is conditional on the status and the
   * version the caller holds, so the write guard's "exactly one" holds and a stale caller changes nothing.
   *
   * @throws ConcurrentUpdateError (409) when no row has this id, tenant, status and version any more.
   */
  async raiseVersion(
    manager: EntityManager,
    change: { applicationId: string; tenantId: string; status: ApplicationStatus; expectedVersion: number },
  ): Promise<void> {
    const result = await manager
      .createQueryBuilder()
      .update(Application)
      .set({ version: () => 'version + 1', updatedAt: () => 'now()' })
      .where('id = :id AND tenant_id = :tenantId AND status = :status AND version = :expectedVersion', {
        id: change.applicationId,
        tenantId: change.tenantId,
        status: change.status,
        expectedVersion: change.expectedVersion,
      })
      .execute();
    if (result.affected !== 1) {
      throw new ConcurrentUpdateError();
    }
  }

  /** Table lookup, then actor check. Nothing is read or written before both pass. */
  private authorise(
    from: ApplicationStatus | null,
    to: ApplicationStatus,
    actor: LifecycleActor,
  ): ApplicationTransition {
    const transition = findTransition(from, to);
    if (!transition) {
      throw new InvalidStatusTransitionError(from, to);
    }
    if (!actorMayMakeTransition(transition, actor)) {
      if (actor.type === 'staff') {
        throw new RoleNotAllowedError(actor.role);
      }
      // The system acting on a staff row is a coding mistake in the caller, not something a user can cause.
      throw new Error('The system cannot make a move reserved for staff');
    }
    return transition;
  }

  /** Returns the new version, or null when no row matched the id, tenant, status and version. */
  private async updateStatus(manager: EntityManager, move: MoveApplication): Promise<number | null> {
    const result = await manager
      .createQueryBuilder()
      .update(Application)
      .set({
        status: move.to,
        version: () => 'version + 1',
        updatedAt: () => 'now()',
      })
      .where('id = :id AND tenant_id = :tenantId AND status = :from AND version = :expectedVersion', {
        id: move.applicationId,
        tenantId: move.tenantId,
        from: move.from,
        expectedVersion: move.expectedVersion,
      })
      .returning('version')
      .execute();
    const [updated] = result.raw as { version: number }[];
    return updated ? updated.version : null;
  }

  /**
   * Tells the two refusals apart after a lost UPDATE. A version that is no
   * longer the caller's means another move got there first (including a move
   * that changed the status, so the loser of two racing moves out of the same
   * status is a conflict, not an invalid transition). The caller's version with
   * another status means the caller named the wrong `from`.
   */
  private async refusalForLostUpdate(manager: EntityManager, move: MoveApplication): Promise<Error> {
    const current = await this.applications.findByIdInTenant(move.applicationId, move.tenantId, manager);
    if (!current) {
      return missingApplication();
    }
    if (current.version !== move.expectedVersion) {
      return new ConcurrentUpdateError();
    }
    return new InvalidStatusTransitionError(current.status, move.to);
  }
}

function staffOrNull(actor: LifecycleActor): { userId: string; role: Role } | null {
  return actor.type === 'staff' ? { userId: actor.userId, role: actor.role } : null;
}

/** The callers pass an id they loaded in this tenant, so a missing row is a bug, not a user error. */
function missingApplication(): Error {
  return new Error('The application to move does not exist in this tenant');
}
