import { randomUUID } from 'node:crypto';
import type { DisburseRequest } from '@whitebank-lending-mvp/contracts';
import type { Clock } from '@whitebank-lending-mvp/core';
import { AbortingFaults } from '../../../test/support/aborting-faults';
import { unreachableDataSource } from '../../../test/support/unreachable-data-source';
import { SimulatedServiceFaults } from '../simulated-service-faults';
import { SimulatedDisbursementAdapter } from './simulated-disbursement.adapter';

const clock: Clock = { now: () => new Date('2026-11-28T02:00:00Z') };

const request: DisburseRequest = {
  tenantId: randomUUID(),
  idempotencyKey: randomUUID(),
  accountNumber: 'SIM-LA-000001',
  amount: '117600.00',
  destinationAccount: '100200300401',
};

describe('SimulatedDisbursementAdapter.disburse with a deadline that has already passed', () => {
  it.each(['normal', 'outage'] as const)('rejects with the abort reason and stores nothing in %s mode', async (mode) => {
    const { dataSource, touched } = unreachableDataSource();
    const adapter = new SimulatedDisbursementAdapter(dataSource, new SimulatedServiceFaults({ disbursement: mode }), clock);
    const signal = AbortSignal.abort(new Error('deadline'));

    await expect(adapter.disburse(request, { signal })).rejects.toBe(signal.reason);
    expect(touched).not.toHaveBeenCalled();
  });
});

describe('SimulatedDisbursementAdapter.disburse with a deadline that passes mid-call', () => {
  it('rejects with the abort reason and stores nothing when the deadline fires while the mode is read', async () => {
    const { dataSource, touched } = unreachableDataSource();
    const controller = new AbortController();
    const adapter = new SimulatedDisbursementAdapter(dataSource, new AbortingFaults(controller), clock);

    await expect(adapter.disburse(request, { signal: controller.signal })).rejects.toBe(controller.signal.reason);
    expect(controller.signal.aborted).toBe(true);
    expect(touched).not.toHaveBeenCalled();
  });
});

describe('SimulatedDisbursementAdapter.disburse account number', () => {
  it.each([
    ['a NUL character', 'SIM-LA-\u0000000001'],
    ['a space', 'SIM-LA 000001'],
    ['a tab', 'SIM-LA-\t000001'],
    ['a non-ASCII character', 'SIM-LA-00000é'],
    ['65 characters', 'x'.repeat(65)],
  ])('refuses an account number with %s, naming accountNumber and storing nothing', async (_label, accountNumber) => {
    const { dataSource, touched } = unreachableDataSource();
    const adapter = new SimulatedDisbursementAdapter(dataSource, new SimulatedServiceFaults(), clock);

    const error = await adapter.disburse({ ...request, accountNumber }).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'INVALID_REQUEST', details: { fields: ['accountNumber'] } });
    expect(touched).not.toHaveBeenCalled();
  });
});
