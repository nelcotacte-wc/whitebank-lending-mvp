import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  type FaultMode,
  type ServiceName,
  SIMULATED_SERVICE_FAULT_MODES,
  SIMULATED_SERVICE_MODE_SWITCH,
  type SimulatedServiceModeSwitch,
} from '@whitebank-lending-mvp/contracts';
import {
  NotFoundError,
  type Principal,
  type SimulatedServiceModeChangeView,
  type SimulatedServiceModesView,
  type SimulatedServiceModeView,
  ValidationFailedError,
} from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import type { SimulatedServiceModeChange } from './simulated-service-mode-change.entity';
import { SimulatedServiceModeChangesRepository } from './simulated-service-mode-changes.repository';
import { isSimulatedServiceName, SIMULATED_PROVIDER_NAMES, SIMULATED_SERVICES } from './simulated-services';

/** How many entries the administrator's list shows (design D4). */
export const DEFAULT_MODE_CHANGES_LIMIT = 50;

export const SIMULATED_SERVICE_MODE_ERRORS = {
  unknownService: 'There is no simulated service with this name. Choose one from the list of simulated services.',
  modeNotOffered: (allowed: readonly FaultMode[]): string => `This service does not offer that mode. Choose one of: ${allowed.join(', ')}.`,
} as const;

/** Shown when an entry's user is no longer in the directory. Never a stored value. */
const UNKNOWN_USER = 'Unknown user';

/**
 * Reads and changes the simulated services' fault modes and records each change (AIM-9, ADR-006).
 *
 * The live mode is held by the API's switch, in memory. This service writes the record before it applies a
 * change, one change at a time per service in this process, so a failed write changes nothing and each
 * entry's "from" is the previous entry's "to" (design D5). On start-up it records a reset for every tenant
 * when a service's newest recorded mode is not the mode it started with (design D2, ADR-006 R4).
 */
