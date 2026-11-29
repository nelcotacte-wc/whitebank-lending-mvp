import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FaultMode, ServiceName } from '@whitebank-lending-mvp/contracts';
import type { Role, SimulatedServiceModeChangeSource } from '@whitebank-lending-mvp/core';
import { type EntityManager, Repository } from 'typeorm';
import { Tenant } from '../tenancy/tenant.entity';
import { SimulatedServiceModeChange } from './simulated-service-mode-change.entity';

/** What the caller records. The id and the time are set here or by the database. */
export interface NewSimulatedServiceModeChange {
  readonly tenantId: string;
  readonly service: ServiceName;
  readonly fromMode: FaultMode;
  readonly toMode: FaultMode;
  readonly source: SimulatedServiceModeChangeSource;
  /** Both null for `start_up`; both set for `tenant_admin`. The database checks it. */
  readonly changedByUserId: string | null;
  readonly changedByRole: Role | null;
}

/** Newest first. The id keeps the order stable when two entries share an instant. */
const NEWEST_FIRST = { changedAt: 'DESC', id: 'DESC' } as const;

/** Mode changes are insert-only; there is no update or delete path. */
@Injectable()
export class SimulatedServiceModeChangesRepository {
  constructor(
    @InjectRepository(SimulatedServiceModeChange) private readonly changes: Repository<SimulatedServiceModeChange>,
  ) {}

  /** Stores the entry in the caller's transaction and returns it. The database refuses a row that breaks its checks. */
  async record(manager: EntityManager, change: NewSimulatedServiceModeChange): Promise<SimulatedServiceModeChange> {
    const id = randomUUID();
    await manager.insert(SimulatedServiceModeChange, { ...change, id });
    return manager.findOneByOrFail(SimulatedServiceModeChange, { id });
  }

  /** The tenant's newest entry for the service, or null. */
  newestForTenant(tenantId: string, service: ServiceName): Promise<SimulatedServiceModeChange | null> {
    return this.changes.findOne({ where: { tenantId, service }, order: NEWEST_FIRST });
  }

  /** The tenant's newest entry for each service that has one, in one query. */
  newestPerServiceForTenant(tenantId: string): Promise<SimulatedServiceModeChange[]> {
    return this.changes
      .createQueryBuilder('change')
      .distinctOn(['change.service'])
      .where('change.tenantId = :tenantId', { tenantId })
      .orderBy('change.service', 'ASC')
      .addOrderBy('change.changedAt', 'DESC')
      .addOrderBy('change.id', 'DESC')
      .getMany();
  }

  /** The newest entry for the service across every tenant (the mode is global), or null. */
  newestAcrossTenants(service: ServiceName): Promise<SimulatedServiceModeChange | null> {
    return this.changes.findOne({ where: { service }, order: NEWEST_FIRST });
  }

  /** The tenant's entries for every service, newest first. */
  listForTenant(tenantId: string, limit: number): Promise<SimulatedServiceModeChange[]> {
    return this.changes.find({ where: { tenantId }, order: NEWEST_FIRST, take: limit });
  }

  /** Every tenant's id, read in the caller's transaction, for the start-up reset that writes one entry per tenant. */
  async tenantIds(manager: EntityManager): Promise<string[]> {
    const rows = await manager.getRepository(Tenant).find({ select: { id: true }, order: { id: 'ASC' } });
    return rows.map((tenant) => tenant.id);
  }
}
