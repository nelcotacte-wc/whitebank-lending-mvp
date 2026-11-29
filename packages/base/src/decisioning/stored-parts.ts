import type { DecisionRecord } from './decision-record.entity';
import type { DecisionEvaluation, DecisionInput, StoredDecision } from './engine/types';

// The jsonb columns of a decision record are typed as opaque JSON objects. The engine wrote them from the
// types below and nothing else writes them (the table is insert-only), so each cast here only names the
// shape they already have. Every reader goes through these two functions instead of casting on its own.

/** The service results of a record, as the engine stored them. */
export function storedServices(record: Pick<DecisionRecord, 'serviceResults'>): DecisionInput['services'] {
  return record.serviceResults as unknown as DecisionInput['services'];
}

/** The jsonb columns of a decision record, read as the shapes the engine wrote. */
export function storedParts(record: Pick<DecisionRecord, 'inputs' | 'serviceResults' | 'evaluation'>): {
  inputs: StoredDecision['inputs'];
  services: DecisionInput['services'];
  evaluation: DecisionEvaluation;
} {
  return {
    inputs: record.inputs as unknown as StoredDecision['inputs'],
    services: storedServices(record),
    evaluation: record.evaluation as unknown as DecisionEvaluation,
  };
}
