import { APPLICATION_STATUS_LABELS, type ApplicationStatus, type CaseEventView } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';
import { Badge } from '../primitives/badge';
import { formatInstant } from './format-instant';
import { ATTENTION_PILL, NEGATIVE_PILL, POSITIVE_PILL, type PillTone, WAITING_PILL } from './pill-styles';
import { STATUS_TONES, type StatusTone } from './status-pill';

export interface HistoryTimelineProps {
  readonly events: readonly CaseEventView[];
  readonly className?: string;
}

function statusLabel(status: ApplicationStatus | null): string {
  return status === null ? 'New' : APPLICATION_STATUS_LABELS[status];
}

const TONE_STYLES: Readonly<Record<StatusTone, PillTone>> = {
  ok: POSITIVE_PILL,
  warn: ATTENTION_PILL,
  bad: NEGATIVE_PILL,
  neutral: WAITING_PILL,
};

const toneOf = (status: ApplicationStatus | null): PillTone => (status === null ? WAITING_PILL : TONE_STYLES[STATUS_TONES[status]]);

/**
 * One end of a move: a status pill (dot, icon and label, tone from the status; "New" is neutral). It may wrap on a
 * phone, so it does not use the shared no-wrap pill base (StatusEnd wraps because tests forbid whitespace-nowrap).
 */
function StatusEnd({ status }: { readonly status: ApplicationStatus | null }) {
  const { icon: Icon, className, dotClassName } = toneOf(status);
  return (
    <span
      data-tone={status === null ? 'neutral' : STATUS_TONES[status]}
      className={cn('inline-flex min-w-0 items-center gap-1.5 break-words rounded-full px-2.5 py-1 text-[0.781rem] font-bold', className)}
    >
      <span aria-hidden="true" className={cn('size-1.75 shrink-0 rounded-full', dotClassName)} />
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {statusLabel(status)}
    </span>
  );
}

/** The case history, newest first: who (and their role), when, from and to, and the reason. */
export function HistoryTimeline({ events, className }: HistoryTimelineProps) {
  if (events.length === 0) {
    return <p className={cn('text-sm text-muted-foreground', className)}>No history yet.</p>;
  }
  const newestFirst = [...events].sort((a, b) => b.sequence - a.sequence);
  return (
    <ol className={cn('flex flex-col', className)}>
      {newestFirst.map((event) => (
        <li key={event.sequence} className="relative flex flex-col gap-1.5 pb-5 pl-8 last:pb-0">
          <span aria-hidden="true" className="absolute inset-y-0 left-2 border-l-2 border-border" />
          <span
            aria-hidden="true"
            className={cn('absolute left-0.5 top-1.5 size-3 rounded-full ring-4 ring-card', toneOf(event.toStatus).dotClassName)}
          />
          <p className="flex flex-wrap items-center gap-2 break-words text-sm font-semibold">
            <StatusEnd status={event.fromStatus} />
            <span aria-hidden="true"> → </span>
            <span className="sr-only"> to </span>
            <StatusEnd status={event.toStatus} />
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold">
            <span className="min-w-0 break-words">{event.actor.displayName}</span>
            <Badge>{event.actor.roleLabel}</Badge>
            <time dateTime={event.occurredAt} className="font-mono text-xs font-medium text-muted-foreground">
              {formatInstant(event.occurredAt)}
            </time>
          </div>
          <p className="break-words text-sm">{event.reason}</p>
        </li>
      ))}
    </ol>
  );
}
