import { type LoanQuoteRequest, ServiceRejectedError, ServiceUnavailableError } from '@whitebank-lending-mvp/contracts';
import type { Clock } from '@whitebank-lending-mvp/core';
import { unreachableDataSource } from '../../../test/support/unreachable-data-source';
import { SimulatedServiceFaults } from '../simulated-service-faults';
import { SimulatedCoreBankingAdapter } from './simulated-core-banking.adapter';

const terms: LoanQuoteRequest = {
  principal: '120000.00',
  tenorMonths: 36,
  monthlyAddOnRatePercent: '1.6',
  processingFeeRatePercent: '2.0',
};

function buildAdapter(now: string, faults = new SimulatedServiceFaults()) {
  const clock: Clock = { now: () => new Date(now) };
  const { dataSource, touched } = unreachableDataSource();
  return { adapter: new SimulatedCoreBankingAdapter(dataSource, faults, clock), touched };
}

describe('SimulatedCoreBankingAdapter.quote without the database', () => {
  it('returns a labelled quote and never reaches the database', async () => {
    const { adapter, touched } = buildAdapter('2026-11-28T02:00:00Z');

    const quote = await adapter.quote(terms);

    expect(quote).toMatchObject({
      simulated: true,
      provider: 'Simulated core banking',
      principal: '120000.00',
      monthlyAddOnRatePercent: '1.6000',
      processingFeeRatePercent: '2.0000',
      interest: '69120.00',
      totalOfPayments: '189120.00',
      processingFee: '2400.00',
      valueDate: '2026-11-28',
      maturityDate: '2029-11-28',
    });
    expect(quote.reference).toMatch(/^SIM-QT-[0-9a-f]{16}$/);
    expect(quote.schedule).toHaveLength(36);
    expect(touched).not.toHaveBeenCalled();
  });

  it('gives the same reference for the same terms on the same Manila day', async () => {
    const morning = await buildAdapter('2026-11-28T00:00:00Z').adapter.quote(terms);
    const evening = await buildAdapter('2026-11-28T15:00:00Z').adapter.quote({ ...terms, principal: '120000' });

    expect(evening.reference).toBe(morning.reference);
  });

  it('gives another reference for another term or another Manila day', async () => {
    const base = await buildAdapter('2026-11-28T02:00:00Z').adapter.quote(terms);
    const otherTerm = await buildAdapter('2026-11-28T02:00:00Z').adapter.quote({ ...terms, principal: '150000.00' });
    // 16:00 UTC on the 28th is already the 29th in Manila.
    const otherDay = await buildAdapter('2026-11-28T16:00:00Z').adapter.quote(terms);

    expect(otherTerm.reference).not.toBe(base.reference);
    expect(otherDay.valueDate).toBe('2026-11-29');
    expect(otherDay.reference).not.toBe(base.reference);
  });

  it('names the invalid terms and nothing else', async () => {
    const { adapter, touched } = buildAdapter('2026-11-28T02:00:00Z');

    const error = await adapter.quote({ ...terms, principal: '0', tenorMonths: 0 }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ServiceRejectedError);
    expect(error).toMatchObject({ code: 'INVALID_REQUEST', details: { fields: ['principal', 'tenorMonths'] } });
    expect(touched).not.toHaveBeenCalled();
  });

  it('fails at once in outage mode', async () => {
    const { adapter } = buildAdapter('2026-11-28T02:00:00Z', new SimulatedServiceFaults({ core_banking: 'outage' }));

    await expect(adapter.quote(terms)).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it.each(['timeout', 'timeout_after_commit'] as const)('waits for the abort in %s mode', async (mode) => {
    const { adapter } = buildAdapter('2026-11-28T02:00:00Z', new SimulatedServiceFaults({ core_banking: mode }));
    const signal = AbortSignal.timeout(50);

    const error = await adapter.quote(terms, { signal }).catch((e: unknown) => e);

    expect(signal.aborted).toBe(true);
    expect(error).toBe(signal.reason);
    expect(error).toMatchObject({ name: 'TimeoutError' });
  });
});
