/**
 * An insert that asks for a generated value back (RETURNING) returned no row. That is a defect in
 * the simulated core's own store, not a caller error, so it is not a ServiceRejectedError. The
 * message names the kind of record only, never a reference or a value.
 */
export class CoreSimInsertReturnedNothingError extends Error {
  constructor(readonly record: 'loan account' | 'disbursement') {
    super(`The database returned no row for the new ${record}`);
    this.name = 'CoreSimInsertReturnedNothingError';
  }
}
