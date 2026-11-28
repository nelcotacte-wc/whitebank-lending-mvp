'use client';

import { type ApplicationDetail, BOOKING_MESSAGES, DecisionOutcome } from '@whitebank-lending-mvp/core/api';
import { Badge, Fact, FactList, Input, Label, Money, offerInstalmentsText, SimulatedNote } from '@whitebank-lending-mvp/ui';
import { useEffect, useState } from 'react';
import { submitBookingAction } from './actions';
import { BookingStepForm } from './booking-step-form';
import { DESTINATION_ACCOUNT_PATTERN, submitConfirmationText } from './booking-text';
import { PanelCard } from './panel-card';
import { describedBy, Field, FieldMessage } from './review-fields';
import { fieldMessage, type ReviewActionState } from './review-state';

export interface BookingPanelProps {
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const HEADING_ID = 'booking-heading';
const DESTINATION_ID = 'booking-destination';
const DESTINATION_ERROR_ID = 'booking-destination-error';
const DESTINATION_HINT_ID = 'booking-destination-hint';

function ChecklistItem({ done, children }: { readonly done: boolean; readonly children: string }) {
  return (
    <li className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
      <span className="font-semibold">{done ? 'Done:' : 'Not done:'}</span>
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

function DestinationField({
  state,
  pending,
  value,
  localError,
  onChange,
}: {
  readonly state: ReviewActionState;
  readonly pending: boolean;
  readonly value: string;
  readonly localError: string | undefined;
  readonly onChange: (value: string) => void;
}) {
  const apiError = fieldMessage(state, 'destinationAccount');
  const error = localError ?? (pending ? undefined : apiError);
  // The API's field error arrives after the send: put the focus on the field.
  useEffect(() => {
    if (apiError) {
      document.getElementById(DESTINATION_ID)?.focus();
    }
  }, [apiError, state]);

  return (
    <Field>
      <Label htmlFor={DESTINATION_ID} className="flex flex-wrap items-center gap-2">
        Destination account <Badge variant="outline">Synthetic</Badge>
      </Label>
      <Input
        id={DESTINATION_ID}
        name="destinationAccount"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(DESTINATION_HINT_ID, error && DESTINATION_ERROR_ID)}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={DESTINATION_HINT_ID} className="break-words text-sm text-muted-foreground">
        A synthetic settlement account of 10 to 16 digits. No real account is used.
      </p>
      <FieldMessage id={DESTINATION_ERROR_ID}>{error}</FieldMessage>
    </Field>
  );
}

/**
 * The booking panel of an OFFER_ACCEPTED case, for loan operations: the pre-booking checklist, the offer's figures
 * with the net proceeds, the synthetic destination, and "Submit booking for check" behind a confirmation. Shown only
 * when the case's `actions.submitBooking` is set; the API decides every rule.
 */
export function BookingPanel({ application, idempotencyKey }: BookingPanelProps) {
  const { offer, acceptance, decision } = application;
  const [destination, setDestination] = useState('');
  const [localError, setLocalError] = useState<string | undefined>(undefined);
  const autoApproved = decision.outcome === DecisionOutcome.AutoApproved;
  const typed = destination.trim();

  function review(): boolean {
    if (!DESTINATION_ACCOUNT_PATTERN.test(typed)) {
      setLocalError(BOOKING_MESSAGES.destinationAccountInvalid);
      document.getElementById(DESTINATION_ID)?.focus();
      return false;
    }
    setLocalError(undefined);
    return true;
  }

  return (
    <PanelCard id={HEADING_ID} title="Booking">
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">Before booking</h3>
        <ul role="list" className="flex flex-col gap-1">
          <ChecklistItem done>{autoApproved ? 'Auto-approved' : 'Approved'}</ChecklistItem>
          <ChecklistItem done={acceptance !== null}>Offer accepted</ChecklistItem>
          <ChecklistItem done={acceptance !== null}>
            {acceptance
              ? `Signed with the simulated e-signature, reference ${acceptance.signatureReference}`
              : 'Signed with the simulated e-signature'}
          </ChecklistItem>
        </ul>
      </div>

      {offer ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Figures to book</h3>
          <SimulatedNote>Quoted by core banking</SimulatedNote>
          <FactList>
            <Fact label="Amount">
              <Money amount={offer.amount} /> over {offer.tenorMonths} months
            </Fact>
            <Fact label="Instalments">{offerInstalmentsText(offer)}</Fact>
            <Fact label="Processing fee">
              <Money amount={offer.processingFee} />
            </Fact>
            <Fact label="Net proceeds"><Money amount={offer.netProceeds} /></Fact>
          </FactList>
        </div>
      ) : null}

      <BookingStepForm
        applicationId={application.id}
        version={application.version}
        idempotencyKey={idempotencyKey}
        action={submitBookingAction}
        formLabel="Submit booking"
        headingId={HEADING_ID}
        actionLabel="Submit booking for check"
        pendingLabel="Submitting booking…"
        dialogTitle="Submit booking for check?"
        confirmLabel="Confirm submit"
        dialogBody={
          offer ? <p>{submitConfirmationText(application.applicant.displayName, offer, typed)}</p> : <p>Submit this booking for check.</p>
        }
        onReview={review}
      >
        {({ state, pending }) => (
          <DestinationField
            state={state}
            pending={pending}
            value={destination}
            localError={localError}
            onChange={(value) => {
              setDestination(value);
              setLocalError(undefined);
            }}
          />
        )}
      </BookingStepForm>
    </PanelCard>
  );
}
