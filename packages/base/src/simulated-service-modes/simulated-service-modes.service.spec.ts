import {
  type FaultMode,
  type ServiceName,
  SIMULATED_SERVICE_FAULT_MODES,
  type SimulatedServiceModeSwitch,
} from '@whitebank-lending-mvp/contracts';
import { NotFoundError, type Principal, Role, ValidationFailedError } from '@whitebank-lending-mvp/core';
import type { NewSimulatedServiceModeChange } from './simulated-service-mode-changes.repository';
import { SimulatedServiceModesService } from './simulated-service-modes.service';

const TENANT_A = 't-1';
const TENANT_B = 't-2';
const leo: Principal = { userId: 'u-leo', tenantId: TENANT_A, displayName: 'Leo Santiago', role: Role.TenantAdmin, console: 'admin' };
const otherAdmin: Principal = { userId: 'u-other', tenantId: TENANT_B, displayName: 'Other Admin', role: Role.TenantAdmin, console: 'admin' };

interface StoredChange extends NewSimulatedServiceModeChange {
  id: string;
  changedAt: Date;
}

/** An in-memory switch like the API's holder: the live mode starts at the start-up mode. */
function fakeSwitch(startUp: Partial<Record<ServiceName, FaultMode>> = {}): SimulatedServiceModeSwitch & { setMode: jest.Mock } {
  const live = new Map<ServiceName, FaultMode>();
  const startUpOf = (service: ServiceName): FaultMode => startUp[service] ?? 'normal';
  return {
    currentMode: (service) => live.get(service) ?? startUpOf(service),
    startUpMode: startUpOf,
    setMode: jest.fn((service: ServiceName, mode: FaultMode) => {
      live.set(service, mode);
    }),
  };
}

interface SetupOptions {
  readonly startUp?: Partial<Record<ServiceName, FaultMode>>;
  readonly tenants?: readonly string[];
  readonly existing?: readonly StoredChange[];
  /** Called inside every `record`, before the row is stored; a rejection simulates a failed insert. */
  readonly beforeRecord?: () => Promise<void>;
}

let clock = 0;
function stored(overrides: Partial<StoredChange> & Pick<StoredChange, 'service' | 'fromMode' | 'toMode' | 'tenantId'>): StoredChange {
  clock += 1000;
  return {
    id: `c-${clock}`,
    source: 'tenant_admin',
    changedByUserId: 'u-leo',
    changedByRole: Role.TenantAdmin,
    changedAt: new Date(Date.UTC(2026, 10, 28, 0, 0, 0) + clock),
    ...overrides,
  };
}

function setup(options: SetupOptions = {}) {
  const rows: StoredChange[] = [...(options.existing ?? [])];
  const newestFirst = (list: StoredChange[]): StoredChange[] => [...list].sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime());
  const manager = { tx: true };
  const repository = {
    record: jest.fn(async (_manager: unknown, change: NewSimulatedServiceModeChange) => {
      await options.beforeRecord?.();
      clock += 1000;
      const row: StoredChange = { ...change, id: `c-${clock}`, changedAt: new Date(Date.UTC(2026, 10, 28, 0, 0, 0) + clock) };
      rows.push(row);
      return row;
    }),
    newestForTenant: jest.fn((tenantId: string, service: ServiceName) => Promise.resolve(newestFirst(rows.filter((row) => row.tenantId === tenantId && row.service === service))[0] ?? null)),
    newestPerServiceForTenant: jest.fn((tenantId: string) => {
      const newest = new Map<ServiceName, StoredChange>();
      for (const row of newestFirst(rows.filter((candidate) => candidate.tenantId === tenantId))) {
        if (!newest.has(row.service)) {
          newest.set(row.service, row);
        }
      }
      return Promise.resolve([...newest.values()]);
    }),
    newestAcrossTenants: jest.fn((service: ServiceName) => Promise.resolve(newestFirst(rows.filter((row) => row.service === service))[0] ?? null)),
    listForTenant: jest.fn((tenantId: string, limit: number) => Promise.resolve(newestFirst(rows.filter((row) => row.tenantId === tenantId)).slice(0, limit))),
    tenantIds: jest.fn(() => Promise.resolve([...(options.tenants ?? [TENANT_A])])),
  };
  const dataSource = { transaction: jest.fn((work: (manager: unknown) => unknown) => work(manager)) };
  const staff = {
    displayNamesByIds: jest.fn((_tenantId: string, ids: readonly string[]) => Promise.resolve(new Map(ids.map((id) => [id, id === 'u-leo' ? 'Leo Santiago' : 'Other Admin'])))),
  };
  const modes = fakeSwitch(options.startUp);
  const service = new SimulatedServiceModesService(dataSource as never, modes, repository as never, staff as never);
  return { service, modes, repository, dataSource, rows, manager };
}

