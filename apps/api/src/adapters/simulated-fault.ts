import { abortReason, type PortCallOptions, ServiceUnavailableError, type ServiceName } from '@whitebank-lending-mvp/contracts';
import type { SimulatedServiceFaults } from './simulated-service-faults';

/**
 * Applies a service's fault mode before it answers. Outage throws at once.
 * Timeout waits on the caller's abort signal and never resolves on its own;
 * it rejects with the abort reason when the caller's deadline passes.
 */
export async function applyFaultMode(
  faults: SimulatedServiceFaults,
  service: ServiceName,
  options: PortCallOptions,
): Promise<void> {
  const mode = faults.getMode(service);
  if (mode === 'outage') {
    throw new ServiceUnavailableError(service, 'outage');
  }
  if (mode === 'timeout') {
    await waitForAbort(options.signal);
  }
}

function waitForAbort(signal: AbortSignal | undefined): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (signal === undefined) {
      return; // no deadline given: never answers, by design
    }
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    signal.addEventListener('abort', () => reject(abortReason(signal)), { once: true });
  });
}
