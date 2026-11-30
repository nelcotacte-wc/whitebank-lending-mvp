import {
  APPLICATION_STATUS_LABELS,
  type DecisionReasonView,
  NOT_SCORED_LABEL,
  type ReplayResult as ReplayResultData,
  type ReplaySnapshot,
} from '@whitebank-lending-mvp/core/api';
import { Alert, GradeBadge, Money } from '@whitebank-lending-mvp/ui';
import { NO_VALUE } from '../../no-value';
import { FocusOnMount } from '../../focus-on-mount';

export const REPLAY_RESULT_ID = 'replay-result';

/** Staff wording for each field a replay compares, so the differences list never shows a raw field key. */
export const REPLAY_FIELD_LABELS: Readonly<Record<keyof ReplaySnapshot, string>> = {
  outcome: 'Outcome',
  score: 'Score',
  grade: 'Grade',
  reasonCodes: 'Reason codes',
  recommendedAmount: 'Recommended amount',
  recommendedTenorMonths: 'Recommended tenor',
};

const DEFAULT_CANNOT_REPLAY_REASON = 'The stored engine version cannot be replayed by this build.';

/** Amount and tenor of the recommendation, or "None" when the decision recommended nothing. */
function RecommendedTerms({ snapshot }: { readonly snapshot: ReplaySnapshot }) {
  if (snapshot.recommendedAmount === null) {
    return <>None</>;
  }
  const tenor = snapshot.recommendedTenorMonths === null ? '' : ` over ${snapshot.recommendedTenorMonths} months`;
  return (
    <>
      <Money amount={snapshot.recommendedAmount} />
      {tenor}
    </>
  );
}

export interface ReplayReasonRow {
  readonly code: string;
  /** The staff wording of the stored reason with this code, or null when the stored decision has none. */
  readonly text: string | null;
}

/** Each replayed code with the staff wording of the stored reason that has the same code. A code with no match has no text. */
export function replayReasonRows(codes: readonly string[], stored: readonly DecisionReasonView[]): readonly ReplayReasonRow[] {
  return codes.map((code) => ({ code, text: stored.find((reason) => reason.code === code)?.text ?? null }));
}

/** The reasons in the same look as the case page's reason list: the text, then the code. */
function ReplayReasons({ rows }: { readonly rows: readonly ReplayReasonRow[] }) {
  if (rows.length === 0) {
    return <>None</>;
  }
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <div key={row.code} className="flex flex-col gap-1 rounded-md border border-border p-3">
          {row.text !== null ? <span className="break-words text-sm">{row.text}</span> : null}
          <code className="inline-flex self-start break-all rounded-sm bg-muted px-1.5 py-0.5 text-sm text-muted-foreground">{row.code}</code>
        </div>
      ))}
    </div>
  );
}

function Snapshot({ snapshot, storedReasons }: { readonly snapshot: ReplaySnapshot; readonly storedReasons: readonly DecisionReasonView[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
      <div className="flex flex-wrap gap-x-2">
        <dt className="text-muted-foreground">{REPLAY_FIELD_LABELS.outcome}</dt>
        <dd>{APPLICATION_STATUS_LABELS[snapshot.outcome]}</dd>
      </div>
      <div className="flex flex-wrap gap-x-2">
        <dt className="text-muted-foreground">{REPLAY_FIELD_LABELS.score}</dt>
        <dd>{snapshot.score === null ? NOT_SCORED_LABEL : snapshot.score}</dd>
      </div>
      <div className="flex flex-wrap gap-x-2">
        <dt className="text-muted-foreground">{REPLAY_FIELD_LABELS.grade}</dt>
        <dd>{snapshot.grade === null ? NO_VALUE : <GradeBadge grade={snapshot.grade} />}</dd>
      </div>
      <div className="flex min-w-0 flex-wrap gap-x-2">
        <dt className="text-muted-foreground">{REPLAY_FIELD_LABELS.reasonCodes}</dt>
        <dd className="min-w-0 basis-full break-words">
          <ReplayReasons rows={replayReasonRows(snapshot.reasonCodes, storedReasons)} />
        </dd>
      </div>
      <div className="flex flex-wrap gap-x-2">
        <dt className="text-muted-foreground">Recommended terms</dt>
        <dd>
          <RecommendedTerms snapshot={snapshot} />
        </dd>
      </div>
    </dl>
  );
}

/** Whether the replay matched, differed, or could not run; a replay that could not run is never shown as a match. */
function ReplayVerdict({ result }: { readonly result: ReplayResultData }) {
  if (result.replayed === null) {
    return (
      <Alert variant="destructive">
        <strong className="block">Cannot replay this decision</strong>
        {result.cannotReplayReason ?? DEFAULT_CANNOT_REPLAY_REASON} The decision itself is unaffected. Contact the platform
        team.
      </Alert>
    );
  }
  if (result.matches) {
    return (
      <Alert>
        <strong className="block">Replay matches the stored decision</strong>
        Recomputed from the stored inputs and service results. No service was called.
      </Alert>
    );
  }
  return (
    <Alert variant="destructive">
      <strong className="block">Replay does not match the stored decision</strong>
      The recomputed result differs from the stored one in the fields below.
    </Alert>
  );
}

/** What the replay check found: a match with the versions it used, the differences, or why it could not run. */
export function ReplayResult({
  result,
  storedReasons,
}: {
  readonly result: ReplayResultData;
  /** The reasons stored on the decision, which give the replayed codes their staff wording. */
  readonly storedReasons: readonly DecisionReasonView[];
}) {
  return (
    <section
      id={REPLAY_RESULT_ID}
      tabIndex={-1}
      aria-label="Replay result"
      className="flex flex-col gap-4 rounded-lg border border-border bg-muted/40 p-4"
    >
      <FocusOnMount targetId={REPLAY_RESULT_ID} />
      <ReplayVerdict result={result} />

      <div className="flex flex-col gap-1">
        <h3 className="font-display text-[19px] font-semibold">Versions used by the replay</h3>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Product</dt>
            <dd>{result.versions.product}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Rule set</dt>
            <dd>{result.versions.ruleSet}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Scorecard</dt>
            <dd>{result.versions.scorecard}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Engine</dt>
            <dd>{result.engineVersion}</dd>
          </div>
        </dl>
      </div>

      {result.replayed !== null ? (
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-[19px] font-semibold">Replayed result</h3>
          <Snapshot snapshot={result.replayed} storedReasons={storedReasons} />
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-[19px] font-semibold">Stored result</h3>
          <Snapshot snapshot={result.stored} storedReasons={storedReasons} />
        </div>
      )}

      {result.differences.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-[19px] font-semibold">Differences</h3>
          <ul role="list" className="flex flex-col gap-2">
            {result.differences.map((difference) => (
              <li key={difference.field} className="flex flex-col gap-0.5 rounded-md border border-border p-2 text-sm">
                <span className="font-medium">{REPLAY_FIELD_LABELS[difference.field]}</span>
                <span className="break-words">Stored: {difference.stored}</span>
                <span className="break-words">Replayed: {difference.replayed}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