describe('SimulatedServiceModesService.list (simulated-service-modes spec: The tenant administrator sees each simulated service\'s mode)', () => {
  it('lists the five services in the console order, each labelled simulated with its provider name, mode and allowed modes', async () => {
    const { service } = setup();

    const view = await service.list(leo);

    expect(view.services.map((entry) => entry.service)).toEqual(['credit_bureau', 'kyc_aml', 'e_signature', 'core_banking', 'disbursement']);
    expect(view.services.map((entry) => entry.name)).toEqual([
      'Simulated Credit Bureau',
      'Simulated KYC/AML Service',
      'Simulated e-signature',
      'Simulated core banking',
      'Simulated disbursement',
    ]);
    for (const entry of view.services) {
      expect(entry).toMatchObject({ simulated: true, mode: 'normal', startUpMode: 'normal', lastChange: null });
      expect(entry.allowedModes).toEqual(SIMULATED_SERVICE_FAULT_MODES[entry.service]);
    }
    expect(view.services.find((entry) => entry.service === 'core_banking')?.allowedModes).toEqual(['normal', 'outage', 'timeout', 'timeout_after_commit']);
    expect(view.services.find((entry) => entry.service === 'credit_bureau')?.allowedModes).toEqual(['normal', 'outage', 'timeout']);
  });

  it('shows the configured start-up mode as both the current mode and the start-up mode', async () => {
    const { service } = setup({ startUp: { core_banking: 'timeout' } });

    const core = (await service.list(leo)).services.find((entry) => entry.service === 'core_banking');

    expect(core).toMatchObject({ mode: 'timeout', startUpMode: 'timeout' });
  });

  it('shows the caller\'s tenant\'s newest entry for each service as its last change, with who made it', async () => {
    const { service } = setup({
      existing: [
        stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A }),
        stored({ service: 'credit_bureau', fromMode: 'outage', toMode: 'normal', tenantId: TENANT_A }),
        stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'timeout', tenantId: TENANT_B, changedByUserId: 'u-other' }),
      ],
    });

    const bureau = (await service.list(leo)).services.find((entry) => entry.service === 'credit_bureau');

    expect(bureau?.lastChange).toMatchObject({
      service: 'credit_bureau',
      fromMode: 'outage',
      toMode: 'normal',
      source: 'tenant_admin',
      changedBy: { userId: 'u-leo', displayName: 'Leo Santiago', role: Role.TenantAdmin },
    });
  });
});

