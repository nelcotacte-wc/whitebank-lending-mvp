import { randomUUID } from 'node:crypto';
import { ServiceUnavailableError } from '@whitebank-lending-mvp/contracts';
import type { Clock } from '@whitebank-lending-mvp/core';
import { unreachableDataSource } from '../../../test/support/unreachable-data-source';
import { SimulatedServiceFaults } from '../simulated-service-faults';
import { SimulatedCoreBankingAdapter } from './simulated-core-banking.adapter';

const clock: Clock = { now: () => new Date('2026-01-15T00:00:00Z') };

describe('SimulatedCoreBankingAdapter.findLoanAccount without the database', () => {
  const build = (faults = new SimulatedServiceFaults()) => {
    const { dataSource, touched } = unreachableDataSource();
    return { adapter: new SimulatedCoreBankingAdapter(dataSource, faults, clock), touched };
  };

  it.each([
    ['an undefined account number', undefined],
    ['a null account number', null],
    ['an empty account number', ''],
    ['a 65-character account number', 'x'.repeat(65)],
    ['an account number with a NUL character', 'SIM-LA-\u0000000001'],
    ['an account number with a space', 'SIM-LA-000001 '],
    ['a non-ASCII account number', 'SIM-LA-00000é'],
    ['a number', 123],
    ['an array', ['SIM-LA-000001']],
  ])('returns null for %s without querying', async (_case, accountNumber) => {
    const { adapter, touched } = build();

    const found = await adapter.findLoanAccount({ tenantId: randomUUID(), accountNumber: accountNumber as unknown as string });

    expect(found).toBeNull();
    expect(touched).not.toHaveBeenCalled();
  });

  it('returns null for a tenant that is not a UUID without querying', async () => {
    const { adapter, touched } = build();

    await expect(adapter.findLoanAccount({ tenantId: 'tenant-1', accountNumber: 'SIM-LA-000001' })).resolves.toBeNull();
    expect(touched).not.toHaveBeenCalled();
  });

  it('applies the mode read at the start of the call: an outage fails before any query', async () => {
    const { adapter, touched } = build(new SimulatedServiceFaults({ core_banking: 'outage' }));

    await expect(adapter.findLoanAccount({ tenantId: randomUUID(), accountNumber: 'SIM-LA-000001' })).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
    expect(touched).not.toHaveBeenCalled();
  });
});
