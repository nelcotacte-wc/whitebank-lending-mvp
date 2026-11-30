import type { ApplicationDetail, ApproverDecisionView, RecommendationView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  joelDisbursedCase,
  joelReferredCase,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  NO_CASE_ACTIONS,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

// automated-decision "The outcome banner shows its reasons" / "...is labelled as the automated decision" and
// credit-approval "The case header shows the decision a person made", as the whole case page renders them.

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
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

const KEY = '33333333-3333-4333-8333-333333333333';
const SIMULATED_OUTCOME_NOTE = 'Decided using simulated bureau and screening results.';

const COUNTER_OFFER: RecommendationView = {
  id: '7e000000-0000-4000-8000-000000003001',
  sequence: 1,
  decision: 'counter_offer',
  amount: '120000.00',
  tenorMonths: 36,
  matchesAutomated: false,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  note: 'Lower instalment fits his take-home pay.',
  recommender: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
  createdAt: '2026-03-02T03:00:00.000Z',
};

const ON_AUTOMATED_TERMS: RecommendationView = {
  ...COUNTER_OFFER,
  decision: 'approve',
  amount: '160000.00',
  tenorMonths: 24,
  matchesAutomated: true,
  reasonCode: null,
  reasonText: null,
  note: null,
};

const DECLINE_RECOMMENDATION: RecommendationView = {
  ...COUNTER_OFFER,
  decision: 'decline',
  amount: null,
  tenorMonths: null,
  matchesAutomated: false,
};

const APPROVAL: ApproverDecisionView = {
  id: '7e000000-0000-4000-8000-000000004001',
  recommendationId: COUNTER_OFFER.id,
  decision: 'approve',
  amount: '120000.00',
  tenorMonths: 36,
  grade: 'C',
  authority: { maxAmount: '250000.00', grades: ['A', 'B', 'C'] },
  reasonCode: null,
  reasonText: null,
  note: null,
  approver: { displayName: 'Rina Aquino', roleLabel: 'Approver' },
  createdAt: '2026-03-03T03:00:00.000Z',
};

const BEN_DECLINE: ApproverDecisionView = {
  ...APPROVAL,
  id: '7e000000-0000-4000-8000-000000004002',
  decision: 'decline',
  amount: null,
  tenorMonths: null,
  grade: null,
  authority: null,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  approver: { displayName: 'Ben Castro', roleLabel: 'Approver' },
};

const RETURN: ApproverDecisionView = { ...BEN_DECLINE, id: '7e000000-0000-4000-8000-000000004003', decision: 'return', reasonCode: null, reasonText: null };

afterEach(cleanup);

function renderCase(application: ApplicationDetail, tab: 'overview' | 'decision' = 'overview') {
  return render(<CaseDetailView application={{ ...application, actions: NO_CASE_ACTIONS }} tab={tab} idempotencyKey={KEY} />);
}

const banner = () => screen.getByRole('region', { name: 'Decision outcome' });

function header(): HTMLElement {
  const element = document.querySelector('header');
  if (!element) {
    throw new Error('The case page has no header');
  }
  return element;
}

function personLine(): string | null {
  const term = within(header()).queryByText('Decision by a person', { selector: 'dt' });
  return term?.nextElementSibling?.textContent ?? null;
}

describe('automated-decision: The outcome banner shows its reasons (case page)', () => {
  it('Referred case: lists both reasons with their codes inside the banner and never says "See the reasons below"', () => {
    renderCase(joelReferredCase());

    expect(within(banner()).getByRole('heading', { level: 2, name: 'Referred for review' })).toBeVisible();
    const items = within(banner()).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Thin credit bureau file: 1 trade line.REF_THIN_FILE',
      'Score 612 is in the referral band (600–699).REF_SCORE_BAND',
    ]);
    expect(document.body).not.toHaveTextContent('See the reasons below');
  });

  it('Referred case: the banner comes before every panel, so the reasons come before any other panel', () => {
    renderCase(joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }));

    for (const section of screen.getAllByRole('region')) {
      if (section !== banner()) {
        expect(banner().compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    }
  });

  it('Referred case: the decision summary keeps its Reasons list with both reasons', () => {
    renderCase(joelReferredCase(), 'decision');

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    const heading = within(summary).getByRole('heading', { level: 3, name: 'Reasons' });
    const list = heading.nextElementSibling as HTMLElement;
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Thin credit bureau file: 1 trade line.REF_THIN_FILE',
      'Score 612 is in the referral band (600–699).REF_SCORE_BAND',
    ]);
  });

  it('Referred case: the reasons are listed once in the banner and once in the summary, no more', () => {
    renderCase(joelReferredCase());
    renderCase(joelReferredCase(), 'decision');

    expect(screen.getAllByText('Thin credit bureau file: 1 trade line.')).toHaveLength(2);
    expect(screen.getAllByText('REF_SCORE_BAND')).toHaveLength(2);
  });

  it('Declined case: lists the sanctions reason with its code under "Auto-declined", and none of Joel\'s', () => {
    renderCase(ramonDeclinedCase());

    expect(within(banner()).getByRole('heading', { name: 'Auto-declined' })).toBeVisible();
    expect(within(banner()).getByText('Possible match on the simulated sanctions list.')).toBeVisible();
    expect(within(banner()).getByText('KO_SANCTIONS')).toBeVisible();
    expect(within(banner()).getAllByRole('listitem')).toHaveLength(1);
    expect(banner()).not.toHaveTextContent('See the reasons below');
  });

  it('Declined case: shows "Not scored" as its score line and keeps the simulated-results note', () => {
    renderCase(ramonDeclinedCase());

    expect(within(banner()).getByText('Not scored')).toBeVisible();
    expect(within(banner()).getByText(SIMULATED_OUTCOME_NOTE)).toBeVisible();
  });

  it('Approved case: the banner has the score line and no reasons list, and the summary still says nothing triggered', () => {
    renderCase(mariaApprovedCase());
    renderCase(mariaApprovedCase(), 'decision');

    expect(within(banner()).getByRole('heading', { name: 'Auto-approved' })).toBeVisible();
    expect(within(banner()).getByText('Score 742, grade A')).toBeVisible();
    expect(within(banner()).queryByRole('list')).not.toBeInTheDocument();
    expect(within(banner()).queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByText('No reasons: nothing triggered a referral or a decline.')).toBeVisible();
  });

  it('Approved case: a reason the API sends with an approval is not listed in the banner', () => {
    const maria = mariaApprovedCase();
    renderCase({
      ...maria,
      decision: { ...maria.decision, reasons: [{ code: 'REF_THIN_FILE', text: 'Thin credit bureau file: 1 trade line.' }] },
    });

    expect(within(banner()).queryByRole('list')).not.toBeInTheDocument();
  });

  it('Reason text from the API is shown as text, never as markup', () => {
    const joel = joelReferredCase();
    renderCase({
      ...joel,
      decision: { ...joel.decision, reasons: [{ code: 'REF_THIN_FILE', text: '<img src=x onerror=alert(1)> thin file' }] },
    });

    expect(banner().querySelector('img')).toBeNull();
    expect(within(banner()).getByText('<img src=x onerror=alert(1)> thin file')).toBeVisible();
  });
});

