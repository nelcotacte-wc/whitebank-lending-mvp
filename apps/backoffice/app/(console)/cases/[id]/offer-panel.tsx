'use client';

import type { ApplicationDetail } from '@whitebank-lending-mvp/core/api';
import { REVIEW_MESSAGES } from '@whitebank-lending-mvp/core/api';
import { Alert, Button, ConfirmDialog, formatInstant, OfferFigures, SimulatedNote } from '@whitebank-lending-mvp/ui';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { acceptOfferAction, prepareOfferAction } from './actions';
import { AcceptanceSummary } from './acceptance-summary';
import { useReportingAction } from './case-notices';
import { acceptanceConfirmationText, differsFromRequestText } from './offer-text';
import { PanelCard } from './panel-card';
import {
  describedBy,
  FieldMessage,
  ReviewProblemAlert,
  useFocusHeadingWhilePending,
} from './review-fields';
import { INITIAL_REVIEW_STATE, fieldMessage } from './review-state';
import { SECTION_IDS } from './section-ids';

export interface OfferPanelProps {
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const HEADING_ID = SECTION_IDS.offer;
const ACCEPTED_FIELD_ID = 'offer-borrower-accepted';
const ACCEPTED_ERROR_ID = 'offer-borrower-accepted-error';
const NO_OFFER_YET = 'No offer has been prepared yet. A loan officer prepares it from the core banking quote.';

/**
 * The offer of an approved or auto-approved case, and (read-only) of a case past acceptance. The loan officer
 * prepares it (the API asks the simulated core banking service for the figures), then records the borrower's
 * acceptance behind a confirmation that shows the figures. The panel only offers what `actions` allows.
 */
export function OfferPanel({ application, idempotencyKey }: OfferPanelProps) {
  const { offer, acceptance, actions } = application;
  const [prepareState, prepareAction, isPreparing] = useActionState(useReportingAction(prepareOfferAction, 'prepare-offer'), INITIAL_REVIEW_STATE);
  const [acceptState, acceptFormAction, isAccepting] = useActionState(useReportingAction(acceptOfferAction, 'accept-offer'), INITIAL_REVIEW_STATE);
  const formRef = useRef<HTMLFormElement>(null);
  const [borrowerAccepted, setBorrowerAccepted] = useState(false);
  const [missingStatement, setMissingStatement] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const pending = isPreparing || isAccepting;
  const statementError = missingStatement
    ? REVIEW_MESSAGES.borrowerAcceptedRequired
    : isAccepting
      ? undefined
      : fieldMessage(acceptState, 'borrowerAccepted');

  // The API's field error for the statement arrives after the send: put the focus on it.
  useEffect(() => {
    if (fieldMessage(acceptState, 'borrowerAccepted')) {
      document.getElementById(ACCEPTED_FIELD_ID)?.focus();
    }
  }, [acceptState]);
  useFocusHeadingWhilePending(pending, HEADING_ID);

  function review(): void {
    if (!borrowerAccepted) {
      setMissingStatement(true);
      document.getElementById(ACCEPTED_FIELD_ID)?.focus();
      return;
    }
    setMissingStatement(false);
    setConfirming(true);
  }

  function send(): void {
    const form = formRef.current;
    if (!form) {
      return;
    }
    const data = new FormData(form);
    setConfirming(false);
    startTransition(() => {
      acceptFormAction(data);
    });
  }

  const difference = offer ? differsFromRequestText(offer.differenceFromRequest) : null;

  return (
    <PanelCard id={HEADING_ID} title="Offer">
      {!offer ? (
        <>
          {actions.prepareOffer ? (
            <SimulatedNote>
              The offer figures come from the simulated core banking service. Nothing is calculated on this page.
            </SimulatedNote>
          ) : (
            <p className="break-words text-sm text-muted-foreground">{NO_OFFER_YET}</p>
          )}
          {prepareState.problem && !isPreparing ? (
            <ReviewProblemAlert problem={prepareState.problem} caseId={application.id} />
          ) : null}
          {actions.prepareOffer ? (
            <form action={prepareAction} aria-label="Prepare offer" aria-busy={isPreparing}>
              <input type="hidden" name="applicationId" value={application.id} />
              <Button type="submit" variant="accent" disabled={isPreparing} className="w-full sm:w-auto">
                {isPreparing ? 'Preparing offer…' : 'Prepare offer'}
              </Button>
            </form>
          ) : null}
        </>
      ) : (
        <>
          <OfferFigures offer={offer} />
          {offer.differenceFromRequest ? (
            <Alert variant="info">
              <p className="break-words">{offer.differenceFromRequest.text}</p>
            </Alert>
          ) : null}
          <p className="break-words text-sm text-muted-foreground">
            Prepared by {offer.preparedBy.displayName} ({offer.preparedBy.roleLabel}) ·{' '}
            <time dateTime={offer.preparedAt} className="font-mono">{formatInstant(offer.preparedAt)}</time>
          </p>
        </>
      )}

      {acceptance ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Acceptance</h3>
          <div className="rounded-md border border-border p-3">
            <AcceptanceSummary acceptance={acceptance} />
          </div>
        </div>
      ) : null}

      {offer && actions.acceptOffer ? (
        <>
          {acceptState.problem && !isAccepting ? (
            <ReviewProblemAlert problem={acceptState.problem} caseId={application.id} />
          ) : null}
          <form
            ref={formRef}
            noValidate
            aria-label="Record acceptance"
            aria-busy={isAccepting}
            className="flex w-full max-w-2xl flex-col gap-4"
            onSubmit={(event) => event.preventDefault()}
          >
            <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
            <input type="hidden" name="applicationId" value={application.id} />
            <input type="hidden" name="version" value={application.version} />
            <div className="flex min-w-0 flex-col gap-2">
              {/* One label around the checkbox and its text, so the whole row is the tap target. */}
              <label
                htmlFor={ACCEPTED_FIELD_ID}
                className="flex min-h-touch cursor-pointer items-center gap-3 rounded-md p-2 text-sm font-medium"
              >
                <input
                  id={ACCEPTED_FIELD_ID}
                  type="checkbox"
                  name="borrowerAccepted"
                  value="true"
                  checked={borrowerAccepted}
                  aria-invalid={statementError ? true : undefined}
                  aria-describedby={describedBy(statementError && ACCEPTED_ERROR_ID)}
                  className="size-6 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
                  onChange={(event) => {
                    setBorrowerAccepted(event.target.checked);
                    setMissingStatement(false);
                  }}
                />
                <span className="min-w-0 break-words leading-snug">The borrower accepted this offer.</span>
              </label>
              <FieldMessage id={ACCEPTED_ERROR_ID}>{statementError}</FieldMessage>
            </div>
            <Button type="button" variant="accent" disabled={isAccepting} className="w-full sm:w-auto" onClick={review}>
              {isAccepting ? 'Recording acceptance…' : 'Record acceptance and e-signature'}
            </Button>
          </form>

          <ConfirmDialog
            open={confirming}
            title="Record acceptance and e-signature?"
            confirmLabel="Confirm acceptance"
            onConfirm={send}
            onCancel={() => setConfirming(false)}
          >
            <p>{acceptanceConfirmationText(offer)}</p>
            {difference ? <p>{difference}</p> : null}
            <p>Recording that {application.applicant.displayName} accepted this offer.</p>
            <p>The e-signature is simulated; nothing real is signed.</p>
          </ConfirmDialog>
        </>
      ) : null}
    </PanelCard>
  );
}
