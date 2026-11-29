import type { ApplicationDetail, RecommendationView, ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAN_CHECK_BOOKING,
  CAN_RETRY_BOOKING,
  CAN_RETRY_DISBURSEMENT,
  CAN_SUBMIT_BOOKING,
  joelReferredCase,
  MARIA_ACCOUNT_NUMBER,
  MARIA_DESTINATION,
  MARIA_OFFER,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  bookingAttempt,
  NO_CASE_ACTIONS,
  payoutUnavailable,
} from '@/test-support/application-fixtures';

// console-ux "Refusing actions look destructive and their confirmation keeps Cancel first": every confirmation
// the case page opens, not only the approver's, shows Cancel first in reading order with focus on it, and only a
// refusing action confirms in the destructive style.

const actions = vi.hoisted(() => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
  submitBookingAction: vi.fn(),
  checkBookingAction: vi.fn(),
  retryBookingAction: vi.fn(),
  retryDisbursementAction: vi.fn(),
}));
vi.mock('./actions', () => actions);
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { CaseDetailView } from './case-detail-view';

const KEY = '33333333-3333-4333-8333-333333333333';
const DESTRUCTIVE = ['bg-destructive', 'text-destructive-foreground'];

const WITHIN: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };
const ABOVE: ViewerAuthorityView = {
  maxAmount: '250000.00',
  grades: ['A', 'B', 'C'],
  covers: false,
  reason: '₱480,000.00 is above your approval authority of ₱250,000.00.',
};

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

const DECLINE_RECOMMENDATION: RecommendationView = {
  ...COUNTER_OFFER,
  decision: 'decline',
  amount: null,
  tenorMonths: null,
};

function recommended(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: WITHIN,
    actions: { ...NO_CASE_ACTIONS, decide: true },
    ...overrides,
  });
}

function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function enter(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

function show(application: ApplicationDetail): void {
  render(<CaseDetailView application={application} idempotencyKey={KEY} />);
}

interface Confirmation {
  readonly name: string;
  readonly application: () => ApplicationDetail;
  /** Presses through the form to the confirmation. */
  readonly open: () => void;
  readonly confirmLabel: string;
  readonly refusing: boolean;
}

const CONFIRMATIONS: readonly Confirmation[] = [
  {
    name: 'send a recommendation',
    application: () => joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }),
    open: () => {
      click(screen.getByRole('radio', { name: 'Decline' }));
      enter(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');
      enter(screen.getByLabelText('Note (required)'), 'Outside policy.');
      click(screen.getByRole('button', { name: 'Send recommendation' }));
    },
    confirmLabel: 'Confirm recommendation',
    refusing: false,
  },
  {
    name: 'approve',
    application: () => recommended(),
    open: () => click(screen.getByRole('button', { name: 'Approve' })),
    confirmLabel: 'Confirm approval',
    refusing: false,
  },
  {
    name: 'decline',
    application: () => recommended(),
    open: () => {
      enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_POLICY');
      enter(screen.getByLabelText('Note (required to decline or return)'), 'Outside policy.');
      click(screen.getByRole('button', { name: 'Decline' }));
    },
    confirmLabel: 'Confirm decline',
    refusing: true,
  },
  {
    name: 'return to loan officer',
    application: () => recommended(),
    open: () => {
      enter(screen.getByLabelText('Note (required to decline or return)'), 'Check the payslip.');
      click(screen.getByRole('button', { name: 'Return to loan officer' }));
    },
    confirmLabel: 'Confirm return',
    refusing: true,
  },
  {
    name: 'decline a recommended decline',
    application: () => recommended({ recommendations: [DECLINE_RECOMMENDATION] }),
    open: () => {
      enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_POLICY');
      enter(screen.getByLabelText('Note (required to decline or return)'), 'Agree with the recommendation.');
      click(screen.getByRole('button', { name: 'Decline' }));
    },
    confirmLabel: 'Confirm decline',
    refusing: true,
  },
  {
    name: 'decline outside the approver\'s authority',
    application: () => recommended({ viewerAuthority: ABOVE }),
    open: () => {
      enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_POLICY');
      enter(screen.getByLabelText('Note (required to decline or return)'), 'Beyond what I can approve.');
      click(screen.getByRole('button', { name: 'Decline' }));
    },
    confirmLabel: 'Confirm decline',
    refusing: true,
  },
  {
    name: 'record acceptance',
    application: () => mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } }),
    open: () => {
      click(screen.getByRole('checkbox', { name: 'The borrower accepted this offer.' }));
      click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));
    },
    confirmLabel: 'Confirm acceptance',
    refusing: false,
  },
  {
    name: 'submit a booking',
    application: () => mariaOfferAcceptedCase({ actions: CAN_SUBMIT_BOOKING }),
    open: () => {
      enter(screen.getByRole('textbox', { name: /Destination account/ }), MARIA_DESTINATION);
      click(screen.getByRole('button', { name: 'Submit booking for check' }));
    },
    confirmLabel: 'Confirm submit',
    refusing: false,
  },
  {
    name: 'check a booking',
    application: () => mariaPendingCheckCase({ actions: CAN_CHECK_BOOKING }),
    open: () => click(screen.getByRole('button', { name: 'Check, book and disburse' })),
    confirmLabel: 'Confirm and book',
    refusing: false,
  },
  {
    name: 'retry a booking',
    application: () => mariaBookingFailedCase([bookingAttempt({ sequence: 1 })], { actions: CAN_RETRY_BOOKING }),
    open: () => click(screen.getByRole('button', { name: 'Retry booking' })),
    confirmLabel: 'Confirm retry',
    refusing: false,
  },
  {
    name: 'retry a payout',
    application: () => mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)], { actions: CAN_RETRY_DISBURSEMENT }),
    open: () => click(screen.getByRole('button', { name: 'Retry disbursement' })),
    confirmLabel: 'Confirm retry',
    refusing: false,
  },
];

