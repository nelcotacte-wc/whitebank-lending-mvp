import {
  abortReason,
  type PortCallOptions,
  type ServiceUnavailableCause,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';

/** A port call that answered, or one that did not and why. */
export type DeadlineOutcome<T> =
  | { readonly status: 'available'; readonly result: T }
  | { readonly status: 'unavailable'; readonly cause: ServiceUnavailableCause };

/**
 * Runs one port call against its own `AbortSignal.timeout` (design D6). The deadline is the caller's,
 * so it holds even for a port that ignores the signal. A `ServiceUnavailableError` or an abort by the
 * deadline is "unavailable" with its cause; any other error (a rejected request, a bug) is thrown.
 */
export async function callWithDeadline<T>(
  timeoutMs: number,
  invoke: (options: PortCallOptions) => Promise<T>,
): Promise<DeadlineOutcome<T>> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const result = await Promise.race([invoke({ signal }), rejectOnAbort(signal)]);
    return { status: 'available', result };
  } catch (error) {
    if (error instanceof ServiceUnavailableError) {
      return { status: 'unavailable', cause: error.cause };
    }
    if (signal.aborted) {
      return { status: 'unavailable', cause: 'timeout' };
    }
    throw error;
  }
}

/** Rejects when the signal aborts; never resolves. The listener lives only as long as the signal. */
function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    signal.addEventListener('abort', () => reject(abortReason(signal)), { once: true });
  });
}
