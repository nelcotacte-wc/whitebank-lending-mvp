import {
  APPLICATION_STATUS_LABELS,
  type CurrentDecisionView,
  DecisionRecordKind,
  type DecisionRecordSummaryView,
  NOT_SCORED_LABEL,
} from '@whitebank-lending-mvp/core/api';
import { formatInstant, ReasonList, SimulatedBadge, SimulatedNote } from '@whitebank-lending-mvp/ui';
import {
  DECLINE_ONLY_TEXT,
  recheckResultLine,
  recordLabel,
  STATUS_UNCHANGED_TEXT,
} from './recheck-text';
import { availabilityText } from './service-detail-text';

// What the decision summary adds once a case has been re-checked (AIM-27, design D9): the re-check's result line, and
// the records before the current one. A case never re-checked has neither, so its page reads as it always did.

/** Who asked and when: "Paolo Tan (Loan officer) · 29 Nov 2026, 11:00 am (Manila)", or "Decided automatically · …". */
function RecordByLine({ record }: { readonly record: Pick<DecisionRecordSummaryView, 'requestedBy' | 'recordedAt'> }) {
  return (
    <p className="break-words text-sm text-muted-foreground">
      {record.requestedBy
        ? `Re-checked by ${record.requestedBy.displayName} (${record.requestedBy.roleLabel})`
        : 'Decided automatically'}
      {' · '}
      <time dateTime={record.recordedAt} className="font-mono">
        {formatInstant(record.recordedAt)}
      </time>
    </p>
  );
}

/**
 * The current decision when it is a re-check: the result in words ("Credit bureau re-checked: no referral reasons
 * remain"), the reasons that remain, who asked and when. It is never worded as a status, and a decline is said to be
 * decline-only. Nothing for the automated decision.
 */
export function RecheckResult({ current }: { readonly current: CurrentDecisionView }) {
  if (current.kind !== DecisionRecordKind.Recheck || current.recheckedService === null) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2 rounded-md border-2 border-info p-3">
      <h3 className="font-semibold">Latest re-check</h3>
      <p className="break-words font-semibold">{recheckResultLine(current.recheckedService, current.outcome)}</p>
      {current.reasons.length > 0 ? <ReasonList reasons={current.reasons} /> : null}
      {current.outcome === 'AUTO_DECLINED' ? <p className="break-words text-sm">{DECLINE_ONLY_TEXT}</p> : null}
      <RecordByLine record={current} />
      <p className="break-words text-sm">{STATUS_UNCHANGED_TEXT}</p>
      <SimulatedNote>The re-check used a simulated service. Its result is under Service results below.</SimulatedNote>
    </div>
  );
}

function EarlierRecord({ record }: { readonly record: DecisionRecordSummaryView }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-md border border-border p-3">
      <p className="break-words font-semibold">{recordLabel(record)}</p>
      <RecordByLine record={record} />
      <p className="break-words text-sm">
        {APPLICATION_STATUS_LABELS[record.outcome]} ·{' '}
        {record.score === null ? NOT_SCORED_LABEL : `Score ${record.score}${record.grade ? `, grade ${record.grade}` : ''}`}
      </p>
      {record.reasons.length > 0 ? <ReasonList reasons={record.reasons} /> : null}
      <ul role="list" className="flex flex-col gap-1">
        {record.services.map((result) => (
          <li key={result.service} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="min-w-0 break-words font-medium">{result.serviceName}</span>
            <SimulatedBadge />
            <span className="min-w-0 break-words">{availabilityText(result)}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** The records before the current one, newest first. Nothing when the current decision is the only record. */
export function EarlierDecisionRecords({
  records,
  currentId,
}: {
  readonly records: readonly DecisionRecordSummaryView[];
  readonly currentId: string;
}) {
  const earlier = records.filter(({ id }) => id !== currentId);
  if (earlier.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-semibold">Earlier decision records</h3>
      <ul role="list" className="flex flex-col gap-2">
        {earlier.map((record) => (
          <EarlierRecord key={record.id} record={record} />
        ))}
      </ul>
    </div>
  );
}
