import type { ApplicationDetail, DecisionOutcome, DecisionReasonView, SimulatedServiceKey } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase } from '@/test-support/application-fixtures';
import {
  mariaBureauOutageCase,
  mariaKycOutageCase,
  mariaRecheckedCase,
  ramonRecheckedDeclineCase,
  recheckedCase,
} from '@/test-support/recheck-fixtures';

// decision-recheck "Re-check results read plainly", "Re-check found a decline, shown on the page", and the Decision
// summary part of "Re-check from the case page"; automated-decision "Re-checked case page".

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
  recheckAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
  submitBookingAction: vi.fn(),
  checkBookingAction: vi.fn(),
  retryBookingAction: vi.fn(),
  retryDisbursementAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { CaseDetailView } from './case-detail-view';

const KEY = '88888888-8888-4888-8888-888888888888';

afterEach(cleanup);

function show(application: ApplicationDetail, tab: 'overview' | 'decision' = 'decision'): void {
  render(<CaseDetailView application={application} tab={tab} idempotencyKey={KEY} />);
}

function decisionSummary(): HTMLElement {
  return screen.getByRole('region', { name: 'Decision summary' });
}

function earlierRecords(): HTMLElement {
  const list = within(decisionSummary()).getByRole('heading', { name: 'Earlier decision records' }).nextElementSibling;
  if (!(list instanceof HTMLElement)) {
    throw new Error('No list of earlier decision records');
  }
  return list;
}

const DECLINE_REASON: DecisionReasonView = { code: 'KO_SANCTIONS', text: 'Possible match on the simulated sanctions list.' };
const STILL_REFERRED_REASONS: readonly DecisionReasonView[] = [
  { code: 'REF_THIN_FILE', text: 'Thin credit bureau file: 1 trade line.' },
  { code: 'REF_SCORE_BAND', text: 'Score 612 is in the referral band (600–699).' },
];

function recheckWith(service: SimulatedServiceKey, outcome: DecisionOutcome, reasons: readonly DecisionReasonView[]): ApplicationDetail {
  const outage = service === 'credit_bureau' ? mariaBureauOutageCase() : mariaKycOutageCase();
  return recheckedCase(outage, {
    service,
    outcome,
    score: outcome === 'AUTO_DECLINED' ? null : 742,
    grade: outcome === 'AUTO_DECLINED' ? null : 'A',
    reasons,
  });
}

