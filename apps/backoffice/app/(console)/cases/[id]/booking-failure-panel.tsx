'use client';

import { type ApplicationDetail, BOOKING_EXCEPTION_LABELS, BookingAttemptKind } from '@whitebank-lending-mvp/core/api';
import { Alert, Fact, FactList, SimulatedNote } from '@whitebank-lending-mvp/ui';
import { retryBookingAction } from './actions';
import { BookingAttempts } from './booking-attempts';
import { BookingStepForm } from './booking-step-form';
import { attemptsOfKind, bookingFailureMessage, latestAttempt, RETRY_BOOKING_CONFIRMATION } from './booking-text';
import { PanelCard } from './panel-card';
import { SECTION_IDS } from './section-ids';

export interface BookingFailurePanelProps {
  /** A BOOKING_FAILED case. */
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const HEADING_ID = SECTION_IDS.bookingFailure;

/**
 * Why the booking failed, in the words for its cause, and every attempt with its cause and time. "Retry booking" is
 * shown only when the API says it can help (`actions.retryBooking`: loan operations, cause `unavailable`), behind a
 * confirmation. A refusal or a mismatch shows the message and no action.
 */
export function BookingFailurePanel({ application, idempotencyKey }: BookingFailurePanelProps) {
  const { booking, actions } = application;
  const attempts = attemptsOfKind(booking, BookingAttemptKind.Book);

  return (
    <PanelCard id={HEADING_ID} title={BOOKING_EXCEPTION_LABELS.booking_failed}>
      <SimulatedNote>Core banking is simulated. No real account was opened.</SimulatedNote>
      <Alert variant="destructive">
        <p className="break-words">{bookingFailureMessage(latestAttempt(booking, BookingAttemptKind.Book))}</p>
      </Alert>
      {booking ? (
        <FactList>
          <Fact label="Prepared by">{booking.maker.displayName}</Fact>
          {booking.checker ? <Fact label="Checked by">{booking.checker.displayName}</Fact> : null}
        </FactList>
      ) : null}
      <BookingAttempts attempts={attempts} heading="Attempts" />
      {actions.retryBooking ? (
        <BookingStepForm
          applicationId={application.id}
          version={application.version}
          idempotencyKey={idempotencyKey}
          action={retryBookingAction}
          actionKind="retry-booking"
          formLabel="Retry booking"
          headingId={HEADING_ID}
          actionLabel="Retry booking"
          pendingLabel="Retrying booking…"
          dialogTitle="Retry booking?"
          confirmLabel="Confirm retry"
          dialogBody={<p>{RETRY_BOOKING_CONFIRMATION}</p>}
        />
      ) : null}
    </PanelCard>
  );
}
