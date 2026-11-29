import { BOOKING_MESSAGES, type LoanAccountView } from '@whitebank-lending-mvp/core/api';
import { Alert, Fact, FactList, formatCalendarDate, ScheduleTable, SyntheticBadge } from '@whitebank-lending-mvp/ui';
import { PanelCard } from './panel-card';
import { SECTION_IDS } from './section-ids';

export interface LoanAccountPanelProps {
  /** The loan account read of a BOOKED or DISBURSED case: the account, or why the core could not be read. */
  readonly loanAccount: LoanAccountView;
}

const HEADING_ID = SECTION_IDS.loanAccount;
const RELOAD_HINT = 'The case and its booking are not affected. Reload the page to read the account again.';

/**
 * The loan account as the simulated core banking service holds it: account number, value and maturity dates and every
 * schedule line, labelled Simulated. When the core could not be read, the panel names the cause and the account that
 * is booked; the rest of the case page is unaffected. Nothing is calculated here.
 */
export function LoanAccountPanel({ loanAccount }: LoanAccountPanelProps) {
  if (loanAccount.status === 'unavailable') {
    return (
      <PanelCard id={HEADING_ID} title="Loan account">
        <Alert variant="destructive">
          <p className="break-words">{BOOKING_MESSAGES.loanAccountUnavailable(loanAccount.cause, loanAccount.accountNumber)}</p>
          <p className="break-words">{RELOAD_HINT}</p>
        </Alert>
      </PanelCard>
    );
  }

  const { account } = loanAccount;
  return (
    <PanelCard id={HEADING_ID} title="Loan account">
      <FactList>
        <Fact label="Account number">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{account.accountNumber}</span>
            <SyntheticBadge />
          </span>
        </Fact>
        <Fact label="Value date">{formatCalendarDate(account.valueDate)}</Fact>
        <Fact label="Maturity date">{formatCalendarDate(account.maturityDate)}</Fact>
        <Fact label="Instalments">{account.schedule.length}</Fact>
      </FactList>
      <ScheduleTable
        lines={account.schedule}
        provider={account.provider}
        caption={`Repayment schedule, ${account.schedule.length} instalments`}
      />
    </PanelCard>
  );
}