describe('SimulatedServiceModesService.change (simulated-service-modes spec: changes and records)', () => {
  it('records the change by the administrator for their tenant, then applies the mode, and returns the service in its new mode', async () => {
    const { service, modes, repository, dataSource, manager } = setup();

    const view = await service.change(leo, 'credit_bureau', 'outage');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(repository.record).toHaveBeenCalledWith(manager, {
      tenantId: TENANT_A,
      service: 'credit_bureau',
      fromMode: 'normal',
      toMode: 'outage',
      source: 'tenant_admin',
      changedByUserId: 'u-leo',
      changedByRole: Role.TenantAdmin,
    });
    expect(modes.setMode).toHaveBeenCalledWith('credit_bureau', 'outage');
    expect(view).toMatchObject({
      service: 'credit_bureau',
      simulated: true,
      mode: 'outage',
      startUpMode: 'normal',
      lastChange: { fromMode: 'normal', toMode: 'outage', source: 'tenant_admin', changedBy: { userId: 'u-leo', displayName: 'Leo Santiago', role: Role.TenantAdmin } },
    });
  });

  it('writes the record before it applies the mode', async () => {
    const order: string[] = [];
    const { service, modes, repository } = setup();
    repository.record.mockImplementationOnce(() => {
      order.push('record');
      return Promise.resolve({ id: 'c-1', service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', source: 'tenant_admin', changedByUserId: 'u-leo', changedByRole: Role.TenantAdmin, tenantId: TENANT_A, changedAt: new Date() });
    });
    modes.setMode.mockImplementationOnce(() => {
      order.push('setMode');
    });

    await service.change(leo, 'credit_bureau', 'outage');

    expect(order).toEqual(['record', 'setMode']);
  });

  it('does not change any other service', async () => {
    const { service, modes } = setup();

    await service.change(leo, 'core_banking', 'timeout_after_commit');

    expect(modes.setMode).toHaveBeenCalledTimes(1);
    expect(modes.setMode).toHaveBeenCalledWith('core_banking', 'timeout_after_commit');
  });

  it('records nothing and applies nothing when the service already has the mode (Setting the mode a service already has)', async () => {
    const { service, modes, repository, dataSource } = setup();

    const view = await service.change(leo, 'e_signature', 'normal');

    expect(view).toMatchObject({ service: 'e_signature', mode: 'normal', lastChange: null });
    expect(repository.record).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(modes.setMode).not.toHaveBeenCalled();
  });

  it('returns the existing last change on a no-op', async () => {
    const { service } = setup();
    await service.change(leo, 'credit_bureau', 'outage');

    const view = await service.change(leo, 'credit_bureau', 'outage');

    expect(view.lastChange).toMatchObject({ fromMode: 'normal', toMode: 'outage' });
  });

  it.each(['credit_bureau', 'kyc_aml', 'disbursement', 'e_signature'] as const)(
    'refuses timeout_after_commit for %s with a 422 naming mode, and records and changes nothing',
    async (target) => {
      const { service, modes, repository } = setup();

      const failure = await service.change(leo, target, 'timeout_after_commit').catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(ValidationFailedError);
      expect((failure as ValidationFailedError).fieldErrors).toEqual([{ field: 'mode', message: expect.stringContaining('normal, outage, timeout') }]);
      expect(repository.record).not.toHaveBeenCalled();
      expect(modes.setMode).not.toHaveBeenCalled();
    },
  );

  it('rejects an unknown service name with a not-found error, and records and changes nothing', async () => {
    const { service, modes, repository } = setup();

    await expect(service.change(leo, 'payroll', 'outage')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.change(leo, '__proto__', 'outage')).rejects.toBeInstanceOf(NotFoundError);

    expect(repository.record).not.toHaveBeenCalled();
    expect(modes.setMode).not.toHaveBeenCalled();
  });

  it('leaves the mode unchanged and does not apply it when the insert fails, and the failure reaches the caller', async () => {
    const failure = new Error('insert failed');
    const { service, modes } = setup({
      beforeRecord: () => Promise.reject(failure),
    });

    await expect(service.change(leo, 'credit_bureau', 'outage')).rejects.toBe(failure);

    expect(modes.setMode).not.toHaveBeenCalled();
    expect(modes.currentMode('credit_bureau')).toBe('normal');
  });

  it('serves a change after a failed one: the lock is not left held', async () => {
    let fail = true;
    const { service, modes } = setup({
      beforeRecord: () => (fail ? Promise.reject(new Error('insert failed')) : Promise.resolve()),
    });
    await expect(service.change(leo, 'credit_bureau', 'outage')).rejects.toThrow('insert failed');
    fail = false;

    await service.change(leo, 'credit_bureau', 'timeout');

    expect(modes.currentMode('credit_bureau')).toBe('timeout');
  });

  it('serialises two changes that arrive together: the second\'s from is the first\'s to (Two changes arrive together)', async () => {
    const { service, modes, rows } = setup({
      // Each insert yields for a while, so an unserialised second change would read its from before the first applied.
      beforeRecord: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      },
    });

    const [first, second] = await Promise.all([service.change(leo, 'core_banking', 'outage'), service.change(leo, 'core_banking', 'timeout')]);

    expect(rows.map((row) => [row.fromMode, row.toMode])).toEqual([
      ['normal', 'outage'],
      ['outage', 'timeout'],
    ]);
    expect(first.mode).toBe('outage');
    expect(second.mode).toBe('timeout');
    expect(modes.currentMode('core_banking')).toBe('timeout');
  });

  it('does not make changes to different services wait for each other', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const { service, modes } = setup({
      beforeRecord: () => {
        calls += 1;
        return calls === 1 ? gate : Promise.resolve();
      },
    });

    const slow = service.change(leo, 'credit_bureau', 'outage');
    await service.change(leo, 'kyc_aml', 'timeout');

    expect(modes.currentMode('kyc_aml')).toBe('timeout');
    expect(modes.currentMode('credit_bureau')).toBe('normal');
    release();
    await slow;
    expect(modes.currentMode('credit_bureau')).toBe('outage');
  });
});

