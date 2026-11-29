import {
  DecisionRecordKind,
  type DecisionOutcome,
  RECHECK_RESULT_TEXT,
  RECHECK_SERVICE_LABELS,
  type SimulatedServiceKey,
} from '@whitebank-lending-mvp/core/api';

// The sentences of the re-check on the case page (AIM-27, design D9). Pure: they word what the API recorded and
// never work out a rule. The result lines come from core, so the API and the console read the same.

/** What the re-check panel's buttons and confirmation call each service: "Re-check credit bureau", "Re-check KYC/AML". */
export const RECHECK_BUTTON_LABELS: Readonly<Record<SimulatedServiceKey, string>> = {
  credit_bureau: 'Re-check credit bureau',
  kyc_aml: 'Re-check KYC/AML',
};

/** The service in a sentence: "the credit bureau", "KYC/AML". */
export const RECHECK_SERVICE_IN_SENTENCE: Readonly<Record<SimulatedServiceKey, string>> = {
  credit_bureau: 'the credit bureau',
  kyc_aml: 'KYC/AML',
};

/** The part of a decision record the labels read. */
export interface RecordLabelParts {
  readonly kind: DecisionRecordKind;
  readonly recheckedService: SimulatedServiceKey | null;
}

/** "Automated decision" or "Re-check of Credit bureau". */
export function recordLabel({ kind, recheckedService }: RecordLabelParts): string {
  if (kind === DecisionRecordKind.Recheck && recheckedService !== null) {
    return `Re-check of ${RECHECK_SERVICE_LABELS[recheckedService]}`;
  }
  return 'Automated decision';
}

/** "Credit bureau re-checked: no referral reasons remain", "… still referred" or "… found a reason to decline". */
export function recheckResultLine(service: SimulatedServiceKey, outcome: DecisionOutcome): string {
  return RECHECK_RESULT_TEXT[outcome](RECHECK_SERVICE_LABELS[service]);
}

/** Said under a re-check that found a decline: the case can still only be recommended for a decline. */
export const DECLINE_ONLY_TEXT = 'The case can only be recommended for a decline.';

/** Said under any re-check result, so the result line is never read as a status. */
export const STATUS_UNCHANGED_TEXT = 'The case stays Referred for review: a re-check does not change its status.';

/**
 * What the notice says is next. Only a result with no referral reasons left says the officer can recommend; a result
 * that is still referred claims nothing, because the API may still refuse approval (a service still unavailable,
 * an identity not verified).
 */
const NEXT_STEP_TEXT: Readonly<Record<DecisionOutcome, string>> = {
  AUTO_APPROVED: 'You can now recommend on this case.',
  REFERRED: 'See the reasons in the decision section. The case is still referred.',
  AUTO_DECLINED: DECLINE_ONLY_TEXT,
};

/** What the status notice says after a successful re-check, from the case's current decision. */
export function recheckNoticeText(current: {
  readonly kind: DecisionRecordKind;
  readonly recheckedService: SimulatedServiceKey | null;
  readonly outcome: DecisionOutcome;
  readonly score: number | null;
  readonly grade: string | null;
}): string | null {
  if (current.kind !== DecisionRecordKind.Recheck || current.recheckedService === null) {
    return null;
  }
  const line = recheckResultLine(current.recheckedService, current.outcome);
  const scored = current.score === null ? '' : ` Score ${current.score}${current.grade === null ? '' : `, grade ${current.grade}`}.`;
  return `${line}.${scored} ${NEXT_STEP_TEXT[current.outcome]}`;
}
