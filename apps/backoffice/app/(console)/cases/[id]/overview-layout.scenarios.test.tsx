import type * as ApiClient from '@/lib/api-client';
import { type ApplicationDetail, ProblemCode, Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CAN_CHECK_BOOKING,
  CAN_RETRY_BOOKING,
  homeFor,
  joelDisbursedCase,
  joelReferredCase,
  mariaApprovedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  NO_CASE_ACTIONS,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

// case-page-layout (AIM-33), the Overview: "The Overview shows the progress, the outcome and the next step",
// "The progress row shows where the case is" and "The Next step panel shows only what the role may do".

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getApplication: vi.fn(),
  getConsoleHome: vi.fn(),
  prepareOffer: vi.fn(),
  decideApplication: vi.fn(),
}));

import { ApiProblem, decideApplication, getApplication, getConsoleHome, prepareOffer } from '@/lib/api-client';
import { CaseDetailView } from './case-detail-view';
import CasePage from './page';

const KEY = '55555555-5555-4555-8555-555555555555';
const getMock = vi.mocked(getApplication);
const homeMock = vi.mocked(getConsoleHome);
const prepareMock = vi.mocked(prepareOffer);
const decideMock = vi.mocked(decideApplication);

beforeEach(() => {
  homeMock.mockRejectedValue(new ApiProblem(401, ProblemCode.AuthenticationRequired, 'Sign in.'));
});
afterEach(cleanup);

function overview(application: ApplicationDetail, viewerRole?: Role) {
  return render(<CaseDetailView application={application} idempotencyKey={KEY} viewerRole={viewerRole} />);
}

const region = (name: string): HTMLElement => screen.getByRole('region', { name });

/** The steps of the progress row as "Label: state" text. */
function progress(): readonly string[] {
  return within(screen.getByRole('list', { name: 'Case progress' }))
    .getAllByRole('listitem')
    .map((item) => (item.textContent ?? '').replace(/^[✓●✕]/, ''));
}

const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING;
const follows = (first: Node, second: Node): boolean => (first.compareDocumentPosition(second) & FOLLOWS) !== 0;

describe('Overview content for a referred case', () => {
  it('shows the banner, the progress row, Request and income, Consents and the Next step · Loan officer panel', () => {
    overview(
      joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }),
      Role.LoanOfficer,
    );

    expect(within(region('Decision outcome')).getByRole('heading', { name: 'Referred for review' })).toBeVisible();
    expect(screen.getByRole('list', { name: 'Case progress' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Request and income' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Consents' })).toBeVisible();
    expect(screen.getByText('Next step · Loan officer')).toBeVisible();
  });

  it('keeps the progress row in the case header, not in a panel', () => {
    overview(joelReferredCase(), Role.LoanOfficer);

    const header = document.querySelector('main > header') as HTMLElement;
    expect(within(header).getByRole('list', { name: 'Case progress' })).toBeVisible();
  });
});

describe('Next step placement on a phone', () => {
  it('puts the banner first, then the Next step area, then the information panels in the DOM', () => {
    overview(joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }), Role.LoanOfficer);

    const banner = region('Decision outcome');
    const nextStep = screen.getByText('Next step · Loan officer');
    const request = screen.getByRole('heading', { name: 'Request and income' });
    const consents = screen.getByRole('heading', { name: 'Consents' });
    expect(follows(banner, nextStep)).toBe(true);
    expect(follows(nextStep, request)).toBe(true);
    expect(follows(request, consents)).toBe(true);
  });

  it('places the Next step column beside the information column from lg and stacks them on a phone', () => {
    overview(joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }), Role.LoanOfficer);

    const rail = screen.getByText('Next step · Loan officer').parentElement?.parentElement;
    const info = screen.getByRole('heading', { name: 'Request and income' }).closest('section')?.parentElement;
    expect(rail).toHaveClass('lg:col-start-2');
    expect(info).toHaveClass('lg:col-start-1');
    expect(rail?.parentElement).toHaveClass('grid-cols-1', 'lg:grid-cols-[minmax(0,1fr)_22.5rem]');
  });
});

describe('Loan officer prepares the offer', () => {
  it('holds the offer panel with "Prepare offer" in the Next step · Loan officer area', () => {
    overview(mariaApprovedCase({ actions: { ...NO_CASE_ACTIONS, prepareOffer: true } }), Role.LoanOfficer);

    const eyebrow = screen.getByText('Next step · Loan officer');
    const step = eyebrow.parentElement as HTMLElement;
    expect(within(step).getByRole('button', { name: 'Prepare offer' })).toBeVisible();
    expect(within(step).getByRole('heading', { name: 'Offer' })).toBeVisible();
  });
});

