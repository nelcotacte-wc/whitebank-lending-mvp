import { abortReason, type PortCallOptions, ServiceUnavailableError, type ServiceName } from '@whitebank-lending-mvp/contracts';
import type { FaultMode, SimulatedServiceFaults } from './simulated-service-faults';

/**
 * Waits on the caller's abort signal and never resolves on its own: it rejects with the abort
 * reason when the caller's deadline passes. Used for `timeout`, and by adapters that have to hang
 * after work is done (`timeout_after_commit`).
 */
export function waitForAbort(signal: AbortSignal | undefined): Promise<never> {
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

/** Fails with the caller's deadline reason when its signal has already fired. */
export function throwIfAborted(options: PortCallOptions): void {
  if (options.signal?.aborted) throw abortReason(options.signal);
}

/**
 * Applies a fault mode the caller has already read. Outage throws at once. Timeout waits on the
 * caller's abort signal and never resolves on its own; it rejects with the abort reason when the
 * caller's deadline passes. An adapter that reads the mode once when a call starts uses this, so a
 * live change of mode (AIM-9) cannot make one call act on two different modes.
 */
export async function applyCapturedFaultMode(service: ServiceName, mode: FaultMode, options: PortCallOptions): Promise<void> {
  if (mode === 'outage') {
    throw new ServiceUnavailableError(service, 'outage');
  }
  if (mode === 'timeout') {
    await waitForAbort(options.signal);
  }
}

/** Reads the service's current mode and applies it. */
export async function applyFaultMode(
  faults: SimulatedServiceFaults,
  service: ServiceName,
  options: PortCallOptions,
): Promise<void> {
  await applyCapturedFaultMode(service, faults.getMode(service), options);
}
