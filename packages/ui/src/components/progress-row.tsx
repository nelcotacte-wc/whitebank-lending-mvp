import { ApplicationStatus } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';

export type ProgressStepKey = 'decision' | 'review' | 'offer' | 'booking' | 'payout';
export type ProgressStepState = 'done' | 'current' | 'stopped' | 'todo';

export interface ProgressStep {
  readonly key: ProgressStepKey;
  readonly label: string;
  readonly state: ProgressStepState;
  /** The state in words, so colour is never the only signal. */
  readonly word: string;
}

const LABELS: Readonly<Record<ProgressStepKey, string>> = {
  decision: 'Decision',
  review: 'Review',
  offer: 'Offer',
  booking: 'Booking',
  payout: 'Payout',
};

const WORDS: Readonly<Record<ProgressStepState, string>> = {
  done: 'done',
  current: 'current',
  stopped: 'stopped',
  todo: 'not yet reached',
};

const MARKS: Readonly<Record<ProgressStepState, string>> = { done: '✓', current: '●', stopped: '✕', todo: '' };

/** Where a status sits: the step it is on, and whether that step is current or stopped. null: no step is on it. */
interface Position {
  readonly at: ProgressStepKey | null;
  readonly stopped: boolean;
  /** Every step is done. */
  readonly complete?: boolean;
  /** The case is one that went through review whatever its history says. */
  readonly review?: boolean;
}

function positionOf(status: ApplicationStatus): Position {
  switch (status) {
    case ApplicationStatus.AutoApproved:
    case ApplicationStatus.Approved:
      return { at: 'offer', stopped: false };
    case ApplicationStatus.Referred:
    case ApplicationStatus.Recommended:
      return { at: 'review', stopped: false, review: true };
    case ApplicationStatus.OfferAccepted:
    case ApplicationStatus.BookingPendingCheck:
      return { at: 'booking', stopped: false };
    case ApplicationStatus.BookingFailed:
      return { at: 'booking', stopped: true };
    case ApplicationStatus.Booked:
      return { at: 'payout', stopped: false };
    case ApplicationStatus.Disbursed:
      return { at: null, stopped: false, complete: true };
    case ApplicationStatus.AutoDeclined:
      return { at: 'decision', stopped: true };
    case ApplicationStatus.Declined:
      return { at: 'review', stopped: true, review: true };
    case ApplicationStatus.Draft:
    case ApplicationStatus.Submitted:
      return { at: null, stopped: false };
  }
  // A status the API adds later has no row yet: no current step.
  return { at: null, stopped: false };
}

/**
 * The steps of a case and the state of each (design D5). Review is listed only for a case that went through
 * review: the history has an entry from or to REFERRED (`wentThroughReview`), or the status is itself in review.
 * An auto-declined case lists Decision alone. A status with no row (a draft, say) has no current step.
 */
export function progressSteps(status: ApplicationStatus, wentThroughReview: boolean): readonly ProgressStep[] {
  const position = positionOf(status);
  const keys: readonly ProgressStepKey[] =
    status === ApplicationStatus.AutoDeclined
      ? ['decision']
      : wentThroughReview || position.review
        ? ['decision', 'review', 'offer', 'booking', 'payout']
        : ['decision', 'offer', 'booking', 'payout'];
  const atIndex = position.at === null ? -1 : keys.indexOf(position.at);
  return keys.map((key, index): ProgressStep => {
    let state: ProgressStepState;
    if (position.complete) state = 'done';
    else if (atIndex === -1) state = 'todo';
    else if (index < atIndex) state = 'done';
    else if (index === atIndex) state = position.stopped ? 'stopped' : 'current';
    else state = 'todo';
    return { key, label: LABELS[key], state, word: WORDS[state] };
  });
}

const STEP_CLASSES: Readonly<Record<ProgressStepState, string>> = {
  done: 'border-border bg-card text-foreground',
  current: 'border-primary bg-primary text-primary-foreground',
  stopped: 'border-destructive bg-destructive-soft text-destructive',
  todo: 'border-dashed border-border bg-transparent text-muted-foreground',
};

export interface ProgressRowProps {
  readonly status: ApplicationStatus;
  /** Whether the case's history has an entry from or to REFERRED. */
  readonly wentThroughReview: boolean;
  readonly className?: string;
}

/** The case's progress as a row of steps, each marked and named in words as well as colour. */
export function ProgressRow({ status, wentThroughReview, className }: ProgressRowProps) {
  const steps = progressSteps(status, wentThroughReview);
  return (
    <ol aria-label="Case progress" className={cn('m-0 flex list-none flex-wrap gap-1.5 p-0', className)}>
      {steps.map((step) => (
        <li
          key={step.key}
          aria-current={step.state === 'current' || step.state === 'stopped' ? 'step' : undefined}
          className={cn('inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[0.8125rem] font-bold', STEP_CLASSES[step.state])}
        >
          {MARKS[step.state] === '' ? null : <span aria-hidden="true">{MARKS[step.state]}</span>}
          {step.label}
          <span className="sr-only">: {step.word}</span>
        </li>
      ))}
    </ol>
  );
}