afterEach(() => {
  cleanup();
  for (const action of Object.values(actions)) {
    action.mockReset();
  }
});

describe.each(CONFIRMATIONS)('console-ux: Cancel first in the confirmation to $name', ({ application, open, confirmLabel, refusing }) => {
  function dialogButtons(): HTMLElement[] {
    show(application());
    open();
    return within(screen.getByRole('dialog')).getAllByRole('button');
  }

  it('Cancel first at phone width: Cancel is the first of the two buttons in reading order and has focus', () => {
    const buttons = dialogButtons();

    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveTextContent('Cancel');
    expect(buttons[1]).toHaveTextContent(confirmLabel);
    expect(buttons[0]).toHaveFocus();
  });

  it('Cancel first at desktop width: no breakpoint reverses the buttons on screen', () => {
    const [cancel] = dialogButtons();

    const reordering = /(^|\s)(?:[a-z0-9-]+:)*(?:order-[\w-]+|flex-(?:row|col)-reverse)(\s|$)/;
    expect(cancel?.parentElement?.className).not.toMatch(reordering);
    expect(cancel?.className).not.toMatch(reordering);
    expect(cancel?.parentElement?.className).not.toMatch(/reverse/);
  });

  it(`${refusing ? 'confirms in the destructive style' : 'does not confirm in the destructive style'}`, () => {
    const [cancel, confirm] = dialogButtons();

    if (refusing) {
      expect(confirm).toHaveClass(...DESTRUCTIVE);
    } else {
      expect(confirm).not.toHaveClass('bg-destructive');
    }
    expect(cancel).not.toHaveClass('bg-destructive');
  });

  it('sends nothing when Cancel is pressed, and puts the focus back on the page', () => {
    const [cancel] = dialogButtons();

    click(cancel as HTMLElement);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    for (const action of Object.values(actions)) {
      expect(action).not.toHaveBeenCalled();
    }
  });
});

describe('console-ux: Approver\'s refusing actions (adversarial)', () => {
  it('Decline and Return stay destructive and enabled when Approve is unavailable for authority', () => {
    show(recommended({ viewerAuthority: ABOVE }));

    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Approve' })).not.toHaveClass('bg-destructive');
    for (const name of ['Decline', 'Return to loan officer']) {
      expect(screen.getByRole('button', { name })).toBeEnabled();
      expect(screen.getByRole('button', { name })).toHaveClass(...DESTRUCTIVE);
    }
  });

  it('Decline and Return stay destructive when the recommendation is a decline, and Approve is not', () => {
    show(recommended({ recommendations: [DECLINE_RECOMMENDATION] }));

    expect(screen.getByRole('button', { name: 'Decline' })).toHaveClass(...DESTRUCTIVE);
    expect(screen.getByRole('button', { name: 'Return to loan officer' })).toHaveClass(...DESTRUCTIVE);
    expect(screen.getByRole('button', { name: 'Approve' })).not.toHaveClass('bg-destructive');
  });

  it('no other button on the approver\'s page is destructive', () => {
    show(recommended());

    const destructive = screen.getAllByRole('button').filter((button) => button.classList.contains('bg-destructive'));

    expect(destructive.map((button) => button.textContent)).toEqual(['Decline', 'Return to loan officer']);
  });

  it('an invalid decline (no reason, no note) opens no confirmation and so shows no destructive confirm', () => {
    show(recommended());

    click(screen.getByRole('button', { name: 'Decline' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(actions.approverDecisionAction).not.toHaveBeenCalled();
  });

  it('the decline confirmation switches back to the primary style when the approval confirmation is opened next', () => {
    show(recommended());
    enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required to decline or return)'), 'Outside policy.');
    click(screen.getByRole('button', { name: 'Decline' }));
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    click(screen.getByRole('button', { name: 'Approve' }));

    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm approval' });
    expect(confirm).not.toHaveClass('bg-destructive');
  });
});
