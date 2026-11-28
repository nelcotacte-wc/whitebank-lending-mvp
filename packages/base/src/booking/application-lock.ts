import { type EntityManager } from 'typeorm';
import { Application } from '../applications/application.entity';

/**
 * Locks the application row (`SELECT … FOR UPDATE`) in the caller's transaction and returns it as stored now,
 * or null when it does not exist in the tenant (design D7). Every failed attempt takes this lock to compare the
 * case's version with the one it started from, and to take its attempt sequence. Hold it only inside a short
 * transaction: never across a call to a simulated service.
 */
export function lockApplication(manager: EntityManager, applicationId: string, tenantId: string): Promise<Application | null> {
  return manager.findOne(Application, { where: { id: applicationId, tenantId }, lock: { mode: 'pessimistic_write' } });
}