describe('decision-recheck: re-check results read plainly', () => {
  describe('Scenario: Re-check results read plainly', () => {
    it.each([
      ['credit_bureau', 'Credit bureau'],
      ['kyc_aml', 'KYC/AML'],
    ] as const)('reads "%s" AUTO_APPROVED as "<service> re-checked: no referral reasons remain"', (service, label) => {
      show(recheckWith(service, 'AUTO_APPROVED', []));

      expect(within(decisionSummary()).getByText(`${label} re-checked: no referral reasons remain`)).toBeVisible();
    });

    it.each([
      ['credit_bureau', 'Credit bureau'],
      ['kyc_aml', 'KYC/AML'],
    ] as const)('reads "%s" REFERRED as "<service> re-checked: still referred"', (service, label) => {
      show(recheckWith(service, 'REFERRED', STILL_REFERRED_REASONS));

      expect(within(decisionSummary()).getByText(`${label} re-checked: still referred`)).toBeVisible();
    });

    it.each([
      ['credit_bureau', 'Credit bureau'],
      ['kyc_aml', 'KYC/AML'],
    ] as const)('reads "%s" AUTO_DECLINED as "<service> re-checked: found a reason to decline"', (service, label) => {
      show(recheckWith(service, 'AUTO_DECLINED', [DECLINE_REASON]));

      expect(within(decisionSummary()).getByText(`${label} re-checked: found a reason to decline`)).toBeVisible();
    });

    it('follows "still referred" with the reasons that remain', () => {
      show(recheckWith('credit_bureau', 'REFERRED', STILL_REFERRED_REASONS));

      const result = within(decisionSummary()).getByText('Credit bureau re-checked: still referred').closest('div');
      expect(result).toHaveTextContent('Thin credit bureau file: 1 trade line.');
      expect(result).toHaveTextContent('Score 612 is in the referral band (600–699).');
    });

    it('follows "found a reason to decline" with the reason', () => {
      show(recheckWith('kyc_aml', 'AUTO_DECLINED', [DECLINE_REASON]));

      const result = within(decisionSummary()).getByText('KYC/AML re-checked: found a reason to decline').closest('div');
      expect(result).toHaveTextContent('Possible match on the simulated sanctions list.');
    });

    it('lists no reason after "no referral reasons remain"', () => {
      show(recheckWith('credit_bureau', 'AUTO_APPROVED', []));

      const result = within(decisionSummary()).getByText('Credit bureau re-checked: no referral reasons remain').closest('div');
      expect(within(result as HTMLElement).queryByRole('listitem')).not.toBeInTheDocument();
    });

    it.each([
      ['AUTO_APPROVED', []],
      ['REFERRED', STILL_REFERRED_REASONS],
      ['AUTO_DECLINED', [DECLINE_REASON]],
    ] as const)('keeps the status "Referred for review" for a re-check that is %s', (outcome, reasons) => {
      show(recheckWith('credit_bureau', outcome, reasons));

      expect(screen.getAllByText('Referred for review').length).toBeGreaterThan(0);
      expect(screen.queryByText('Auto-approved')).not.toBeInTheDocument();
      expect(screen.queryByText('Declined')).not.toBeInTheDocument();
    });

    it('says in the re-check block that the case stays "Referred for review"', () => {
      show(recheckWith('credit_bureau', 'AUTO_APPROVED', []));

      const result = within(decisionSummary()).getByText('Credit bureau re-checked: no referral reasons remain').closest('div');
      expect(result).toHaveTextContent('Referred for review');
    });

    it('does not word the result line as a status pill', () => {
      show(recheckWith('credit_bureau', 'AUTO_APPROVED', []));

      const line = within(decisionSummary()).getByText('Credit bureau re-checked: no referral reasons remain');
      expect(line.closest('[role="status"]')).toBeNull();
    });
  });
});