describe('SimulatedServiceModesService.listChanges (simulated-service-modes spec: The mode-change record is readable by the tenant administrator)', () => {
  it('returns the caller\'s tenant\'s entries newest first, and none of another tenant\'s', async () => {
    const { service } = setup({
      existing: [
        stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A }),
        stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'timeout', tenantId: TENANT_B, changedByUserId: 'u-other' }),
        stored({ service: 'credit_bureau', fromMode: 'outage', toMode: 'normal', tenantId: TENANT_A }),
      ],
    });

    const mine = await service.listChanges(leo);
    const theirs = await service.listChanges(otherAdmin);

    expect(mine.map((entry) => [entry.fromMode, entry.toMode])).toEqual([
      ['outage', 'normal'],
      ['normal', 'outage'],
    ]);
    expect(theirs.map((entry) => [entry.fromMode, entry.toMode])).toEqual([['normal', 'timeout']]);
  });

  it('passes the tenant and the limit to the repository, 50 by default', async () => {
    const { service, repository } = setup();

    await service.listChanges(leo);
    await service.listChanges(leo, 10);

    expect(repository.listForTenant).toHaveBeenNthCalledWith(1, TENANT_A, 50);
    expect(repository.listForTenant).toHaveBeenNthCalledWith(2, TENANT_A, 10);
  });

  it('names the administrator for an administrator\'s entry and nobody for a start-up entry', async () => {
    const { service } = setup({
      existing: [
        stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A }),
        stored({ service: 'credit_bureau', fromMode: 'outage', toMode: 'normal', tenantId: TENANT_A, source: 'start_up', changedByUserId: null, changedByRole: null }),
      ],
    });

    const [startUp, admin] = await service.listChanges(leo);

    expect(startUp).toMatchObject({ source: 'start_up', changedBy: null });
    expect(admin).toMatchObject({ source: 'tenant_admin', changedBy: { userId: 'u-leo', displayName: 'Leo Santiago', role: Role.TenantAdmin } });
    expect(admin?.changedAt).toMatch(/^2026-11-28T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('SimulatedServiceModesService.onApplicationBootstrap (simulated-service-modes spec: A restart returns every service to its start-up mode)', () => {
  it('records one start-up entry per tenant, from the recorded mode to the start-up mode, when a service\'s newest entry differs', async () => {
    const { service, repository, rows, manager } = setup({
      tenants: [TENANT_A, TENANT_B],
      existing: [stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A })],
    });

    await service.onApplicationBootstrap();

    expect(repository.record).toHaveBeenCalledTimes(2);
    expect(repository.record).toHaveBeenCalledWith(manager, {
      tenantId: TENANT_A,
      service: 'credit_bureau',
      fromMode: 'outage',
      toMode: 'normal',
      source: 'start_up',
      changedByUserId: null,
      changedByRole: null,
    });
    expect(repository.record).toHaveBeenCalledWith(manager, expect.objectContaining({ tenantId: TENANT_B, fromMode: 'outage', toMode: 'normal', source: 'start_up', changedByUserId: null, changedByRole: null }));
    expect(rows.filter((row) => row.source === 'start_up').map((row) => row.tenantId)).toEqual([TENANT_A, TENANT_B]);
  });

  it('writes all of a service\'s tenant entries in one transaction', async () => {
    const { service, dataSource } = setup({
      tenants: [TENANT_A, TENANT_B],
      existing: [stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A })],
    });

    await service.onApplicationBootstrap();

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
  });

  it('compares with the newest entry across tenants, not the first tenant\'s', async () => {
    const { service, rows } = setup({
      tenants: [TENANT_A, TENANT_B],
      existing: [
        stored({ service: 'kyc_aml', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A }),
        stored({ service: 'kyc_aml', fromMode: 'outage', toMode: 'normal', tenantId: TENANT_B, changedByUserId: 'u-other' }),
      ],
    });

    await service.onApplicationBootstrap();

    expect(rows).toHaveLength(2);
  });

  it('resets to a configured start-up mode other than normal', async () => {
    const { service, rows } = setup({
      startUp: { core_banking: 'timeout' },
      existing: [stored({ service: 'core_banking', fromMode: 'timeout', toMode: 'timeout_after_commit', tenantId: TENANT_A })],
    });

    await service.onApplicationBootstrap();

    expect(rows.at(-1)).toMatchObject({ service: 'core_banking', fromMode: 'timeout_after_commit', toMode: 'timeout', source: 'start_up' });
  });

  it('records nothing when every service\'s newest entry already ends in its start-up mode', async () => {
    const { service, repository } = setup({
      existing: [
        stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A }),
        stored({ service: 'credit_bureau', fromMode: 'outage', toMode: 'normal', tenantId: TENANT_A }),
      ],
    });

    await service.onApplicationBootstrap();

    expect(repository.record).not.toHaveBeenCalled();
  });

  it('records nothing when no change has ever been recorded', async () => {
    const { service, repository, dataSource } = setup();

    await service.onApplicationBootstrap();

    expect(repository.record).not.toHaveBeenCalled();
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('resets only the services that differ', async () => {
    const { service, rows } = setup({
      existing: [
        stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A }),
        stored({ service: 'kyc_aml', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A }),
        stored({ service: 'kyc_aml', fromMode: 'outage', toMode: 'normal', tenantId: TENANT_A }),
      ],
    });

    await service.onApplicationBootstrap();

    const resets = rows.filter((row) => row.source === 'start_up');
    expect(resets.map((row) => row.service)).toEqual(['credit_bureau']);
  });

  it('does not change the live mode: the process already started in the start-up mode', async () => {
    const { service, modes } = setup({
      existing: [stored({ service: 'credit_bureau', fromMode: 'normal', toMode: 'outage', tenantId: TENANT_A })],
    });

    await service.onApplicationBootstrap();

    expect(modes.setMode).not.toHaveBeenCalled();
  });
});