describe('automated-decision: The outcome banner is labelled as the automated decision (case page)', () => {
  function finishedJoel(): ApplicationDetail {
    return joelDisbursedCase({ recommendations: [COUNTER_OFFER], approverDecisions: [APPROVAL] });
  }

  it('Finished F2 case: labels the banner "Automated decision", outside the heading, over "Referred for review"', () => {
    renderCase(finishedJoel());

    const heading = within(banner()).getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent(/^Referred for review$/);
    const label = within(banner()).getByText('Automated decision');
    expect(heading).not.toContainElement(label);
    expect(within(banner()).getByText('Score 612, grade C')).toBeVisible();
    expect(within(banner()).getByText(SIMULATED_OUTCOME_NOTE)).toBeVisible();
  });

  it('Finished F2 case: the page has no other heading called "Automated decision"', () => {
    renderCase(finishedJoel());

    expect(screen.queryByRole('heading', { name: /Automated decision/ })).not.toBeInTheDocument();
  });

  it.each([
    ['AUTO_APPROVED', mariaApprovedCase],
    ['REFERRED', joelReferredCase],
    ['AUTO_DECLINED', ramonDeclinedCase],
  ] as const)('carries the label on an %s banner too, with the heading text unchanged', (_outcome, build) => {
    renderCase(build());

    expect(within(banner()).getByText('Automated decision')).toBeVisible();
    expect(within(banner()).getByRole('heading', { level: 2 })).not.toHaveTextContent('Automated decision');
  });
});