describe('automated-decision: re-checked case page', () => {
  describe('Scenario: Re-checked case page', () => {
    it('keeps the banner on "Referred for review" for Maria Santos', () => {
      show(mariaRecheckedCase(), 'overview');

      expect(screen.getAllByText('Referred for review').length).toBeGreaterThan(0);
    });

    it('labels the banner as the automated decision', () => {
      show(mariaRecheckedCase(), 'overview');

      const banner = screen.getByRole('region', { name: 'Decision outcome' });
      expect(within(banner).getByText('Automated decision')).toBeVisible();
    });

    it('shows the result "Credit bureau re-checked: no referral reasons remain"', () => {
      show(mariaRecheckedCase());

      expect(within(decisionSummary()).getByText('Credit bureau re-checked: no referral reasons remain')).toBeVisible();
    });

    it('shows score 742 and grade A from the re-check as the decision summary figures', () => {
      show(mariaRecheckedCase());

      const score = within(decisionSummary()).getByText('Score', { exact: true }).parentElement as HTMLElement;
      const grade = within(decisionSummary()).getByText('Grade', { exact: true }).parentElement as HTMLElement;
      expect(score).toHaveTextContent('742');
      expect(grade).toHaveTextContent('A');
      expect(score).not.toHaveTextContent('Not scored');
    });

    it('shows the credit bureau result from the re-check as answered and labelled "Simulated"', () => {
      show(mariaRecheckedCase());

      const results = within(decisionSummary()).getByRole('heading', { name: 'Service results' }).parentElement as HTMLElement;
      const bureau = within(results).getByText('Credit bureau').closest('li') as HTMLElement;
      expect(within(bureau).getByText('Simulated')).toBeVisible();
      expect(bureau).not.toHaveTextContent(/unavailable/i);
    });

    it('shows the re-check by Paolo Tan, Loan officer, with its time', () => {
      show(mariaRecheckedCase());

      const result = within(decisionSummary()).getByText('Credit bureau re-checked: no referral reasons remain').closest('div');
      expect(result).toHaveTextContent('Paolo Tan');
      expect(result).toHaveTextContent('Loan officer');
      expect(within(result as HTMLElement).getByText(/2026/)).toBeVisible();
    });

    it('lists the earlier record as the automated decision', () => {
      show(mariaRecheckedCase());

      expect(earlierRecords()).toHaveTextContent('Automated decision');
    });

    it('lists the earlier record with the reason "Credit bureau unavailable (simulated outage): routed to manual review."', () => {
      show(mariaRecheckedCase());

      expect(earlierRecords()).toHaveTextContent('Credit bureau unavailable (simulated outage): routed to manual review.');
    });

    it('labels the earlier record\'s credit bureau result "Simulated" and unavailable', () => {
      show(mariaRecheckedCase());

      const bureau = within(earlierRecords()).getByText('Credit bureau').closest('li') as HTMLElement;
      expect(within(bureau).getByText('Simulated')).toBeVisible();
      expect(bureau).toHaveTextContent(/unavailable/i);
    });

    it('lists exactly one earlier record after one re-check', () => {
      show(mariaRecheckedCase());

      expect(within(earlierRecords()).getAllByRole('listitem').filter((item) => item.tagName === 'LI' && item.parentElement === earlierRecords())).toHaveLength(1);
    });

    it('does not list the re-check itself among the earlier records', () => {
      show(mariaRecheckedCase());

      expect(earlierRecords()).not.toHaveTextContent('Re-check of Credit bureau');
    });
  });

  describe('a case never re-checked', () => {
    it('shows no "Latest re-check" block and no earlier records for Joel Reyes', () => {
      show(joelReferredCase());

      expect(screen.queryByRole('heading', { name: 'Latest re-check' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Earlier decision records' })).not.toBeInTheDocument();
    });

    it("shows Joel Reyes's score 612 and grade C from his automated decision", () => {
      show(joelReferredCase());

      expect(decisionSummary()).toHaveTextContent('612');
      expect(within(decisionSummary()).getAllByText('C').length).toBeGreaterThan(0);
    });

    it('shows no "Latest re-check" block while a bureau-outage case waits for its re-check', () => {
      show(mariaBureauOutageCase());

      expect(screen.queryByRole('heading', { name: 'Latest re-check' })).not.toBeInTheDocument();
    });

    it('shows the reason "Credit bureau unavailable" and no score on a bureau-outage case', () => {
      show(mariaBureauOutageCase());

      expect(decisionSummary()).toHaveTextContent('Credit bureau unavailable (simulated outage): routed to manual review.');
      expect(decisionSummary()).toHaveTextContent('Not scored');
    });
  });
});

describe('decision-recheck: re-check found a decline, shown on the page', () => {
  describe('Scenario: Re-check found a decline, shown on the page', () => {
    it("shows the re-check's reason, KO_SANCTIONS's text, for Ramon Cruz", () => {
      show(ramonRecheckedDeclineCase());

      expect(decisionSummary()).toHaveTextContent('Possible match on the simulated sanctions list.');
    });

    it('says the case can only be recommended for a decline', () => {
      show(ramonRecheckedDeclineCase());

      expect(within(decisionSummary()).getByText(/can only be recommended for a decline/i)).toBeVisible();
    });

    it('reads the result as "KYC/AML re-checked: found a reason to decline"', () => {
      show(ramonRecheckedDeclineCase());

      expect(within(decisionSummary()).getByText('KYC/AML re-checked: found a reason to decline')).toBeVisible();
    });

    it('keeps the case "Referred for review", not declined', () => {
      show(ramonRecheckedDeclineCase());

      expect(screen.getAllByText('Referred for review').length).toBeGreaterThan(0);
    });

    it('says nothing about being decline-only after a re-check that did not find a decline', () => {
      show(mariaRecheckedCase());

      expect(screen.queryByText(/can only be recommended for a decline/i)).not.toBeInTheDocument();
    });
  });
});