describe('Approver within authority', () => {
  it('holds "Your decision" with Approve, Decline and Return to loan officer in Next step · Approver', () => {
    overview(
      joelReferredCase({
        status: 'RECOMMENDED',
        actions: { ...NO_CASE_ACTIONS, decide: true },
        viewerAuthority: { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null },
      }),
      Role.Approver,
    );

    const step = screen.getByText('Next step · Approver').parentElement as HTMLElement;
    expect(within(step).getByRole('heading', { name: 'Your decision' })).toBeVisible();
    for (const name of ['Approve', 'Decline', 'Return to loan officer']) {
      expect(within(step).getByRole('button', { name })).toBeVisible();
    }
  });

  it('links to the decision summary on the Decision tab (credit-approval)', () => {
    overview(
      joelReferredCase({
        status: 'RECOMMENDED',
        actions: { ...NO_CASE_ACTIONS, decide: true },
        viewerAuthority: { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null },
      }),
      Role.Approver,
    );

    const step = screen.getByText('Next step · Approver').parentElement as HTMLElement;
    expect(within(step).getByRole('link', { name: 'Open the full decision summary' })).toHaveAttribute('href', '?tab=decision');
  });
});

describe('Maker cannot check their own booking', () => {
  it('shows the existing message in the Next step panel and no "Check, book and disburse" action', () => {
    overview(mariaPendingCheckCase({ actions: NO_CASE_ACTIONS }), Role.LoanOperationsSupervisor);

    const step = screen.getByText('Next step · Loan operations supervisor').parentElement as HTMLElement;
    expect(within(step).getByRole('heading', { name: 'Booking pending check' })).toBeVisible();
    expect(within(step).getByText('A loan operations supervisor other than the maker must check this booking.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Check, book and disburse' })).not.toBeInTheDocument();
  });

  it('gives the supervisor who may check the same panel with the action', () => {
    overview(mariaPendingCheckCase({ actions: CAN_CHECK_BOOKING }), Role.LoanOperationsSupervisor);

    const step = screen.getByText('Next step · Loan operations supervisor').parentElement as HTMLElement;
    expect(within(step).getByRole('button', { name: 'Check, book and disburse' })).toBeVisible();
  });

  it('does not call a booking check on a loan officer the next step of that officer', () => {
    overview(mariaPendingCheckCase({ actions: NO_CASE_ACTIONS }), Role.LoanOfficer);

    expect(screen.getByRole('heading', { name: 'Booking pending check' })).toBeVisible();
    expect(screen.queryByText('Next step · Loan officer', { selector: 'p' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Waiting for the booking check' })).toBeVisible();
  });
});

describe('Waiting card for a role with nothing to do', () => {
  it('shows "Waiting for an approver" and no action to a loan officer on a RECOMMENDED case', () => {
    overview(joelReferredCase({ status: 'RECOMMENDED', actions: NO_CASE_ACTIONS }), Role.LoanOfficer);

    expect(screen.getByRole('heading', { name: 'Waiting for an approver' })).toBeVisible();
    expect(screen.getByText('Next step · Approver')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says what an offer-accepted case waits for when the viewer cannot book it', () => {
    overview(mariaOfferAcceptedCase({ actions: NO_CASE_ACTIONS }), Role.LoanOfficer);

    expect(screen.getByRole('heading', { name: 'Waiting for booking' })).toBeVisible();
  });

  it('says it waits for the borrower’s acceptance once an offer is prepared', () => {
    overview(
      mariaApprovedCase({ offer: mariaOfferAcceptedCase().offer, actions: NO_CASE_ACTIONS }),
      Role.LoanOperations,
    );

    expect(screen.getByRole('heading', { name: 'Waiting for acceptance' })).toBeVisible();
  });
});

describe('Closed case', () => {
  it.each([Role.LoanOfficer, Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor])(
    'shows a Closed card with no action on a DECLINED case for %s',
    (role) => {
      overview(ramonDeclinedCase({ status: 'DECLINED' }), role);

      expect(screen.getByRole('heading', { name: 'Closed' })).toBeVisible();
      expect(screen.getByText('No further action is needed.')).toBeVisible();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it('shows the Closed card beside the disbursement of a DISBURSED case', () => {
    overview(joelDisbursedCase(), Role.LoanOperationsSupervisor);

    expect(screen.getByRole('heading', { name: 'Closed' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Disbursement' })).toBeVisible();
  });
});

describe('A refused action still shows its refusal in the panel', () => {
  it('keeps the approver\'s CONCURRENT_UPDATE refusal, with "Reload", inside the Next step · Approver panel and shows no status notice', async () => {
    decideMock.mockRejectedValue(new ApiProblem(409, ProblemCode.ConcurrentUpdate, 'The case changed. Reload it.'));
    homeMock.mockResolvedValue(homeFor('approver', []));
    const application = joelReferredCase({
      status: 'RECOMMENDED',
      recommendations: [
        {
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
        },
      ],
      viewerAuthority: { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null },
      actions: { ...NO_CASE_ACTIONS, decide: true },
    });
    getMock.mockResolvedValue(application);
    render(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve({}) }));

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm approval' }));

    const alert = await screen.findByRole('alert');
    const step = screen.getByText('Next step · Approver').parentElement as HTMLElement;
    expect(step).toContainElement(alert);
    expect(within(step).getByRole('link', { name: 'Reload' })).toBeVisible();
    expect(screen.getAllByRole('status').every((status) => status.textContent === '')).toBe(true);
  });

  it('keeps the loan officer\'s offer refusal, with "Reload", inside the Next step panel and shows no status notice', async () => {
    prepareMock.mockRejectedValue(new ApiProblem(409, ProblemCode.ConcurrentUpdate, 'The case changed. Reload it.'));
    homeMock.mockResolvedValue(homeFor('loan_officer', []));
    const application = mariaApprovedCase({ actions: { ...NO_CASE_ACTIONS, prepareOffer: true } });
    getMock.mockResolvedValue(application);
    render(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve({}) }));

    fireEvent.click(screen.getByRole('button', { name: 'Prepare offer' }));

    const alert = await screen.findByRole('alert');
    const step = screen.getByText('Next step · Loan officer').parentElement as HTMLElement;
    expect(step).toContainElement(alert);
    expect(within(step).getByRole('link', { name: 'Reload' })).toBeVisible();
    expect(screen.getAllByRole('status').every((status) => status.textContent === '')).toBe(true);
  });
});

describe('The progress row shows where the case is, from real case data', () => {
  it('Auto-approved case waiting for the offer: Decision, Offer, Booking, Payout with Decision done and Offer current', () => {
    overview(mariaApprovedCase({ status: 'AUTO_APPROVED' }), Role.LoanOfficer);

    expect(progress()).toEqual(['Decision: done', 'Offer: current', 'Booking: not yet reached', 'Payout: not yet reached']);
  });

  it('Referred case waiting for an approver: Review is listed, Decision done and Review current', () => {
    overview(joelReferredCase({ status: 'RECOMMENDED' }), Role.Approver);

    expect(progress()).toEqual([
      'Decision: done',
      'Review: current',
      'Offer: not yet reached',
      'Booking: not yet reached',
      'Payout: not yet reached',
    ]);
  });

  it('Booking failed: Booking stopped and Payout not yet reached', () => {
    overview(mariaBookingFailedCase([], { actions: CAN_RETRY_BOOKING }), Role.LoanOperations);

    const steps = progress();
    expect(steps).toContain('Booking: stopped');
    expect(steps).toContain('Payout: not yet reached');
    expect(steps.some((step) => step.endsWith(': current'))).toBe(false);
  });

  it('Disbursed case: every step done and none current', () => {
    overview(joelDisbursedCase(), Role.LoanOperationsSupervisor);

    const steps = progress();
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((step) => step.endsWith(': done'))).toBe(true);
  });

  it('a case approved after review keeps its Review step, from its history', () => {
    const referredThenApproved = joelReferredCase({ status: 'APPROVED' });

    overview(referredThenApproved, Role.LoanOfficer);

    expect(progress()).toEqual([
      'Decision: done',
      'Review: done',
      'Offer: current',
      'Booking: not yet reached',
      'Payout: not yet reached',
    ]);
  });

  it('Auto-declined case: only Decision, stopped', () => {
    overview(ramonDeclinedCase(), Role.LoanOfficer);

    expect(progress()).toEqual(['Decision: stopped']);
  });
});
