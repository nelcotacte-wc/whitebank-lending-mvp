import { type BookingAttemptView, bookingAttemptCauseText, BookingAttemptOutcome } from '@whitebank-lending-mvp/core/api';
import { formatInstant } from '@whitebank-lending-mvp/ui';

/** "Attempt 2" with the result and the time, one line each, oldest first. A failed attempt names its cause. */
export function BookingAttempts({ attempts, heading }: { readonly attempts: readonly BookingAttemptView[]; readonly heading: string }) {
  if (attempts.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-semibold">{heading}</h3>
      <ol className="flex flex-col gap-2">
        {attempts.map((attempt) => (
          <li key={attempt.sequence} className="flex min-w-0 flex-col gap-1 rounded-md border border-border p-3 text-sm">
            <span className="break-words font-medium">
              Attempt {attempt.sequence}:{' '}
              {attempt.outcome === BookingAttemptOutcome.Succeeded ? 'succeeded' : `failed, cause ${bookingAttemptCauseText(attempt)}`}
            </span>
            <span className="break-words text-muted-foreground">
              <time dateTime={attempt.createdAt}>{formatInstant(attempt.createdAt)}</time> · {attempt.triggeredBy.displayName} (
              {attempt.triggeredBy.roleLabel})
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
