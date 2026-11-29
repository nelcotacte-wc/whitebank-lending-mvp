import type { LoanAccountView } from '@whitebank-lending-mvp/core/api';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoanAccountPanel } from './loan-account-panel';

// console-ux "Dates and money read the same way everywhere": account numbers use a monospaced face.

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
    schedule: [{ instalmentNumber: 1, dueDate: '2026-12-15', instalment: '5253.33', principalPart: '3333.33', interestPart: '1920.00' }],
    provider: 'Simulated core banking',
    simulated: true,
  },
};

describe('LoanAccountPanel type', () => {
  it('shows the loan account number in a monospaced face', () => {
    render(<LoanAccountPanel loanAccount={AVAILABLE} />);

    expect(screen.getByText('SIM-LA-000321')).toHaveClass('font-mono');
  });
});
