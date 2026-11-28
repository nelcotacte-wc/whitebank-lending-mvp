/**
 * Why an `AbortSignal` fired: its reason when that is an error, else a plain "aborted" error.
 * An error counts whether or not it was made in this realm: the `TimeoutError` of
 * `AbortSignal.timeout` can come from another realm (a vm context), where `instanceof Error` is false.
 */
export function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return isError(reason) ? reason : new Error('The call was aborted');
}

function isError(value: unknown): value is Error {
  if (value instanceof Error) return true;
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { name?: unknown; message?: unknown };
  return typeof candidate.name === 'string' && typeof candidate.message === 'string';
}
