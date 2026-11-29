import type {
  ReasonCode,
  ReplayDifference,
  ReplayResult,
  ReplaySnapshot,
} from '@whitebank-lending-mvp/core';
import type { RuleSetDefinition } from '../../rule-sets/rule-set-definition';
import type { ScorecardDefinition } from '../../scorecards/scorecard-definition';
import { decide, ENGINE_VERSION } from './decide';
import type { DecisionProduct, DecisionResult, StoredDecision } from './types';

/** Engine versions this build can reproduce. */
const REPLAYABLE_ENGINE_VERSIONS: readonly string[] = [ENGINE_VERSION];

/** Whether this build can reproduce a record decided by the engine version, so also decide a re-check from it again. */
export function isReplayableEngineVersion(engineVersion: string): boolean {
  return REPLAYABLE_ENGINE_VERSIONS.includes(engineVersion);
}

const COMPARED_FIELDS: readonly (keyof ReplaySnapshot)[] = [
  'outcome',
  'score',
  'grade',
  'reasonCodes',
  'recommendedAmount',
  'recommendedTenorMonths',
];

function snapshotOf(parts: {
  outcome: ReplaySnapshot['outcome'];
  score: number | null;
  grade: ReplaySnapshot['grade'];
  reasonCodes: readonly ReasonCode[];
  recommendedTerms: { amount: string | null; tenorMonths: number } | null;
}): ReplaySnapshot {
  return {
    outcome: parts.outcome,
    score: parts.score,
    grade: parts.grade,
    reasonCodes: parts.reasonCodes,
    recommendedAmount: parts.recommendedTerms?.amount ?? null,
    recommendedTenorMonths: parts.recommendedTerms?.tenorMonths ?? null,
  };
}

/** Reason codes compare as a set, so they are shown sorted. */
function show(field: keyof ReplaySnapshot, snapshot: ReplaySnapshot): string {
  if (field === 'reasonCodes') {
    return snapshot.reasonCodes.length === 0 ? 'none' : [...new Set(snapshot.reasonCodes)].sort().join(', ');
  }
  const value = snapshot[field];
  return value === null ? 'none' : String(value);
}

function stringsOf(snapshot: ReplaySnapshot): Record<keyof ReplaySnapshot, string> {
  return Object.fromEntries(COMPARED_FIELDS.map((field) => [field, show(field, snapshot)])) as Record<
    keyof ReplaySnapshot,
    string
  >;
}

/**
 * Recomputes a stored decision from its stored inputs and service results with
 * the same `decide`, and compares outcome, score, grade, reason codes (as a
 * set) and recommended terms. Read-only: it calls no service and writes
 * nothing. A record from an engine version this build does not implement is
 * reported as "cannot replay", never as a match.
 */
export function replay(
  stored: StoredDecision,
  ruleSet: RuleSetDefinition,
  scorecard: ScorecardDefinition,
  product: DecisionProduct,
): ReplayResult {
  const storedSnapshot = snapshotOf({ ...stored, recommendedTerms: stored.evaluation.recommendedTerms });

  if (!isReplayableEngineVersion(stored.engineVersion)) {
    return {
      matches: false,
      engineVersion: stored.engineVersion,
      versions: stored.versions,
      stored: storedSnapshot,
      replayed: null,
      cannotReplayReason: `This record was decided by engine version ${stored.engineVersion}, which this system cannot replay.`,
      differences: [],
    };
  }

  const result: DecisionResult = decide(
    { application: stored.inputs, services: stored.serviceResults },
    ruleSet,
    scorecard,
    product,
  );
  const replayedSnapshot = snapshotOf(result);

  const storedText = stringsOf(storedSnapshot);
  const replayedText = stringsOf(replayedSnapshot);
  const differences: ReplayDifference[] = COMPARED_FIELDS.filter((field) => storedText[field] !== replayedText[field]).map(
    (field) => ({ field, stored: storedText[field], replayed: replayedText[field] }),
  );

  return {
    matches: differences.length === 0,
    engineVersion: stored.engineVersion,
    versions: stored.versions,
    stored: storedSnapshot,
    replayed: replayedSnapshot,
    cannotReplayReason: null,
    differences,
  };
}
