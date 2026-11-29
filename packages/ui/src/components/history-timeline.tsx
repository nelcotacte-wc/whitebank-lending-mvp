import { APPLICATION_STATUS_LABELS, type ApplicationStatus, type CaseEventView } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';
import { Badge } from '../primitives/badge';
import { formatInstant } from './format-instant';

export interface HistoryTimelineProps {
  readonly events: readonly CaseEventView[];
  readonly className?: string;
}

function statusLabel(status: ApplicationStatus | null): string {
  return status === null ? 'New' : APPLICATION_STATUS_LABELS[status];
}

/** The case history, newest first: who (and their role), when, from and to, and the reason. */
export function HistoryTimeline({ events, className }: HistoryTimelineProps) {
  if (events.length === 0) {
    return <p className={cn('text-sm text-muted-foreground', className)}>No history yet.</p>;
  }
  const newestFirst = [...events].sort((a, b) => b.sequence - a.sequence);
  return (
    <ol className={cn('flex flex-col gap-3', className)}>
      {newestFirst.map((event) => (
        <li key={event.sequence} className="flex flex-col gap-1 rounded-md border border-border p-3">
          <p className="break-words text-sm font-semibold">
            {statusLabel(event.fromStatus)}
            <span aria-hidden="true"> → </span>
            <span className="sr-only"> to </span>
            {statusLabel(event.toStatus)}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="min-w-0 break-words">{event.actor.displayName}</span>
            <Badge>{event.actor.roleLabel}</Badge>
          </div>
          <time dateTime={event.occurredAt} className="font-mono text-sm text-muted-foreground">
            {formatInstant(event.occurredAt)}
          </time>
          <p className="break-words text-sm">{event.reason}</p>
        </li>
      ))}
    </ol>
  );
}
