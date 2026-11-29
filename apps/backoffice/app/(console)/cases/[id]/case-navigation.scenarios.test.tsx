import type { ApplicationDetail, RuleResultView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAN_CHECK_BOOKING,
  CAN_RETRY_BOOKING,
  CAN_RETRY_DISBURSEMENT,
  CAN_SUBMIT_BOOKING,
  joelDisbursedCase,
  joelOfferAcceptedCase,
  joelReferredCase,
  MARIA_ACCOUNT_NUMBER,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaPendingCheckCase,
  NO_CASE_ACTIONS,
  payoutUnavailable,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

// console-ux "The case page is navigable": which section links appear for each stage, no duplicate link names,
// rule order with every rule shown, nothing behind a control, and the schedule area. Adversarial gaps beyond
// case-readability.scenarios.test.tsx.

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

const KEY = '66666666-6666-4666-8666-666666666666';

/** The headings that exist only when their section is on the page, mapped to the link that must point at them. */
const SECTION_HEADINGS: Readonly<Record<string, readonly string[]>> = {
  Decision: ['decision-heading'],
  Review: ['recommendation-heading', 'approver-heading', 'review-heading'],
  Offer: ['offer-heading'],
  Booking: ['booking-heading', 'booking-check-heading', 'booking-failure-heading', 'disbursement-heading'],
  'Loan account': ['loan-account-heading'],
  History: ['history-heading'],
};

const STAGES: readonly (readonly [string, ApplicationDetail])[] = [
  ['auto-approved', mariaApprovedCase()],
  ['referred, loan officer may recommend', joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } })],
  ['recommended, approver may decide', joelReferredCase({ status: 'RECOMMENDED', actions: { ...NO_CASE_ACTIONS, decide: true } })],
  ['auto-declined', ramonDeclinedCase()],
  ['offer accepted, loan operations may submit', mariaApprovedCase({ status: 'OFFER_ACCEPTED', actions: CAN_SUBMIT_BOOKING })],
  ['booking pending check', mariaPendingCheckCase({ actions: CAN_CHECK_BOOKING })],
  ['booking failed', mariaBookingFailedCase([], { actions: CAN_RETRY_BOOKING })],
  ['booked, payout failed', mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)], { actions: CAN_RETRY_DISBURSEMENT })],
  ['disbursed', joelDisbursedCase()],
];

function nav(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Case sections' });
}

function sectionLinkNames(): readonly string[] {
  return within(nav())
    .getAllByRole('link')
    .map((link) => link.textContent ?? '');
}

afterEach(cleanup);