describe('credit-approval: The case header shows the decision a person made (case page)', () => {
  it('Recommended decline: "Recommended by Paolo Tan: a decline. An approver decides next."', () => {
    renderCase(joelReferredCase({ status: 'RECOMMENDED', recommendations: [DECLINE_RECOMMENDATION] }));

    expect(personLine()).toBe('Recommended by Paolo Tan: a decline. An approver decides next.');
  });

  it('Recommended on the automated terms: no counter-offer wording', () => {
    renderCase(joelReferredCase({ status: 'RECOMMENDED', recommendations: [ON_AUTOMATED_TERMS] }));

    expect(personLine()).toBe('Recommended by Paolo Tan: ₱160,000.00 over 24 months. An approver decides next.');
  });

  it('Recommended counter-offer: the line is in the header under the status, not in the banner', () => {
    renderCase(joelReferredCase({ status: 'RECOMMENDED', recommendations: [COUNTER_OFFER] }));

    expect(personLine()).toBe('Recommended by Paolo Tan: ₱120,000.00 over 36 months, a counter-offer. An approver decides next.');
    expect(banner()).not.toHaveTextContent('Recommended by');
    const pill = within(header()).getByText('Recommended');
    expect(pill.compareDocumentPosition(within(header()).getByText('Decision by a person')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Approved on the recommended terms: "Approved by Rina Aquino: ₱160,000.00 over 24 months." with no counter-offer wording', () => {
    renderCase(
      joelReferredCase({
        status: 'APPROVED',
        recommendations: [{ ...ON_AUTOMATED_TERMS, id: COUNTER_OFFER.id }],
        approverDecisions: [{ ...APPROVAL, amount: '160000.00', tenorMonths: 24 }],
      }),
    );

    expect(personLine()).toBe('Approved by Rina Aquino: ₱160,000.00 over 24 months.');
    expect(header()).not.toHaveTextContent('counter-offer');
  });

  it('Approver declined: "Declined by Ben Castro: Affordability." with the reason label alone', () => {
    renderCase(joelReferredCase({ status: 'DECLINED', recommendations: [COUNTER_OFFER], approverDecisions: [BEN_DECLINE] }));

    expect(personLine()).toBe('Declined by Ben Castro: Affordability.');
    expect(header()).not.toHaveTextContent('a lower instalment');
  });

  it.each(['APPROVED', 'OFFER_ACCEPTED', 'BOOKING_PENDING_CHECK', 'BOOKED', 'BOOKING_FAILED', 'DISBURSED'] as const)(
    'Approved counter-offer stays in the header through %s',
    (status) => {
      renderCase(joelReferredCase({ status, recommendations: [COUNTER_OFFER], approverDecisions: [APPROVAL] }));

      expect(personLine()).toBe('Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer.');
    },
  );

  it('Approved counter-offer, carried to disbursement: the banner still reads "Referred for review", labelled automated', () => {
    renderCase(joelDisbursedCase({ recommendations: [COUNTER_OFFER], approverDecisions: [APPROVAL] }));

    expect(within(banner()).getByRole('heading', { name: 'Referred for review' })).toBeVisible();
    expect(within(banner()).getByText('Automated decision')).toBeVisible();
    expect(banner()).not.toHaveTextContent('Approved by');
  });

  it.each([
    ['Maria Santos auto-approved', mariaApprovedCase],
    ['Maria Santos with her offer accepted', mariaOfferAcceptedCase],
    ['Maria Santos pending check', mariaPendingCheckCase],
    ['Maria Santos booked', mariaBookedCase],
    ['Maria Santos booking failed', () => mariaBookingFailedCase([])],
    ['Ramon Cruz auto-declined', ramonDeclinedCase],
    ['Joel Reyes referred and not yet recommended', joelReferredCase],
  ])('Automated outcomes show no person\'s decision: %s', (_name, build) => {
    renderCase(build());

    expect(personLine()).toBeNull();
    expect(screen.queryByText('Decision by a person')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Approved by|Recommended by|Declined by/);
  });

  it('a case returned to the loan officer shows no person\'s decision until a new recommendation exists', () => {
    renderCase(joelReferredCase({ status: 'REFERRED', recommendations: [COUNTER_OFFER], approverDecisions: [RETURN] }));

    expect(personLine()).toBeNull();
  });

  it('a decline after an earlier return shows the decline, not the return', () => {
    renderCase(
      joelReferredCase({
        status: 'DECLINED',
        recommendations: [COUNTER_OFFER],
        approverDecisions: [BEN_DECLINE, RETURN],
      }),
    );

    expect(personLine()).toBe('Declined by Ben Castro: Affordability.');
  });

  it('shows an approval whose recommendation is not in the list without counter-offer wording', () => {
    renderCase(
      joelReferredCase({
        status: 'APPROVED',
        recommendations: [],
        approverDecisions: [{ ...APPROVAL, recommendationId: '7e000000-0000-4000-8000-00000000ffff' }],
      }),
    );

    expect(personLine()).toBe('Approved by Rina Aquino: ₱120,000.00 over 36 months.');
  });

  it('keeps centavos exact for an amount beyond what a float can hold', () => {
    renderCase(
      joelReferredCase({
        status: 'APPROVED',
        recommendations: [{ ...COUNTER_OFFER, amount: '9007199254740993.01' }],
        approverDecisions: [{ ...APPROVAL, amount: '9007199254740993.01' }],
      }),
    );

    expect(personLine()).toBe('Approved by Rina Aquino: ₱9,007,199,254,740,993.01 over 36 months, a counter-offer.');
  });

  it('shows a name from the API as text, never as markup', () => {
    renderCase(
      joelReferredCase({
        status: 'APPROVED',
        recommendations: [COUNTER_OFFER],
        approverDecisions: [{ ...APPROVAL, approver: { displayName: '<b>Rina</b> Aquino', roleLabel: 'Approver' } }],
      }),
    );

    expect(header().querySelector('b')).toBeNull();
    expect(personLine()).toBe('Approved by <b>Rina</b> Aquino: ₱120,000.00 over 36 months, a counter-offer.');
  });
});
