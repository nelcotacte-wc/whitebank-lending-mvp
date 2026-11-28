import { randomUUID } from 'node:crypto';
import type { CreateLoanAccountRequest } from '@whitebank-lending-mvp/contracts';
import type { Clock } from '@whitebank-lending-mvp/core';
import { AbortingFaults } from '../../../test/support/aborting-faults';
import { unreachableDataSource } from '../../../test/support/unreachable-data-source';
import { SimulatedServiceFaults } from '../simulated-service-faults';
import { SimulatedCoreBankingAdapter } from './simulated-core-banking.adapter';

const clock: Clock = { now: () => new Date('2026-11-28T02:00:00Z') };

const request: CreateLoanAccountRequest = {
  tenantId: randomUUID(),
  idempotencyKey: randomUUID(),
  externalReference: 'CASE-1',
  borrowerReference: 'BORROWER-1',
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6',
  processingFeeRatePercent: '2.0',
};

describe('SimulatedCoreBankingAdapter.createLoanAccount with a deadline that has already passed', () => {
  it.each(['normal', 'outage', 'timeout_after_commit'] as const)('rejects with the abort reason and stores nothing in %s mode', async (mode) => {
    const { dataSource, touched } = unreachableDataSource();
    const adapter = new SimulatedCoreBankingAdapter(dataSource, new SimulatedServiceFaults({ core_banking: mode }), clock);
    const signal = AbortSignal.abort(new Error('deadline'));

    await expect(adapter.createLoanAccount(request, { signal })).rejects.toBe(signal.reason);
    expect(touched).not.toHaveBeenCalled();
  });

  it('reports the abort rather than an invalid field when the request is also invalid', async () => {
    const { dataSource, touched } = unreachableDataSource();
    const adapter = new SimulatedCoreBankingAdapter(dataSource, new SimulatedServiceFaults(), clock);
    const signal = AbortSignal.abort(new Error('deadline'));

    await expect(adapter.createLoanAccount({ ...request, borrowerReference: 'has space' }, { signal })).rejects.toBe(signal.reason);
    expect(touched).not.toHaveBeenCalled();
  });
});

describe('SimulatedCoreBankingAdapter.createLoanAccount with a deadline that passes mid-call', () => {
  it('rejects with the abort reason and stores nothing when the deadline fires while the mode is read', async () => {
    const { dataSource, touched } = unreachableDataSource();
    const controller = new AbortController();
    const adapter = new SimulatedCoreBankingAdapter(dataSource, new AbortingFaults(controller), clock);

    await expect(adapter.createLoanAccount(request, { signal: controller.signal })).rejects.toBe(controller.signal.reason);
    expect(controller.signal.aborted).toBe(true);
    expect(touched).not.toHaveBeenCalled();
  });
});

describe('SimulatedCoreBankingAdapter.createLoanAccount references', () => {
  it.each([
    ['externalReference', { externalReference: 'CASE\u00001' }],
    ['borrowerReference', { borrowerReference: 'BORROWER 1' }],
  ])('refuses a %s that is not visible ASCII without storing', async (field, override) => {
    const { dataSource, touched } = unreachableDataSource();
    const adapter = new SimulatedCoreBankingAdapter(dataSource, new SimulatedServiceFaults(), clock);

    const error = await adapter.createLoanAccount({ ...request, ...override }).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'INVALID_REQUEST', details: { fields: [field] } });
    expect(touched).not.toHaveBeenCalled();
  });
});
