/**
 * The idempotency ledger names a record that is not stored. That is a defect in the simulated
 * core's own store, not a caller error, so it is not a ServiceRejectedError. The message names the
 * kind of record only, never a reference or a value.
 */
export class CoreSimRecordMissingError extends Error {
  constructor(readonly record: 'loan account' | 'disbursement') {
    super(`The ledger refers to a ${record} that is not stored`);
    this.name = 'CoreSimRecordMissingError';
  }
}
