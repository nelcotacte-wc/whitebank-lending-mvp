/** Why an `AbortSignal` fired: its reason when that is an Error, else a plain "aborted" error. */
export function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('The call was aborted');
}
