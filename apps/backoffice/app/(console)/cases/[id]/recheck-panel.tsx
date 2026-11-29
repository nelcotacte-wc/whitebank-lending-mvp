'use client';

import { type ApplicationDetail, RECHECK_SERVICE_LABELS, type SimulatedServiceKey } from '@whitebank-lending-mvp/core/api';
import { Button, ConfirmDialog, SimulatedNote } from '@whitebank-lending-mvp/ui';
import { startTransition, useActionState, useRef, useState } from 'react';
import { recheckAction } from './actions';
import { useReportingAction } from './case-notices';
import { PanelCard } from './panel-card';
import { RECHECK_BUTTON_LABELS, RECHECK_SERVICE_IN_SENTENCE } from './recheck-text';
import { ReviewProblemAlert, useFocusHeadingWhilePending } from './review-fields';
import { INITIAL_REVIEW_STATE } from './review-state';
import { SECTION_IDS } from './section-ids';

export interface RecheckPanelProps {
  readonly application: ApplicationDetail;
  /** Generated when the page renders, so a double submit or a retry after a network error sends the same key. */
  readonly idempotencyKey: string;
}

const HEADING_ID = SECTION_IDS.recheck;

/**
 * The loan officer's way back from a provider outage: one button per simulated service the API says may be re-checked
 * now (`actions.recheck`). The panel works out nothing: whether a re-check is allowed, and what it finds, are the API's.
 * Pressing a button asks for confirmation first, Cancel sends nothing, and a refusal (the service still down, a stale
 * page) stays in the panel in the API's words.
 */
export function RecheckPanel({ application, idempotencyKey }: RecheckPanelProps) {
  const [state, formAction, isPending] = useActionState(useReportingAction(recheckAction, 'recheck'), INITIAL_REVIEW_STATE);
  const formRef = useRef<HTMLFormElement>(null);
  const [confirming, setConfirming] = useState<SimulatedServiceKey | null>(null);
  // Which service was sent, so its button can say what is happening while the send is pending.
  const [sending, setSending] = useState<SimulatedServiceKey | null>(null);
  // The dialog keeps its text while it closes, so it never flashes empty.
  const [lastAsked, setLastAsked] = useState<SimulatedServiceKey>(application.actions.recheck[0] ?? 'credit_bureau');

  useFocusHeadingWhilePending(isPending, HEADING_ID);

  function ask(service: SimulatedServiceKey): void {
    setLastAsked(service);
    setConfirming(service);
  }

  function send(): void {
    const form = formRef.current;
    if (!form) {
      return;
    }
    // The service is a hidden field set from `confirming`, which is still the chosen one at this point.
    const data = new FormData(form);
    setSending(confirming);
    setConfirming(null);
    startTransition(() => {
      formAction(data);
    });
  }

  const asked = confirming ?? lastAsked;

  return (
    <PanelCard id={HEADING_ID} title="Re-check after an outage">
      <p className="break-words text-sm">
        {application.actions.recheck.map((service) => RECHECK_SERVICE_LABELS[service]).join(' and ')} (simulated) did not
        answer when this case was decided, so it was referred. Re-check asks the service again. The automated decision is
        kept, and the answer is added to the case as a new record.
      </p>
      <SimulatedNote>The answer comes from a simulated service, not a real provider.</SimulatedNote>

      {state.problem && !isPending ? <ReviewProblemAlert problem={state.problem} caseId={application.id} /> : null}

      <form
        ref={formRef}
        noValidate
        aria-label="Re-check"
        aria-busy={isPending}
        className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap"
        onSubmit={(event) => event.preventDefault()}
      >
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
        <input type="hidden" name="applicationId" value={application.id} />
        <input type="hidden" name="version" value={application.version} />
        <input type="hidden" name="service" value={confirming ?? ''} />
        {application.actions.recheck.map((service) => (
          <Button
            key={service}
            type="button"
            variant="accent"
            disabled={isPending}
            className="w-full sm:w-auto"
            onClick={() => ask(service)}
          >
            {isPending && sending === service ? 'Re-checking…' : RECHECK_BUTTON_LABELS[service]}
          </Button>
        ))}
      </form>

      <ConfirmDialog
        open={confirming !== null}
        title={`Re-check ${RECHECK_SERVICE_IN_SENTENCE[asked]}?`}
        confirmLabel="Confirm re-check"
        onConfirm={send}
        onCancel={() => setConfirming(null)}
      >
        <p>
          This asks the simulated {RECHECK_SERVICE_LABELS[asked].replace('Credit bureau', 'credit bureau')} service again for {application.applicant.displayName}.
        </p>
        <p>The answer is added as a new decision record. The automated decision is kept, and the case stays Referred for review.</p>
        <p>If the service is still down, nothing is changed and you can try again later.</p>
      </ConfirmDialog>
    </PanelCard>
  );
}
