import type { RecordsAgreeView, RecordsComparisonView } from '@whitebank-lending-mvp/core/api';
import { SimulatedNote } from '@whitebank-lending-mvp/ui';
import { PanelCard } from './panel-card';
import { SECTION_IDS } from './section-ids';

export interface RecordsAgreePanelProps {
  /** The three comparisons of a BOOKED or DISBURSED case, as the API computed them. */
  readonly recordsAgree: RecordsAgreeView;
}

const HEADING_ID = SECTION_IDS.recordsAgree;

/** Why a comparison that could not be made says nothing about agreement (the API sends it as null). */
const NOT_COMPARED = {
  offerAndLoanAccount: 'Not compared: the loan account could not be read from core banking (simulated). Reload the page to try again.',
  payoutAndLoanAccount: 'Not compared: no payout has been made yet.',
} as const;

function Comparison({ label, comparison, notCompared }: {
  readonly label: string;
  readonly comparison: RecordsComparisonView | null;
  readonly notCompared?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border p-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{comparison ? comparison.text : notCompared}</dd>
    </div>
  );
}

/**
 * Whether the records agree: decision or approved terms against the offer, the offer against the loan account, and the
 * payout against the loan account. Each reads "Agrees" or "Differs: " and the differing fields, as the API worded it;
 * a comparison the API could not make is said so, not shown as agreeing. Due dates are never compared.
 */
export function RecordsAgreePanel({ recordsAgree }: RecordsAgreePanelProps) {
  return (
    <PanelCard id={HEADING_ID} title="Records agree">
      <SimulatedNote>Compared with the simulated core banking and disbursement records</SimulatedNote>
      <dl className="flex flex-col gap-3">
        <Comparison label="Decision or approved terms and the offer" comparison={recordsAgree.decisionAndOffer} />
        <Comparison
          label="Offer and the loan account"
          comparison={recordsAgree.offerAndLoanAccount}
          notCompared={NOT_COMPARED.offerAndLoanAccount}
        />
        <Comparison
          label="Payout and the loan account"
          comparison={recordsAgree.payoutAndLoanAccount}
          notCompared={NOT_COMPARED.payoutAndLoanAccount}
        />
      </dl>
      <p className="break-words text-sm text-muted-foreground">
        Amounts, rates and every schedule line&apos;s instalment, principal part and interest part are compared. Due dates are not.
      </p>
    </PanelCard>
  );
}