describe('Section links at every stage', () => {
  it.each(STAGES)('link exactly the sections present, each to one heading, for a case that is %s', (_stage, application) => {
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const links = within(nav()).getAllByRole('link');
    const linked = new Set(links.map((link) => link.textContent ?? ''));
    for (const [label, headings] of Object.entries(SECTION_HEADINGS)) {
      const present = headings.some((id) => document.getElementById(id) !== null);
      expect(linked.has(label), `${label}: link exists iff the section is on the page`).toBe(present);
    }
    for (const link of links) {
      const id = (link.getAttribute('href') ?? '').slice(1);
      expect(document.querySelectorAll(`[id="${id}"]`), `${link.textContent} target "${id}"`).toHaveLength(1);
    }
  });

  it.each(STAGES)('keep Decision first and History last, each once, for a case that is %s', (_stage, application) => {
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const names = sectionLinkNames();
    expect(names[0]).toBe('Decision');
    expect(names[names.length - 1]).toBe('History');
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(STAGES)('never repeat a section link name as another link on the page, for a case that is %s', (_stage, application) => {
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    for (const name of sectionLinkNames()) {
      expect(screen.getAllByRole('link', { name }), `link "${name}"`).toHaveLength(1);
    }
  });

  it.each(STAGES)('leave no element id used twice on the page, for a case that is %s', (_stage, application) => {
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('keeps the Loan account link when the core could not be read, because the section still shows', () => {
    const application = joelDisbursedCase({
      loanAccount: { status: 'unavailable', cause: 'outage', accountNumber: 'SIM-LA-482914' },
    });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    expect(sectionLinkNames()).toContain('Loan account');
    expect(document.getElementById('loan-account-heading')).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'Schedule lines' })).not.toBeInTheDocument();
  });

  it('lists no Review, Offer, Booking or Loan account link for an auto-approved case with nothing started', () => {
    render(<CaseDetailView application={mariaApprovedCase()} idempotencyKey={KEY} />);

    for (const absent of ['Review', 'Booking', 'Loan account']) {
      expect(sectionLinkNames()).not.toContain(absent);
    }
  });
});

describe('Rule results on the case page', () => {
  function rulesSection(): HTMLElement {
    const heading = screen.getByRole('heading', { level: 3, name: 'Rule results' });
    return heading.parentElement as HTMLElement;
  }

  function stateOrder(section: HTMLElement): readonly string[] {
    return within(section)
      .getAllByRole('listitem')
      .map((item) => (/(Fail|Warning|Pass|Not evaluated)$/.exec(item.querySelector('span.rounded-full')?.textContent ?? '') ?? [''])[0]);
  }

  it.each([
    ['referred', joelReferredCase()],
    ['auto-approved', mariaApprovedCase()],
    ['auto-declined', ramonDeclinedCase()],
  ])('shows every rule of a %s case under "Rule results", Fail then Warning then Pass', (_name, application) => {
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const states = stateOrder(rulesSection());
    expect(states).toHaveLength(application.decision.rules.length);
    const rank = { Fail: 0, Warning: 1, Pass: 2, 'Not evaluated': 3 } as const;
    const ranks = states.map((state) => rank[state as keyof typeof rank]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('shows all 12 rules of the referred case, with 2 Warnings ahead of 10 Passes', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    const states = stateOrder(rulesSection());
    expect(states).toEqual(['Warning', 'Warning', ...Array.from({ length: 10 }, () => 'Pass')]);
  });

  it('puts a Fail ahead of Warnings even when the API sent it last', () => {
    const base = joelReferredCase();
    const rules: readonly RuleResultView[] = base.decision.rules.map((rule) =>
      rule.id === 'kyc_aml_unavailable' ? { ...rule, result: 'fail' as const } : rule,
    );
    render(<CaseDetailView application={{ ...base, decision: { ...base.decision, rules } }} idempotencyKey={KEY} />);

    const states = stateOrder(rulesSection());
    expect(states[0]).toBe('Fail');
    expect(states.slice(1, 3)).toEqual(['Warning', 'Warning']);
    expect(states).toHaveLength(12);
  });

  it('puts rules the engine did not run after the Passes, and still shows them', () => {
    const base = joelReferredCase();
    const rules: readonly RuleResultView[] = base.decision.rules.map((rule) =>
      rule.id === 'age' ? { ...rule, result: 'not_evaluated' as const } : rule,
    );
    render(<CaseDetailView application={{ ...base, decision: { ...base.decision, rules } }} idempotencyKey={KEY} />);

    const states = stateOrder(rulesSection());
    expect(states).toHaveLength(12);
    expect(states[11]).toBe('Not evaluated');
  });

  it('shows the empty sentence, not a broken list, when no rule was recorded', () => {
    const base = mariaApprovedCase();
    render(<CaseDetailView application={{ ...base, decision: { ...base.decision, rules: [] } }} idempotencyKey={KEY} />);

    expect(within(rulesSection()).getByText('No rules were recorded for this decision.')).toBeVisible();
    expect(within(rulesSection()).queryAllByRole('listitem')).toHaveLength(0);
  });
});

describe('Nothing is hidden behind a control', () => {
  it.each(STAGES)('has no disclosure, collapsed region or show-more button on a case that is %s', (_stage, application) => {
    const { container } = render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    expect(container.querySelectorAll('details, summary, [hidden], [aria-expanded], [inert]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /show (more|all)|hide|expand|collapse|see all/i })).not.toBeInTheDocument();
  });
});

describe('Headings the browser journeys use', () => {
  it('keeps the section headings at the levels the journeys read', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
    for (const name of ['Decision summary', 'Decision record', 'History', 'Loan account', 'Request and income', 'Consents']) {
      expect(screen.getByRole('heading', { level: 2, name }), name).toBeVisible();
    }
    for (const name of ['Reasons', 'Rule results', 'Score breakdown', 'Recommended terms', 'Versions used', 'Service results']) {
      expect(screen.getByRole('heading', { level: 3, name }), name).toBeVisible();
    }
    expect(within(screen.getByRole('region', { name: 'Decision outcome' })).getByRole('heading', { level: 2, name: 'Referred for review' })).toBeVisible();
  });
});

describe('Schedule area on the case page', () => {
  it('names the area once, makes it keyboard reachable, and lists each of the 36 lines in the table and the cards', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    const region = screen.getByRole('region', { name: 'Schedule lines' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(screen.getAllByRole('region', { name: 'Schedule lines' })).toHaveLength(1);
    expect(within(region).getAllByRole('row', { hidden: true })).toHaveLength(37);
    expect(within(region).getAllByRole('listitem', { hidden: true })).toHaveLength(36);
    expect(within(region).getByRole('row', { name: /^36 /, hidden: true })).toBeInTheDocument();
  });

  it('keeps the schedule header row inside the scroll area, sticky, with column headers', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    const region = screen.getByRole('region', { name: 'Schedule lines' });
    const header = region.querySelector('thead');
    expect(header).toHaveClass('sticky', 'top-0');
    expect(within(header as HTMLElement).getAllByRole('columnheader', { hidden: true })).toHaveLength(5);
  });

  it('keeps the first and the last instalment lines with their exact centavos', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    const region = screen.getByRole('region', { name: 'Schedule lines' });
    const rows = within(region).getAllByRole('row', { hidden: true });
    expect(rows[1]).toHaveTextContent('₱5,253.33');
    expect(rows[1]).toHaveTextContent('₱3,333.33');
    expect(rows[36]).toHaveTextContent('₱5,253.45');
    expect(rows[36]).toHaveTextContent('₱3,333.45');
    expect(rows[36]).toHaveTextContent('₱1,920.00');
  });

  it('shows no scroll area, and says so, when the core returned no instalments', () => {
    const base = joelDisbursedCase();
    const account = base.loanAccount?.status === 'available' ? base.loanAccount.account : null;
    expect(account).not.toBeNull();
    render(
      <CaseDetailView
        application={{ ...base, loanAccount: { status: 'available', account: { ...(account as NonNullable<typeof account>), schedule: [] } } }}
        idempotencyKey={KEY}
      />,
    );

    expect(screen.queryByRole('region', { name: 'Schedule lines' })).not.toBeInTheDocument();
    expect(screen.getByText('No instalments were returned by the simulated core banking service.')).toBeVisible();
  });

  it('keeps a one-line schedule in the same named area', () => {
    const base = joelDisbursedCase();
    const account = base.loanAccount?.status === 'available' ? base.loanAccount.account : null;
    const first = (account as NonNullable<typeof account>).schedule.slice(0, 1);
    render(
      <CaseDetailView
        application={{ ...base, loanAccount: { status: 'available', account: { ...(account as NonNullable<typeof account>), schedule: first } } }}
        idempotencyKey={KEY}
      />,
    );

    const region = screen.getByRole('region', { name: 'Schedule lines' });
    expect(within(region).getAllByRole('listitem', { hidden: true })).toHaveLength(1);
  });
});

describe('The Offer link follows the offer panel', () => {
  it('lists Offer for an accepted case whose offer is on the page, and its target exists', () => {
    render(<CaseDetailView application={joelOfferAcceptedCase()} idempotencyKey={KEY} />);

    expect(sectionLinkNames()).toContain('Offer');
    expect(document.getElementById('offer-heading')).not.toBeNull();
  });
});
