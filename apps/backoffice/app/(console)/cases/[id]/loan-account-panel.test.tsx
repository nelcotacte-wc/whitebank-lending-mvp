import type { LoanAccountView, OfferScheduleLineView } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoanAccountPanel } from './loan-account-panel';

function scheduleOf(count: number): readonly OfferScheduleLineView[] {
  return Array.from({ length: count }, (_, index) => {
    const last = index === count - 1;
    return {
      instalmentNumber: index + 1,
      dueDate: last ? '2029-12-15' : '2026-12-15',
      instalment: last ? '5253.45' : '5253.33',
      principalPart: last ? '3333.45' : '3333.33',
      interestPart: '1920.00',
    };
  });
}

const AVAILABLE: LoanAccountView = {
  status: 'available',
  account: {
    accountNumber: 'SIM-LA-000321',
    principal: '120000.00',
    tenorMonths: 36,
    monthlyAddOnRatePercent: '1.6000',
    processingFeeRatePercent: '2.0000',
    interest: '69120.00',
    totalOfPayments: '189120.00',
    processingFee: '2400.00',
    valueDate: '2026-12-15',
    maturityDate: '2029-12-15',
    schedule: scheduleOf(36),
    provider: 'Simulated core banking',
    simulated: true,
  },
};

describe('LoanAccountPanel with the account', () => {
  it('shows the account number, the value and maturity dates and the schedule labelled Simulated', () => {
    render(<LoanAccountPanel loanAccount={AVAILABLE} />);

    const panel = screen.getByRole('region', { name: 'Loan account' });
    expect(within(panel).getByText('SIM-LA-000321')).toBeVisible();
    expect(within(panel).getByText('Value date').parentElement).toHaveTextContent('15 Dec 2026');
    expect(within(panel).getByText('Maturity date').parentElement).toHaveTextContent('15 Dec 2029');
    expect(within(panel).getByText('Simulated')).toBeVisible();
    expect(within(panel).getByText('Simulated core banking')).toBeVisible();
  });

  it('labels the loan account number "Synthetic"', () => {
    render(<LoanAccountPanel loanAccount={AVAILABLE} />);

    const number = within(screen.getByRole('region', { name: 'Loan account' })).getByText('Account number').parentElement as HTMLElement;
    expect(number).toHaveTextContent('SIM-LA-000321');
    expect(number).toHaveTextContent('Synthetic');
  });

  it('says no instalments were returned when the account has no schedule lines', () => {
    const account = AVAILABLE.status === 'available' ? AVAILABLE.account : null;
    render(<LoanAccountPanel loanAccount={{ status: 'available', account: { ...(account as NonNullable<typeof account>), schedule: [] } }} />);

    expect(screen.getByText('No instalments were returned by the simulated core banking service.')).toBeVisible();
    expect(screen.queryByRole('table', { hidden: true })).not.toBeInTheDocument();
  });

  it('lists all 36 lines, the last one with its own due date and amounts', () => {
    render(<LoanAccountPanel loanAccount={AVAILABLE} />);

    const rows = within(screen.getByRole('table', { name: 'Repayment schedule, 36 instalments' })).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(36);
    expect(rows[0]).toHaveTextContent('₱5,253.33');
    expect(rows[34]).toHaveTextContent('₱5,253.33');
    expect(rows[35]).toHaveTextContent('15 Dec 2029');
    expect(rows[35]).toHaveTextContent('₱5,253.45');
    expect(rows[35]).toHaveTextContent('₱3,333.45');
    expect(rows[35]).toHaveTextContent('₱1,920.00');
  });
});

describe('LoanAccountPanel when the core could not be read', () => {
  it('Core holds no record of the booked account (page part): words a core that holds no record of the account as the API package words it', () => {
    render(<LoanAccountPanel loanAccount={{ status: 'unavailable', cause: 'not_found', accountNumber: 'SIM-LA-000321' }} />);

    expect(screen.getByRole('alert')).toHaveTextContent('core banking (simulated) holds no record of account SIM-LA-000321');
  });

  it.each(['outage', 'timeout'] as const)('names the %s cause and the booked account, with no schedule', (cause) => {
    render(<LoanAccountPanel loanAccount={{ status: 'unavailable', cause, accountNumber: 'SIM-LA-000321' }} />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      `Loan account details are unavailable right now: core banking (simulated) is unavailable (${cause}). The account SIM-LA-000321 is booked.`,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Reload the page');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
