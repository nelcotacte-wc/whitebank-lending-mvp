import type {
  ApplicationDetail,
  ApproverDecisionView,
  RecommendationView,
  RecommendedTermsView,
} from '@whitebank-lending-mvp/core/api';
import { formatInstant } from '@whitebank-lending-mvp/ui';
import { currentFigures } from './current-decision';
import { authorityText, decidedTermsText, differsText, recommendationText } from './review-text';

const APPROVER_DECISION_LABELS = { approve: 'Approved', decline: 'Declined', return: 'Returned to the loan officer' } as const;

/** Who did it and when: "Paolo Tan (Loan officer), 28 Nov 2026, 11:00 am (Manila)". */
function ByLine({ name, role, at }: { readonly name: string; readonly role: string; readonly at: string }) {
  return (
    <p className="break-words text-sm text-muted-foreground">
      {name} ({role}) · <time dateTime={at} className="font-mono">{formatInstant(at)}</time>
    </p>
  );
}

function ReasonAndNote({ reasonText, note }: { readonly reasonText: string | null; readonly note: string | null }) {
  return (
    <>
      {reasonText ? <p className="break-words text-sm">{reasonText}</p> : null}
      {note ? <p className="break-words text-sm">Note: {note}</p> : null}
    </>
  );
}

/**
 * One recommendation: the terms, who made it, whether it differs from the automated recommendation
 * (and what that was), and the reason and note given.
 */
export function RecommendationSummary({
  recommendation,
  automated,
}: {
  readonly recommendation: RecommendationView;
  readonly automated: RecommendedTermsView | null;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="break-words font-semibold">{recommendationText(recommendation)}</p>
      <ByLine name={recommendation.recommender.displayName} role={recommendation.recommender.roleLabel} at={recommendation.createdAt} />
      <p className="break-words text-sm">
        {recommendation.matchesAutomated ? 'Matches the automated recommendation.' : differsText(automated)}
      </p>
      <ReasonAndNote reasonText={recommendation.reasonText} note={recommendation.note} />
    </div>
  );
}

/** "Approved ₱120,000.00 over 36 months, grade C", "Declined" or "Returned to the loan officer". */
function approverDecisionText(decision: ApproverDecisionView): string {
  const label = APPROVER_DECISION_LABELS[decision.decision];
  return decision.amount !== null && decision.tenorMonths !== null
    ? `${label} ${decidedTermsText({ amount: decision.amount, tenorMonths: decision.tenorMonths, grade: decision.grade })}`
    : label;
}

/** What an approver decided: the terms approved, who decided, the authority applied, the reason and the note. */
export function ApproverDecisionSummary({ decision }: { readonly decision: ApproverDecisionView }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="break-words font-semibold">{approverDecisionText(decision)}</p>
      <ByLine name={decision.approver.displayName} role={decision.approver.roleLabel} at={decision.createdAt} />
      {decision.authority ? (
        <p className="break-words text-sm">
          Authority applied: {authorityText(decision.authority.maxAmount, decision.authority.grades)}
        </p>
      ) : null}
      <ReasonAndNote reasonText={decision.reasonText} note={decision.note} />
    </div>
  );
}

type ReviewEntry =
  | { readonly kind: 'recommendation'; readonly id: string; readonly at: number; readonly recommendation: RecommendationView }
  | { readonly kind: 'decision'; readonly id: string; readonly at: number; readonly decision: ApproverDecisionView };

/**
 * The recommendations and approver decisions that no action panel on the page already shows, newest first:
 * the recommend panel lists every recommendation and return itself, and the decide panel shows the latest
 * recommendation.
 */
function entriesNotShownByPanels(application: ApplicationDetail): readonly ReviewEntry[] {
  const { actions } = application;
  if (actions.recommend) {
    return [];
  }
  const recommendations = application.recommendations.slice(actions.decide ? 1 : 0);
  const entries: ReviewEntry[] = [
    ...recommendations.map(
      (recommendation): ReviewEntry => ({
        kind: 'recommendation',
        id: recommendation.id,
        at: Date.parse(recommendation.createdAt),
        recommendation,
      }),
    ),
    ...application.approverDecisions.map(
      (decision): ReviewEntry => ({ kind: 'decision', id: decision.id, at: Date.parse(decision.createdAt), decision }),
    ),
  ];
  return entries.sort((a, b) => b.at - a.at);
}

/** Whether the case has recommendations or approver decisions that no action panel already shows. */
export function hasReviewHistory(application: ApplicationDetail): boolean {
  return entriesNotShownByPanels(application).length > 0;
}

/** The read-only list of recommendations and approver decisions on the case, newest first. */
export function ReviewHistory({ application }: { readonly application: ApplicationDetail }) {
  return (
    <ul role="list" className="flex flex-col gap-2">
      {entriesNotShownByPanels(application).map((entry) => (
        <li key={`${entry.kind}-${entry.id}`} className="min-w-0 rounded-md border border-border p-3">
          {entry.kind === 'recommendation' ? (
            <RecommendationSummary recommendation={entry.recommendation} automated={currentFigures(application).recommendedTerms} />
          ) : (
            <ApproverDecisionSummary decision={entry.decision} />
          )}
        </li>
      ))}
    </ul>
  );
}
