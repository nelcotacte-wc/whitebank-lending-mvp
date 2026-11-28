import type { JsonObject } from '../database/json-object';

/**
 * A guard did not find the row the caller was to record just before the move: the move's `changes`
 * name no id, or the row they name is not the actor's own. Normally a coding mistake in the caller,
 * so it is a plain Error (500) to every caller that does not know better.
 */
export class RecordedRowNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecordedRowNotFoundError';
  }
}

/**
 * The id of the row the caller stored just before the move, read from `changes.after[key]`. A guard
 * looks that row up by id, so it is the actor's own row, never another transaction's committed one.
 *
 * @throws RecordedRowNotFoundError (with `notRecordedMessage`) when `changes.after` carries no such id.
 */
export function recordedRowId(changes: JsonObject, key: string, notRecordedMessage: string): string {
  const after = changes.after;
  const id = typeof after === 'object' && after !== null && !Array.isArray(after) ? (after as JsonObject)[key] : undefined;
  if (typeof id !== 'string') {
    throw new RecordedRowNotFoundError(notRecordedMessage);
  }
  return id;
}
