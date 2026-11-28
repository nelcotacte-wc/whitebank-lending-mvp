import { recordsComparisonText, type RecordsAgreeView, type RecordsComparisonView } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RecordsAgreePanel } from './records-agree-panel';

const AGREES: RecordsComparisonView = { agrees: true, differingFields: [], text: 'Agrees' };

function differs(...fields: RecordsComparisonView['differingFields'][number][]): RecordsComparisonView {
  return { agrees: false, differingFields: fields, text: recordsComparisonText(fields) };
}

const ALL_AGREE: RecordsAgreeView = { decisionAndOffer: AGREES, offerAndLoanAccount: AGREES, payoutAndLoanAccount: AGREES };

function rowOf(label: string): HTMLElement {
  const term = screen.getByText(label);
  return term.parentElement as HTMLElement;
}

describe('RecordsAgreePanel', () => {
  it('reads "Agrees" for all three comparisons', () => {
    render(<RecordsAgreePanel recordsAgree={ALL_AGREE} />);

    expect(screen.getByRole('region', { name: 'Records agree' })).toBeVisible();
    for (const label of ['Decision or approved terms and the offer', 'Offer and the loan account', 'Payout and the loan account']) {
      expect(rowOf(label)).toHaveTextContent('Agrees');
    }
  });

  it('shows a payout that differs as "Differs: amount" and the other two as agreeing', () => {
    render(<RecordsAgreePanel recordsAgree={{ ...ALL_AGREE, payoutAndLoanAccount: differs('amount') }} />);

    expect(rowOf('Payout and the loan account')).toHaveTextContent('Differs: amount');
    expect(rowOf('Decision or approved terms and the offer')).toHaveTextContent('Agrees');
    expect(rowOf('Offer and the loan account')).toHaveTextContent('Agrees');
  });

  it('names a differing schedule line part in staff words', () => {
    render(<RecordsAgreePanel recordsAgree={{ ...ALL_AGREE, offerAndLoanAccount: differs('interest', 'schedule.36.principalPart') }} />);

    expect(rowOf('Offer and the loan account')).toHaveTextContent('Differs: interest, instalment 36, principal part');
  });

  it('says the offer and account were not compared when the core could not be read, rather than "Agrees"', () => {
    render(<RecordsAgreePanel recordsAgree={{ ...ALL_AGREE, offerAndLoanAccount: null }} />);

    expect(rowOf('Offer and the loan account')).toHaveTextContent('Not compared: the loan account could not be read');
    expect(rowOf('Offer and the loan account')).not.toHaveTextContent('Agrees');
  });

  it('says no payout has been made when there is none to compare', () => {
    render(<RecordsAgreePanel recordsAgree={{ ...ALL_AGREE, payoutAndLoanAccount: null }} />);

    expect(rowOf('Payout and the loan account')).toHaveTextContent('Not compared: no payout has been made yet.');
  });

  it('labels the comparison as simulated and says due dates are not compared', () => {
    render(<RecordsAgreePanel recordsAgree={ALL_AGREE} />);

    const panel = screen.getByRole('region', { name: 'Records agree' });
    expect(within(panel).getByText('Simulated')).toBeVisible();
    expect(panel).toHaveTextContent('Due dates are not.');
  });
});
