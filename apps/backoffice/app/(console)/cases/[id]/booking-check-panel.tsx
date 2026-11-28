'use client';

import { type ApplicationDetail, BOOKING_MESSAGES } from '@whitebank-lending-mvp/core/api';
import { Alert, Badge, Fact, FactList, formatInstant, Money, offerInstalmentsText, SimulatedNote } from '@whitebank-lending-mvp/ui';
import { checkBookingAction } from './actions';
import { BookingStepForm } from './booking-step-form';
import { checkConfirmationText } from './booking-text';
import { PanelCard } from './panel-card';

export interface BookingCheckPanelProps {
  /** A BOOKING_PENDING_CHECK case: it carries the booking and the offer. */
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const HEADING_ID = 'booking-check-heading';
const NOT_THE_MAKER_LINE = 'A loan operations supervisor other than the maker must check this booking.';

/**
 * The booking waiting for its check: who prepared it, the figures, the net proceeds and the synthetic destination.
 * A supervisor other than the maker (`actions.checkBooking`) can book and disburse behind a confirmation; the maker
 * sees no action, only the rule.
 */
export function BookingCheckPanel({ application, idempotencyKey }: BookingCheckPanelProps) {
  const { booking, offer, actions } = application;
  if (booking === null) {
    return null;
  }

  return (
    <PanelCard id={HEADING_ID} title="Booking pending check">
      <SimulatedNote>Core banking and disbursement are simulated. Nothing real is booked or paid.</SimulatedNote>
      <FactList>
        <Fact label="Prepared by">
          {booking.maker.displayName}
        </Fact>
        <Fact label="Submitted">
          <time dateTime={booking.createdAt}>{formatInstant(booking.createdAt)}</time>
        </Fact>
        {offer ? (
          <>
            <Fact label="Amount">
              <Money amount={offer.amount} /> over {offer.tenorMonths} months
            </Fact>
            <Fact label="Instalments">{offerInstalmentsText(offer)}</Fact>
          </>
        ) : null}
        <Fact label="Processing fee">
          <Money amount={booking.processingFee} />
        </Fact>
        <Fact label="Net proceeds">
          <Money amount={booking.netProceeds} />
        </Fact>
        <Fact label="Destination account">
          <span className="flex flex-wrap items-center gap-2">
            <span>{booking.destinationAccount}</span>
            <Badge variant="outline">Synthetic</Badge>
          </span>
        </Fact>
      </FactList>

      {actions.checkBooking && offer ? (
        <BookingStepForm
          applicationId={application.id}
          version={application.version}
          idempotencyKey={idempotencyKey}
          action={checkBookingAction}
          formLabel="Check booking"
          headingId={HEADING_ID}
          actionLabel="Check and book"
          pendingLabel="Booking…"
          dialogTitle="Check this booking?"
          confirmLabel="Confirm and book"
          dialogBody={<p>{checkConfirmationText(offer, booking)}</p>}
        />
      ) : (
        <Alert variant="info">
          <p className="break-words">{booking.viewerIsMaker ? BOOKING_MESSAGES.selfCheck : NOT_THE_MAKER_LINE}</p>
        </Alert>
      )}
    </PanelCard>
  );
}
