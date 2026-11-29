'use client';

import { type ApplicationDetail, BOOKING_MESSAGES } from '@whitebank-lending-mvp/core/api';
import { Alert, BookingFigures, Fact, FactList, formatInstant, Money, SimulatedNote, SyntheticBadge } from '@whitebank-lending-mvp/ui';
import { checkBookingAction } from './actions';
import { BookingStepForm } from './booking-step-form';
import { checkConfirmationText } from './booking-text';
import { PanelCard } from './panel-card';
import { SECTION_IDS } from './section-ids';

export interface BookingCheckPanelProps {
  /** A BOOKING_PENDING_CHECK case: it carries the booking and the offer. */
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const HEADING_ID = SECTION_IDS.bookingCheck;
const NOT_THE_MAKER_LINE = 'A loan operations supervisor other than the maker must check this booking.';
const FIGURES_MISSING_LINE =
  'The offer figures for this booking are missing, so it cannot be checked here. Reload the page; if this stays, tell an administrator.';

/**
 * What the viewer can do with the booking: check it (`actions.checkBooking`, behind a confirmation), or read why not.
 * The maker and any other viewer get a line, never an action. A check the API allows but whose offer is missing gets
 * a problem, not the non-maker line, which would be untrue. The booking's own fee and net proceeds still show.
 */
function CheckAction({ application, idempotencyKey }: BookingCheckPanelProps) {
  const { booking, offer, actions } = application;
  if (booking === null) {
    return null;
  }
  if (!actions.checkBooking) {
    return (
      <Alert variant="info">
        <p className="break-words">{booking.viewerIsMaker ? BOOKING_MESSAGES.selfCheck : NOT_THE_MAKER_LINE}</p>
      </Alert>
    );
  }
  if (offer === null) {
    return (
      <Alert variant="destructive">
        <p className="break-words">{FIGURES_MISSING_LINE}</p>
      </Alert>
    );
  }
  return (
    <BookingStepForm
      applicationId={application.id}
      version={application.version}
      idempotencyKey={idempotencyKey}
      action={checkBookingAction}
      actionKind="check-booking"
      formLabel="Check booking"
      headingId={HEADING_ID}
      actionLabel="Check, book and disburse"
      pendingLabel="Booking…"
      dialogTitle="Book and disburse this loan?"
      confirmLabel="Confirm and book"
      dialogBody={<p>{checkConfirmationText(offer, booking)}</p>}
    />
  );
}

/**
 * The booking waiting for its check: who prepared it, the figures, the net proceeds and the synthetic destination.
 * A supervisor other than the maker (`actions.checkBooking`) can book and disburse behind a confirmation; the maker
 * sees no action, only the rule.
 */
export function BookingCheckPanel({ application, idempotencyKey }: BookingCheckPanelProps) {
  const { booking, offer } = application;
  if (booking === null) {
    return null;
  }

  return (
    <PanelCard id={HEADING_ID} title="Booking pending check">
      <SimulatedNote>Core banking and disbursement are simulated. Nothing real is booked or paid.</SimulatedNote>
      <FactList>
        <Fact label="Prepared by">{booking.maker.displayName}</Fact>
        <Fact label="Submitted">
          <time dateTime={booking.createdAt} className="font-mono">{formatInstant(booking.createdAt)}</time>
        </Fact>
      </FactList>
      {offer ? (
        <BookingFigures offer={offer} processingFee={booking.processingFee} netProceeds={booking.netProceeds} />
      ) : (
        <FactList>
          <Fact label="Processing fee">
            <Money amount={booking.processingFee} />
          </Fact>
          <Fact label="Net proceeds">
            <Money amount={booking.netProceeds} />
          </Fact>
        </FactList>
      )}
      <FactList>
        <Fact label="Destination account">
          <span className="flex flex-wrap items-center gap-2">
            <span>{booking.destinationAccount}</span>
            <SyntheticBadge />
          </span>
        </Fact>
      </FactList>
      <CheckAction application={application} idempotencyKey={idempotencyKey} />
    </PanelCard>
  );
}
