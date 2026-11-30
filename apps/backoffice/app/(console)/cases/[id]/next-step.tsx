import { ApplicationStatus, ROLE_LABELS, Role } from '@whitebank-lending-mvp/core/api';
import { CasePanel } from '@whitebank-lending-mvp/ui';
import type { ReactNode } from 'react';

/** The wrapper of the role's action panel(s): the "Next step · <role>" eyebrow above them, in the rail. */
export function NextStep({
  roleLabel,
  showEyebrow = true,
  children,
}: {
  readonly roleLabel?: string | undefined;
  /** False when the panels only hold read-only information the role owns: the wrapper stays so the panels keep their place. */
  readonly showEyebrow?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {showEyebrow ? (
        <p className="m-0 text-[0.78rem] font-bold text-muted-foreground">{roleLabel === undefined ? 'Next step' : `Next step · ${roleLabel}`}</p>
      ) : null}
      {children}
    </div>
  );
}

export interface NextStepCardData {
  readonly kind: 'waiting' | 'blocked' | 'closed';
  /** Small text above the title: who acts next for a waiting card ("Next step · Approver"), "Closed" for a closed one. A blocked card (no action will move the case) says "Needs escalation". */
  readonly eyebrow: string;
  readonly title: string;
  readonly text: string;
}

export interface NextStepCardInput {
  readonly status: ApplicationStatus;
  /** The role has an action panel for this case (the panels in shown-panels.ts). */
  readonly hasActionPanel: boolean;
  /** The case is approved and an offer is already prepared, so it waits for the borrower's acceptance. */
  readonly offerPrepared?: boolean;
  /** An approved case without an offer where the viewer is the loan officer yet may not prepare one: the case has no terms to offer. */
  readonly noTermsToOffer?: boolean;
  /** For BOOKING_FAILED and BOOKED: whether a retry can help (the latest attempt ended `unavailable`; see `retryHelps`). Without it a retry is assumed possible. */
  readonly retryHelps?: boolean;
}

const CLOSED_STATUSES: readonly ApplicationStatus[] = [ApplicationStatus.Declined, ApplicationStatus.AutoDeclined, ApplicationStatus.Disbursed];

function waiting(actor: Role, title: string, text: string): NextStepCardData {
  return { kind: 'waiting', eyebrow: `Next step · ${ROLE_LABELS[actor]}`, title, text };
}

/**
 * The extra card of the "Next step" area, or null when the role has an action panel for the case (the panel
 * is the next step). A closed case shows the Closed card to every role, even one with a panel on it. An open case
 * the role cannot act on shows what it waits for, from the status machine in docs/architecture/05.
 */
export function nextStepCard({ status, hasActionPanel, offerPrepared = false, noTermsToOffer = false, retryHelps = true }: NextStepCardInput): NextStepCardData | null {
  if (CLOSED_STATUSES.includes(status)) {
    return { kind: 'closed', eyebrow: 'Closed', title: 'Closed', text: 'No further action is needed.' };
  }
  if (hasActionPanel) return null;
  switch (status) {
    case ApplicationStatus.Referred:
      return waiting(Role.LoanOfficer, 'Waiting for a recommendation', 'A loan officer reviews this case and recommends approve, counter-offer or decline.');
    case ApplicationStatus.Recommended:
      return waiting(Role.Approver, 'Waiting for an approver', 'An approver with enough authority decides next.');
    case ApplicationStatus.AutoApproved:
    case ApplicationStatus.Approved:
      if (offerPrepared) {
        return waiting(Role.LoanOfficer, 'Waiting for acceptance', 'A loan officer records the borrower’s acceptance of the offer.');
      }
      return noTermsToOffer
        ? { kind: 'blocked', eyebrow: 'Needs attention', title: 'No offer can be prepared', text: 'This case has no terms to offer, so no offer can be prepared for it.' }
        : waiting(Role.LoanOfficer, 'Waiting for an offer', 'No offer has been prepared yet. A loan officer prepares it once the case has terms to offer.');
    case ApplicationStatus.OfferAccepted:
      return waiting(Role.LoanOperations, 'Waiting for booking', 'Loan operations submits the booking for a check. A supervisor other than the maker checks it, which books the loan and pays out.');
    case ApplicationStatus.BookingPendingCheck:
      return waiting(Role.LoanOperationsSupervisor, 'Waiting for the booking check', 'A loan operations supervisor other than the maker checks the booking before any payout.');
    case ApplicationStatus.BookingFailed:
      if (!retryHelps) {
        return { kind: 'blocked', eyebrow: 'Needs escalation', title: 'Booking failed, retry will not help', text: 'A retry will not help. The cause is under Booking failed; escalate this case.' };
      }
      return waiting(Role.LoanOperations, 'Waiting for a retry', 'Loan operations retries the booking.');
    case ApplicationStatus.Booked:
      if (!retryHelps) {
        return { kind: 'blocked', eyebrow: 'Needs escalation', title: 'Payout failed, retry will not help', text: 'A retry will not help. The cause is under Disbursement; escalate this case.' };
      }
      return waiting(Role.LoanOperations, 'Waiting for payout', 'Loan operations retries the payout.');
    case ApplicationStatus.Draft:
    case ApplicationStatus.Submitted:
    case ApplicationStatus.Declined:
    case ApplicationStatus.AutoDeclined:
    case ApplicationStatus.Disbursed:
      return null;
  }
}

/** The waiting or closed card of `nextStepCard`, as a panel of the rail. */
export function NextStepCard({ card }: { readonly card: NextStepCardData }) {
  return (
    <CasePanel id={`${card.kind}-heading`} title={card.title} {...(card.kind !== 'closed' ? { eyebrow: card.eyebrow } : {})}>
      <p className="m-0 text-[0.906rem] leading-relaxed">{card.text}</p>
    </CasePanel>
  );
}
