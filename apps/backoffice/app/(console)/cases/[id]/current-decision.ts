import { type ApplicationDetail, type DecisionView, DecisionRecordKind } from '@whitebank-lending-mvp/core/api';

/**
 * The decision whose figures the case page shows: score, grade, reasons, rules, terms, versions and service results
 * (design D9). After a re-check that is the re-check record. While the automated decision is still the newest record,
 * `currentDecision` is that same record as `decision` (design D7), so `decision` is read, and a case that was never
 * re-checked reads exactly as it did before AIM-27. The banner, the record's outcome and the booking checklist always
 * read `decision`, the automated decision.
 */
export function currentFigures(application: Pick<ApplicationDetail, 'decision' | 'currentDecision'>): DecisionView {
  return application.currentDecision.kind === DecisionRecordKind.Recheck ? application.currentDecision : application.decision;
}
