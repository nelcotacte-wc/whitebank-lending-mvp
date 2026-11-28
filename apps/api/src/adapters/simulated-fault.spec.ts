import { ServiceUnavailableError } from '@whitebank-lending-mvp/contracts';
import { applyCapturedFaultMode, applyFaultMode } from './simulated-fault';
import { SimulatedServiceFaults } from './simulated-service-faults';

describe('applyCapturedFaultMode', () => {
  it.each(['normal', 'timeout_after_commit'] as const)('lets a call in %s mode through', async (mode) => {
    await expect(applyCapturedFaultMode('core_banking', mode, {})).resolves.toBeUndefined();
  });

  it('throws ServiceUnavailableError at once in outage mode', async () => {
    const error = await applyCapturedFaultMode('core_banking', 'outage', {}).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({ service: 'core_banking', cause: 'outage' });
  });

  it('waits in timeout mode and rejects with the abort reason when the caller aborts', async () => {
    const controller = new AbortController();
    const reason = new Error('deadline');
    const pending = applyCapturedFaultMode('disbursement', 'timeout', { signal: controller.signal });
    const settled = jest.fn();
    void pending.then(settled, settled);

    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();

    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });

  it('rejects at once in timeout mode when the signal is already aborted', async () => {
    await expect(applyCapturedFaultMode('core_banking', 'timeout', { signal: AbortSignal.abort(new Error('late')) })).rejects.toThrow('late');
  });

  it.each(['normal', 'outage', 'timeout'] as const)('behaves like applyFaultMode for the %s mode', async (mode) => {
    const faults = new SimulatedServiceFaults({ disbursement: mode });
    const options = { signal: AbortSignal.abort(new Error('stop')) };

    const viaFaults = await applyFaultMode(faults, 'disbursement', options).then(() => 'resolved', (e: unknown) => e);
    const viaMode = await applyCapturedFaultMode('disbursement', mode, options).then(() => 'resolved', (e: unknown) => e);

    expect(viaMode).toEqual(viaFaults);
  });
});
