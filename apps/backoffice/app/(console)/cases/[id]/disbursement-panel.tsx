'use client';

import { type ApplicationDetail, ApplicationStatus, BookingAttemptKind } from '@whitebank-lending-mvp/core/api';
import { Alert, Badge, Fact, FactList, formatInstant, Money, SimulatedNote } from '@whitebank-lending-mvp/ui';
import { retryDisbursementAction } from './actions';
import { BookingAttempts } from './booking-attempts';
import { BookingStepForm } from './booking-step-form';
import {
  attemptsOfKind,
  latestAttempt,
  payoutStatusText,
  RETRY_DISBURSEMENT_CONFIRMATION,
  retryDisbursementConfirmationText,
} from './booking-text';
import { PanelCard } from './panel-card';

export interface DisbursementPanelProps {
  /** A BOOKED or DISBURSED case. */
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const HEADING_ID = 'disbursement-heading';

/** Whether the case page has a disbursement section: a booked case (payout pending or failed) and a disbursed one. */
export function showsDisbursementPanel(application: Pick<ApplicationDetail, 'status' | 'disbursement'>): boolean {
  return application.status === ApplicationStatus.Booked || application.disbursement !== null;
}

/**
 * The payout. A disbursed case shows the reference, the net amount, the fee deducted, the synthetic destination
 * and the time, labelled Simulated. A booked case reads "Booked, not yet disbursed" (the latest payout attempt
 * failed) or "Booked, payout not started" (none was made) with the cause, every attempt, and, only when the API
 * allows it (`actions.retryDisbursement`), "Retry disbursement" behind a confirmation.
 */
export function DisbursementPanel({ application, idempotencyKey }: DisbursementPanelProps) {
  const { disbursement, booking, actions } = application;

  if (disbursement !== null) {
    return (
      <PanelCard id={HEADING_ID} title="Disbursement">
        <SimulatedNote>{disbursement.provider}</SimulatedNote>
        <FactList>
          <Fact label="Reference">{disbursement.reference}</Fact>
          <Fact label="Net amount">
            <Money amount={disbursement.netAmount} />
          </Fact>
          <Fact label="Processing fee deducted">
            <Money amount={disbursement.processingFeeDeducted} />
          </Fact>
          <Fact label="Destination account">
            <span className="flex flex-wrap items-center gap-2">
              <span>{disbursement.destinationAccount}</span>
              <Badge variant="outline">Synthetic</Badge>
            </span>
          </Fact>
          <Fact label="Disbursed">
            <time dateTime={disbursement.disbursedAt}>{formatInstant(disbursement.disbursedAt)}</time>
          </Fact>
          {booking ? <Fact label="Prepared by">{booking.maker.displayName}</Fact> : null}
          {booking?.checker ? <Fact label="Checked by">{booking.checker.displayName}</Fact> : null}
        </FactList>
      </PanelCard>
    );
  }

  const status = payoutStatusText(latestAttempt(booking, BookingAttemptKind.Disburse));
  return (
    <PanelCard id={HEADING_ID} title="Disbursement">
      <SimulatedNote>Disbursement is simulated. No money has moved.</SimulatedNote>
      <Alert variant="info">
        <p className="break-words">
          {`${status.label}. ${status.message}`}
        </p>
      </Alert>
      {booking ? (
        <FactList>
          <Fact label="Prepared by">{booking.maker.displayName}</Fact>
          {booking.checker ? <Fact label="Checked by">{booking.checker.displayName}</Fact> : null}
        </FactList>
      ) : null}
      <BookingAttempts attempts={attemptsOfKind(booking, BookingAttemptKind.Disburse)} heading="Payout attempts" />
      {actions.retryDisbursement && booking ? (
        <BookingStepForm
          applicationId={application.id}
          version={application.version}
          idempotencyKey={idempotencyKey}
          action={retryDisbursementAction}
          formLabel="Retry disbursement"
          headingId={HEADING_ID}
          actionLabel="Retry disbursement"
          pendingLabel="Retrying disbursement…"
          dialogTitle="Retry disbursement?"
          confirmLabel="Confirm retry"
          dialogBody={
            <>
              <p>{retryDisbursementConfirmationText(booking)}</p>
              <p>{RETRY_DISBURSEMENT_CONFIRMATION}</p>
            </>
          }
        />
      ) : null}
    </PanelCard>
  );
}