@Injectable()
export class SimulatedServiceModesService implements OnApplicationBootstrap {
  /** The end of the queued work of each service: a promise that never rejects. */
  private readonly queues = new Map<ServiceName, Promise<void>>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(SIMULATED_SERVICE_MODE_SWITCH) private readonly modes: SimulatedServiceModeSwitch,
    private readonly changes: SimulatedServiceModeChangesRepository,
    private readonly staff: StaffUsersRepository,
  ) {}

  /** Appends one `start_up` entry per tenant for each service whose newest recorded mode is not its start-up mode. */
  async onApplicationBootstrap(): Promise<void> {
    for (const { service } of SIMULATED_SERVICES) {
      await this.recordStartUpReset(service);
    }
  }

  /** Every service with its live mode, in the console's order, each labelled simulated. */
  async list(principal: Principal): Promise<SimulatedServiceModesView> {
    const newest = await this.changes.newestPerServiceForTenant(principal.tenantId);
    const newestByService = new Map(newest.map((entry) => [entry.service, entry]));
    const directory = await this.directoryFor(principal.tenantId, newest);
    return {
      services: SIMULATED_SERVICES.map(({ service }) => this.viewOf(service, toChangeView(newestByService.get(service) ?? null, directory))),
    };
  }

  /**
   * Sets one service to a mode it offers and returns the service. Setting the mode it already has records
   * nothing.
   *
   * @throws NotFoundError (404) when the service is not one of the five.
   * @throws ValidationFailedError (422, field `mode`) when the service does not offer the mode.
   */
  async change(principal: Principal, service: string, mode: FaultMode): Promise<SimulatedServiceModeView> {
    if (!isSimulatedServiceName(service)) {
      throw new NotFoundError(SIMULATED_SERVICE_MODE_ERRORS.unknownService);
    }
    return this.serialised(service, () => this.changeInLock(principal, service, mode));
  }

  /** The caller's tenant's entries, newest first. */
  async listChanges(principal: Principal, limit = DEFAULT_MODE_CHANGES_LIMIT): Promise<SimulatedServiceModeChangeView[]> {
    const entries = await this.changes.listForTenant(principal.tenantId, limit);
    const directory = await this.directoryFor(principal.tenantId, entries);
    return entries.map((entry) => changeViewOf(entry, directory));
  }

  private async changeInLock(principal: Principal, service: ServiceName, mode: FaultMode): Promise<SimulatedServiceModeView> {
    const allowed = SIMULATED_SERVICE_FAULT_MODES[service];
    if (!allowed.includes(mode)) {
      throw new ValidationFailedError([{ field: 'mode', message: SIMULATED_SERVICE_MODE_ERRORS.modeNotOffered(allowed) }]);
    }
    const from = this.modes.currentMode(service);
    if (from === mode) {
      const newest = await this.changes.newestForTenant(principal.tenantId, service);
      return this.viewOf(service, toChangeView(newest, await this.directoryFor(principal.tenantId, [newest])));
    }
    // The record is written, and committed, before the mode is applied: a failed write leaves the mode as it was.
    const entry = await this.dataSource.transaction((manager) =>
      this.changes.record(manager, {
        tenantId: principal.tenantId,
        service,
        fromMode: from,
        toMode: mode,
        source: 'tenant_admin',
        changedByUserId: principal.userId,
        changedByRole: principal.role,
      }),
    );
    this.modes.setMode(service, mode);
    return this.viewOf(service, changeViewOf(entry, new Map([[principal.userId, principal.displayName]])));
  }

  private async recordStartUpReset(service: ServiceName): Promise<void> {
    const newest = await this.changes.newestAcrossTenants(service);
    const startUpMode = this.modes.startUpMode(service);
    if (!newest || newest.toMode === startUpMode) {
      return;
    }
    await this.dataSource.transaction(async (manager) => {
      for (const tenantId of await this.changes.tenantIds(manager)) {
        await this.changes.record(manager, {
          tenantId,
          service,
          fromMode: newest.toMode,
          toMode: startUpMode,
          source: 'start_up',
          changedByUserId: null,
          changedByRole: null,
        });
      }
    });
  }

  private viewOf(service: ServiceName, lastChange: SimulatedServiceModeChangeView | null): SimulatedServiceModeView {
    return {
      service,
      name: SIMULATED_PROVIDER_NAMES[service],
      simulated: true,
      mode: this.modes.currentMode(service),
      startUpMode: this.modes.startUpMode(service),
      allowedModes: SIMULATED_SERVICE_FAULT_MODES[service],
      lastChange,
    };
  }

  /** Display names of the users named by the entries, in the caller's tenant. */
  private directoryFor(tenantId: string, entries: readonly (SimulatedServiceModeChange | null)[]): Promise<Map<string, string>> {
    const ids = entries.flatMap((entry) => (entry?.changedByUserId ? [entry.changedByUserId] : []));
    return this.staff.displayNamesByIds(tenantId, ids);
  }

  /** Runs the work after everything queued before it for the service, whether that work succeeded or failed. */
  private serialised<T>(service: ServiceName, work: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(service) ?? Promise.resolve();
    const run = previous.then(work);
    this.queues.set(
      service,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }
}

function toChangeView(entry: SimulatedServiceModeChange | null, directory: ReadonlyMap<string, string>): SimulatedServiceModeChangeView | null {
  return entry ? changeViewOf(entry, directory) : null;
}

function changeViewOf(entry: SimulatedServiceModeChange, directory: ReadonlyMap<string, string>): SimulatedServiceModeChangeView {
  const { changedByUserId, changedByRole } = entry;
  return {
    id: entry.id,
    service: entry.service,
    fromMode: entry.fromMode,
    toMode: entry.toMode,
    source: entry.source,
    changedAt: entry.changedAt.toISOString(),
    changedBy:
      changedByUserId && changedByRole
        ? { userId: changedByUserId, displayName: directory.get(changedByUserId) ?? UNKNOWN_USER, role: changedByRole }
        : null,
  };
}
