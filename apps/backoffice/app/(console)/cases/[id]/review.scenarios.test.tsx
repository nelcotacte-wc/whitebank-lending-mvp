import type * as ApiClient from '@/lib/api-client';
import {
  type ApplicationDetail,
  type CaseEventView,
  HTTP_STATUS,
  ProblemCode,
  type RecommendationView,
  REVIEW_MESSAGES,
  type ViewerAuthorityView,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOEL_CASE_ID, joelReferredCase } from '@/test-support/application-fixtures';

// Scenarios of referral-recommendation (the case page offers the recommendation form) and
// credit-approval (the case page gives the approver what they need to decide), driven through the
// real case page and the real Server Actions. Only the API client and the Next.js runtime are faked.

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return {
    RedirectSignal,
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url);
    }),
    revalidatePath: vi.fn(),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: nav.revalidatePath }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>();
  return { ...actual, getApplication: vi.fn(), recommendApplication: vi.fn(), decideApplication: vi.fn() };
});

import { ApiProblem, decideApplication, getApplication, recommendApplication } from '@/lib/api-client';
import CasePage from './page';

const getMock = vi.mocked(getApplication);
const recommendMock = vi.mocked(recommendApplication);
const decideMock = vi.mocked(decideApplication);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const PAOLO = { displayName: 'Paolo Tan', roleLabel: 'Loan officer' };

const JOEL_COUNTER_OFFER: RecommendationView = {
  id: '7e000000-0000-4000-8000-000000003001',
  sequence: 1,
  decision: 'counter_offer',
  amount: '120000.00',
  tenorMonths: 36,
  matchesAutomated: false,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  note: 'Lower instalment fits his take-home pay.',
  recommender: PAOLO,
  createdAt: '2026-03-02T03:00:00.000Z',
};

const RAFAEL_APPROVAL: RecommendationView = {
  id: '7e000000-0000-4000-8000-000000003002',
  sequence: 1,
  decision: 'approve',
  amount: '480000.00',
  tenorMonths: 36,
  matchesAutomated: true,
  reasonCode: null,
  reasonText: null,
  note: null,
  recommender: PAOLO,
  createdAt: '2026-03-02T03:00:00.000Z',
};

const NO_ACTIONS = { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false };
const BEN: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };
const RINA: ViewerAuthorityView = { maxAmount: '1000000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };
const PRICING = { monthlyAddOnRatePercent: '1.6000', processingFeeRatePercent: '2.0000' };

/** Joel Reyes's case, REFERRED, as Paolo Tan sees it. */
function joelReferred(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({ actions: { ...NO_ACTIONS, recommend: true }, ...overrides });
}

/** Joel Reyes's case, RECOMMENDED with Paolo's counter-offer, as an approver sees it. */
function joelRecommended(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    version: 4,
    recommendations: [JOEL_COUNTER_OFFER],
    viewerAuthority: BEN,
    actions: { ...NO_ACTIONS, decide: true },
    pricing: PRICING,
    ...overrides,
  });
}

/** Rafael Gomez's case: requested 500,000.00, grade B, recommended for approval of 480,000.00. */
function rafaelRecommended(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  const base = joelReferredCase();
  const reason = REVIEW_MESSAGES.amountAboveAuthority('480000.00', '250000.00');
  return joelRecommended({
    applicant: { ...base.applicant, displayName: 'Rafael Gomez' },
    amount: '500000.00',
    tenorMonths: 36,
    decision: {
      ...base.decision,
      grade: 'B',
      recommendedTerms: { amount: '480000.00', tenorMonths: 36, note: null },
    },
    recommendations: [RAFAEL_APPROVAL],
    viewerAuthority: { ...BEN, covers: false, reason },
    ...overrides,
  });
}

/** What the page shows Paolo once his counter-offer is stored: RECOMMENDED, nothing left for him to do. */
function joelRecommendedForPaolo(): ApplicationDetail {
  const base = joelReferredCase();
  const entry: CaseEventView = {
    sequence: 4,
    occurredAt: '2026-03-02T03:00:00.000Z',
    actor: { kind: 'staff', ...PAOLO },
    fromStatus: 'REFERRED',
    toStatus: 'RECOMMENDED',
    reason: 'Recommended a counter-offer of 120000.00 over 36 months (RVW_AFFORDABILITY)',
    changes: { before: {}, after: {} },
  };
  return joelRecommended({
    viewerAuthority: null,
    actions: NO_ACTIONS,
    history: [entry, ...base.history],
  });
}

async function renderCase(application: ApplicationDetail) {
  getMock.mockResolvedValue(application);
  return render(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve({}) }));
}

/** The user-event package is not a dependency of this app, so the tests drive the DOM with fireEvent. */
function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function enter(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

function fillCounterOffer(): void {
  click(screen.getByRole('radio', { name: 'Counter-offer' }));
  enter(screen.getByLabelText('Counter-offer amount (PHP)'), '120000');
  enter(screen.getByLabelText('Counter-offer tenor (months)'), '36');
  enter(screen.getByLabelText('Reason (required)'), 'RVW_AFFORDABILITY');
  enter(screen.getByLabelText('Note (required)'), 'Lower instalment fits his take-home pay.');
}

function allClasses(container: HTMLElement): string[] {
  return [...container.querySelectorAll('*')].map((element) => element.getAttribute('class') ?? '');
}

beforeEach(() => {
  getMock.mockReset();
  recommendMock.mockReset();
  decideMock.mockReset();
  nav.redirect.mockClear();
  nav.revalidatePath.mockReset();
});
afterEach(cleanup);

describe('referral-recommendation: the case page offers the recommendation form on a referred case', () => {
  describe('Scenario: Counter-offer in the form', () => {
    it('sends the counter-offer to the API with the case version and a UUID key once Paolo confirms', async () => {
      recommendMock.mockResolvedValue(joelRecommendedForPaolo());
      await renderCase(joelReferred());
      fillCounterOffer();

      click(screen.getByRole('button', { name: 'Send recommendation' }));
      click(screen.getByRole('button', { name: 'Confirm recommendation' }));

      await waitFor(() => expect(recommendMock).toHaveBeenCalledTimes(1));
      expect(recommendMock).toHaveBeenCalledWith(
        JOEL_CASE_ID,
        {
          version: 3,
          decision: 'counter_offer',
          amount: '120000',
          tenorMonths: 36,
          reasonCode: 'RVW_AFFORDABILITY',
          note: 'Lower instalment fits his take-home pay.',
        },
        expect.stringMatching(UUID),
      );
    });

    it('asks the page to refresh the case after the API accepts the recommendation', async () => {
      recommendMock.mockResolvedValue(joelRecommendedForPaolo());
      await renderCase(joelReferred());
      fillCounterOffer();

      click(screen.getByRole('button', { name: 'Send recommendation' }));
      click(screen.getByRole('button', { name: 'Confirm recommendation' }));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith(`/cases/${JOEL_CASE_ID}`));
    });

    it('shows the case as "Recommended" once the refreshed case comes back', async () => {
      await renderCase(joelRecommendedForPaolo());

      expect(screen.getAllByText('Recommended').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
    });

    it('shows his counter-offer "Counter-offer ₱120,000.00 over 36 months" on the recommended case', async () => {
      await renderCase(joelRecommendedForPaolo());

      expect(screen.getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
    });

    it('shows the counter-offer with its recommender, reason text and note', async () => {
      await renderCase(joelRecommendedForPaolo());

      expect(screen.getByText(/Paolo Tan \(Loan officer\)/)).toBeVisible();
      expect(screen.getByText("Affordability: a lower instalment fits the applicant's income.", { selector: 'p' })).toBeVisible();
      expect(screen.getByText('Note: Lower instalment fits his take-home pay.')).toBeVisible();
    });

    it('removes the recommendation form once the case is recommended', async () => {
      await renderCase(joelRecommendedForPaolo());

      expect(screen.queryByRole('region', { name: 'Your recommendation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('form', { name: 'Recommendation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send recommendation' })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Reason fields appear for an override', () => {
    it('shows the reason code as required when Paolo chooses "Decline"', async () => {
      await renderCase(joelReferred());

      click(screen.getByRole('radio', { name: 'Decline' }));

      expect(screen.getByLabelText('Reason (required)')).toBeVisible();
      expect(screen.getByLabelText('Reason (required)')).toBeRequired();
    });

    it('shows the note as required when Paolo chooses "Decline"', async () => {
      await renderCase(joelReferred());

      click(screen.getByRole('radio', { name: 'Decline' }));

      expect(screen.getByLabelText('Note (required)')).toBeVisible();
    });

    it('says the recommendation differs from the automated recommendation when Paolo chooses "Decline"', async () => {
      await renderCase(joelReferred());

      click(screen.getByRole('radio', { name: 'Decline' }));

      expect(
        screen.getByText('Give a reason and a note when the recommendation differs from the automated recommendation.'),
      ).toBeVisible();
    });

    it('lists the five review reasons in plain words', async () => {
      await renderCase(joelReferred());

      click(screen.getByRole('radio', { name: 'Decline' }));

      const options = within(screen.getByLabelText('Reason (required)')).getAllByRole('option');
      expect(options.map((option) => option.textContent)).toEqual([
        'Choose a reason',
        "Affordability: a lower instalment fits the applicant's income.",
        'Credit history: the bureau file calls for a more cautious amount.',
        'Income evidence: the verified income does not support the terms.',
        "Lending policy: the case is outside the bank's policy.",
        'Other: see the note.',
      ]);
    });

    it('shows the reason fields for a counter-offer as well', async () => {
      await renderCase(joelReferred());

      click(screen.getByRole('radio', { name: 'Counter-offer' }));

      expect(screen.getByLabelText('Reason (required)')).toBeRequired();
      expect(screen.getByLabelText('Note (required)')).toBeVisible();
      expect(screen.getByText(/differs from the automated recommendation/)).toBeVisible();
    });

    it('shows no reason fields before Paolo has chosen anything', async () => {
      await renderCase(joelReferred());

      expect(screen.queryByLabelText(/Reason/)).not.toBeInTheDocument();
      expect(screen.queryByText(/differs from the automated recommendation/)).not.toBeInTheDocument();
    });

    it('takes the reason fields away again when Paolo goes back to approving the recommended terms', async () => {
      await renderCase(joelReferred());
      click(screen.getByRole('radio', { name: 'Decline' }));

      click(screen.getByRole('radio', { name: 'Approve' }));

      expect(screen.queryByLabelText(/Reason/)).not.toBeInTheDocument();
      expect(screen.queryByText(/differs from the automated recommendation/)).not.toBeInTheDocument();
    });

    it('sends nothing and shows the message next to the fields when Paolo sends a decline without a reason or note', async () => {
      await renderCase(joelReferred());
      click(screen.getByRole('radio', { name: 'Decline' }));

      click(screen.getByRole('button', { name: 'Send recommendation' }));

      expect(screen.getByLabelText('Reason (required)')).toHaveAccessibleDescription(REVIEW_MESSAGES.overrideReasonRequired);
      expect(screen.getByLabelText('Note (required)')).toHaveAccessibleDescription(REVIEW_MESSAGES.overrideReasonRequired);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(recommendMock).not.toHaveBeenCalled();
    });

    it('treats a note of only spaces as missing', async () => {
      await renderCase(joelReferred());
      click(screen.getByRole('radio', { name: 'Decline' }));
      enter(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');
      enter(screen.getByLabelText('Note (required)'), '     ');

      click(screen.getByRole('button', { name: 'Send recommendation' }));

      expect(screen.getByLabelText('Note (required)')).toHaveAccessibleDescription(REVIEW_MESSAGES.overrideReasonRequired);
      expect(recommendMock).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: Cancelling the confirmation sends nothing', () => {
    it('opens a confirmation showing the counter-offer when Paolo presses "Send recommendation"', async () => {
      await renderCase(joelReferred());
      fillCounterOffer();

      click(screen.getByRole('button', { name: 'Send recommendation' }));

      const dialog = screen.getByRole('dialog', { name: 'Send this recommendation?' });
      expect(within(dialog).getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
      expect(recommendMock).not.toHaveBeenCalled();
    });

    it('sends nothing when Paolo presses "Cancel" in the confirmation', async () => {
      await renderCase(joelReferred());
      fillCounterOffer();
      click(screen.getByRole('button', { name: 'Send recommendation' }));

      click(within(screen.getByRole('dialog', { name: 'Send this recommendation?' })).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(recommendMock).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('keeps every entry when Paolo presses "Cancel" in the confirmation', async () => {
      await renderCase(joelReferred());
      fillCounterOffer();
      click(screen.getByRole('button', { name: 'Send recommendation' }));

      click(within(screen.getByRole('dialog', { name: 'Send this recommendation?' })).getByRole('button', { name: 'Cancel' }));

      expect(screen.getByRole('radio', { name: 'Counter-offer' })).toBeChecked();
      expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveValue('120000');
      expect(screen.getByLabelText('Counter-offer tenor (months)')).toHaveValue('36');
      expect(screen.getByLabelText('Reason (required)')).toHaveValue('RVW_AFFORDABILITY');
      expect(screen.getByLabelText('Note (required)')).toHaveValue('Lower instalment fits his take-home pay.');
    });

    it('sends nothing and keeps the entries when Paolo dismisses the confirmation with Esc', async () => {
      await renderCase(joelReferred());
      fillCounterOffer();
      click(screen.getByRole('button', { name: 'Send recommendation' }));

      fireEvent(screen.getByRole('dialog', { name: 'Send this recommendation?' }), new Event('cancel', { cancelable: true }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(recommendMock).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveValue('120000');
    });

    it('lets Paolo send after he cancelled once', async () => {
      recommendMock.mockResolvedValue(joelRecommendedForPaolo());
      await renderCase(joelReferred());
      fillCounterOffer();
      click(screen.getByRole('button', { name: 'Send recommendation' }));
      click(within(screen.getByRole('dialog', { name: 'Send this recommendation?' })).getByRole('button', { name: 'Cancel' }));

      click(screen.getByRole('button', { name: 'Send recommendation' }));
      click(screen.getByRole('button', { name: 'Confirm recommendation' }));

      await waitFor(() => expect(recommendMock).toHaveBeenCalledTimes(1));
    });
  });

  describe('Scenario: Other roles do not get the form', () => {
    it('shows no recommendation form to Rina Aquino on a RECOMMENDED case', async () => {
      await renderCase(joelRecommended({ viewerAuthority: RINA }));

      expect(screen.queryByRole('region', { name: 'Your recommendation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('form', { name: 'Recommendation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send recommendation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('radio', { name: 'Counter-offer' })).not.toBeInTheDocument();
    });

    it('shows no recommendation form when the case carries no actions for the viewer', async () => {
      await renderCase(joelReferredCase());

      expect(screen.queryByRole('region', { name: 'Your recommendation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send recommendation' })).not.toBeInTheDocument();
    });

    it('shows no recommendation form on a REFERRED case when the API says the viewer may not recommend', async () => {
      await renderCase(joelReferredCase({ actions: NO_ACTIONS }));

      expect(screen.queryByRole('region', { name: 'Your recommendation' })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Recommendation form at phone width', () => {
    // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check the
    // structure that keeps a 360 px screen from scrolling sideways.
    it('has every field of the form and its button in the markup once a counter-offer is chosen', async () => {
      await renderCase(joelReferred());

      click(screen.getByRole('radio', { name: 'Counter-offer' }));

      for (const name of ['Approve', 'Counter-offer', 'Decline']) {
        expect(screen.getByRole('radio', { name })).toBeVisible();
      }
      for (const label of ['Counter-offer amount (PHP)', 'Counter-offer tenor (months)', 'Reason (required)', 'Note (required)']) {
        expect(screen.getByLabelText(label)).toBeVisible();
      }
      expect(screen.getByRole('button', { name: 'Send recommendation' })).toBeVisible();
    });

    it('makes "Send recommendation" full width on a phone', async () => {
      await renderCase(joelReferred());

      expect(screen.getByRole('button', { name: 'Send recommendation' })).toHaveClass('w-full');
    });

    it('puts the amount and tenor side by side only from 640 px up', async () => {
      await renderCase(joelReferred());
      click(screen.getByRole('radio', { name: 'Counter-offer' }));

      const grid = screen.getByLabelText('Counter-offer amount (PHP)').closest('div.grid');
      expect(grid?.className).toContain('sm:grid-cols-2');
      expect(grid?.className).not.toMatch(/(^|\s)grid-cols-2/);
    });

    it('uses no fixed pixel widths and no horizontal scroll container in the recommendation form', async () => {
      const { container } = await renderCase(joelReferred());
      click(screen.getByRole('radio', { name: 'Counter-offer' }));

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('lets a long earlier note and reason wrap instead of overflowing', async () => {
      const LONG = 'Lorem'.repeat(40);
      await renderCase(joelReferred({ recommendations: [{ ...JOEL_COUNTER_OFFER, note: LONG }] }));

      const earlier = screen.getByText(`Note: ${LONG}`);
      expect(earlier.className).toMatch(/break-(words|all)/);
    });

    it('lets the confirmation dialog shrink to the screen and stack its buttons on a phone', async () => {
      await renderCase(joelReferred());
      fillCounterOffer();

      click(screen.getByRole('button', { name: 'Send recommendation' }));

      const dialog = screen.getByRole('dialog', { name: 'Send this recommendation?' });
      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });
  });
});

describe('credit-approval: the case page gives the approver what they need to decide', () => {
  describe('Scenario: Approver within authority', () => {
    it('shows Ben Castro "Your authority: up to ₱250,000.00 for grades A, B, C"', async () => {
      await renderCase(joelRecommended());

      expect(screen.getByText('Your authority: up to ₱250,000.00 for grades A, B, C')).toBeVisible();
    });

    it('shows Ben Castro "This case is within your authority"', async () => {
      await renderCase(joelRecommended());

      expect(screen.getByText('This case is within your authority')).toBeVisible();
    });

    it('shows the counter-offer as "Counter-offer ₱120,000.00 over 36 months"', async () => {
      await renderCase(joelRecommended());

      expect(screen.getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
    });

    it('shows "Differs from the automated recommendation (₱160,000.00 over 24 months)"', async () => {
      await renderCase(joelRecommended());

      expect(screen.getByText('Differs from the automated recommendation (₱160,000.00 over 24 months)')).toBeVisible();
    });

    it("shows Paolo Tan's reason and note beside the counter-offer", async () => {
      await renderCase(joelRecommended());

      const panel = screen.getByRole('region', { name: 'Your decision' });
      expect(within(panel).getByText(/Paolo Tan \(Loan officer\)/)).toBeVisible();
      expect(within(panel).getByText("Affordability: a lower instalment fits the applicant's income.", { selector: 'p' })).toBeVisible();
      expect(within(panel).getByText('Note: Lower instalment fits his take-home pay.')).toBeVisible();
    });

    it('shows the decision summary with score and grade', async () => {
      await renderCase(joelRecommended());

      expect(within(screen.getByRole('region', { name: 'Your decision' })).getByText('Score 612, grade C')).toBeVisible();
    });

    it('offers Approve, Decline and "Return to loan officer", all enabled', async () => {
      await renderCase(joelRecommended());

      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Return to loan officer' })).toBeEnabled();
    });

    it('says the terms match the automated recommendation when the loan officer approved the recommended terms', async () => {
      await renderCase(rafaelRecommended({ viewerAuthority: BEN }));

      expect(screen.getByText('Matches the automated recommendation.')).toBeVisible();
      expect(screen.queryByText(/Differs from the automated recommendation/)).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Approver outside authority', () => {
    const MESSAGE = '₱480,000.00 is above your approval authority of ₱250,000.00.';

    it('makes "Approve" unavailable on Rafael Gomez\'s case', async () => {
      await renderCase(rafaelRecommended());

      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    });

    it('shows the message "₱480,000.00 is above your approval authority of ₱250,000.00."', async () => {
      await renderCase(rafaelRecommended());

      expect(screen.getByText(MESSAGE, { exact: false })).toBeVisible();
    });

    it('ties the message to the unavailable Approve button', async () => {
      await renderCase(rafaelRecommended());

      expect(screen.getByRole('button', { name: 'Approve' })).toHaveAccessibleDescription(`Approve is unavailable. ${MESSAGE}`);
    });

    it('keeps "Decline" available', async () => {
      await renderCase(rafaelRecommended());

      expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
    });

    it('keeps "Return to loan officer" available', async () => {
      await renderCase(rafaelRecommended());

      expect(screen.getByRole('button', { name: 'Return to loan officer' })).toBeEnabled();
    });

    it('does not say the case is within his authority', async () => {
      await renderCase(rafaelRecommended());

      expect(screen.queryByText('This case is within your authority')).not.toBeInTheDocument();
    });

    it('sends nothing when he presses the unavailable "Approve"', async () => {
      await renderCase(rafaelRecommended());

      click(screen.getByRole('button', { name: 'Approve' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(decideMock).not.toHaveBeenCalled();
    });

    it('says "You have no approval authority recorded." and disables Approve for an approver without authority', async () => {
      await renderCase(
        rafaelRecommended({
          viewerAuthority: { maxAmount: null, grades: [], covers: false, reason: REVIEW_MESSAGES.noAuthority },
        }),
      );

      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
      expect(screen.getAllByText(/You have no approval authority recorded\./).length).toBeGreaterThan(0);
    });

    it('says grade C is outside the approver\'s grades and disables Approve', async () => {
      const reason = 'Grade C is outside your grades A, B.';
      await renderCase(
        joelRecommended({ viewerAuthority: { maxAmount: '1000000.00', grades: ['A', 'B'], covers: false, reason } }),
      );

      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
      expect(screen.getByText(reason, { exact: false })).toBeVisible();
    });
  });

  describe('Scenario: Approval confirmation', () => {
    it('shows "Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?" when Rina presses "Approve"', async () => {
      await renderCase(joelRecommended({ viewerAuthority: RINA }));

      click(screen.getByRole('button', { name: 'Approve' }));

      expect(screen.getByRole('dialog', { name: 'Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?' })).toBeVisible();
    });

    it('sends nothing until she confirms', async () => {
      await renderCase(joelRecommended({ viewerAuthority: RINA }));

      click(screen.getByRole('button', { name: 'Approve' }));

      expect(decideMock).not.toHaveBeenCalled();
    });

    it('sends nothing when she cancels the confirmation, and closes it', async () => {
      await renderCase(joelRecommended({ viewerAuthority: RINA }));
      click(screen.getByRole('button', { name: 'Approve' }));

      click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

      expect(decideMock).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('sends the approval for the case version with a UUID key, and no terms, once she confirms', async () => {
      decideMock.mockResolvedValue(joelRecommended());
      await renderCase(joelRecommended({ viewerAuthority: RINA }));

      click(screen.getByRole('button', { name: 'Approve' }));
      click(screen.getByRole('button', { name: 'Confirm approval' }));

      await waitFor(() => expect(decideMock).toHaveBeenCalledTimes(1));
      expect(decideMock).toHaveBeenCalledWith(JOEL_CASE_ID, { version: 4, decision: 'approve' }, expect.stringMatching(UUID));
    });

    it('shows the amount to the centavo in the confirmation', async () => {
      const centavos: RecommendationView = { ...JOEL_COUNTER_OFFER, amount: '120000.05' };
      await renderCase(joelRecommended({ viewerAuthority: RINA, recommendations: [centavos] }));

      click(screen.getByRole('button', { name: 'Approve' }));

      expect(screen.getByRole('dialog', { name: 'Approve ₱120,000.05 over 36 months, grade C, 1.6% a month?' })).toBeVisible();
    });

    it('asks for confirmation before declining as well, showing the terms and grade', async () => {
      await renderCase(joelRecommended({ viewerAuthority: RINA }));
      enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_AFFORDABILITY');
      enter(screen.getByLabelText('Note (required to decline or return)'), 'Too high for the income.');

      click(screen.getByRole('button', { name: 'Decline' }));

      expect(screen.getByRole('dialog', { name: /^Decline ₱120,000.00 over 36 months, grade C/ })).toBeVisible();
      expect(decideMock).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: Refusal shown on the page', () => {
    async function approveAndGetRefused() {
      decideMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'The case is at version 5, not 4.', {
          requestId: 'req-4401',
        }),
      );
      await renderCase(joelRecommended({ viewerAuthority: RINA }));
      click(screen.getByRole('button', { name: 'Approve' }));
      click(screen.getByRole('button', { name: 'Confirm approval' }));
      return screen.findByRole('alert');
    }

    it('shows "This case was changed by someone else. Reload the case to see its current state."', async () => {
      const alert = await approveAndGetRefused();

      expect(alert).toHaveTextContent('This case was changed by someone else. Reload the case to see its current state.');
    });

    it('shows a "Reload" control that goes back to the same case', async () => {
      const alert = await approveAndGetRefused();

      expect(within(alert).getByRole('link', { name: 'Reload' })).toHaveAttribute('href', `/cases/${JOEL_CASE_ID}`);
    });

    it('does not refresh the case or show it as approved after a refusal', async () => {
      await approveAndGetRefused();

      expect(nav.revalidatePath).not.toHaveBeenCalled();
      expect(screen.getAllByText('Recommended').length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText('Approved')).not.toBeInTheDocument();
    });

    it('does not show the raw API detail or the request id in place of the plain message', async () => {
      const alert = await approveAndGetRefused();

      expect(alert).not.toHaveTextContent('version 5');
    });

    it('shows the authority refusal from the API as a message that says nothing was saved', async () => {
      decideMock.mockRejectedValue(
        new ApiProblem(
          HTTP_STATUS.Forbidden,
          ProblemCode.AuthorityExceeded,
          '₱480,000.00 is above your approval authority of ₱250,000.00. An approver with a higher authority must decide this case.',
        ),
      );
      await renderCase(joelRecommended({ viewerAuthority: RINA }));
      click(screen.getByRole('button', { name: 'Approve' }));
      click(screen.getByRole('button', { name: 'Confirm approval' }));

      const alert = await screen.findByRole('alert');

      expect(alert).toHaveTextContent('An approver with a higher authority must decide this case.');
      expect(alert).toHaveTextContent('Nothing was saved.');
    });
  });

  describe('Scenario: Approver panel at phone width', () => {
    // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check the
    // structure that keeps a 360 px screen from scrolling sideways.
    it('has the recommendation, the authority and the three actions in the markup', async () => {
      await renderCase(joelRecommended());

      const panel = screen.getByRole('region', { name: 'Your decision' });
      expect(within(panel).getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
      expect(within(panel).getByText('Your authority: up to ₱250,000.00 for grades A, B, C')).toBeVisible();
      for (const name of ['Approve', 'Decline', 'Return to loan officer']) {
        expect(within(panel).getByRole('button', { name })).toBeVisible();
      }
    });

    it('makes each of the three actions full width on a phone', async () => {
      await renderCase(joelRecommended());

      for (const name of ['Approve', 'Decline', 'Return to loan officer']) {
        expect(screen.getByRole('button', { name })).toHaveClass('w-full');
      }
    });

    it('stacks the three actions in one column and puts them in a row only from 640 px up', async () => {
      await renderCase(joelRecommended());

      const row = screen.getByRole('button', { name: 'Approve' }).parentElement;
      expect(row?.className).toContain('flex-col');
      expect(row?.className).toContain('sm:flex-row');
    });

    it('uses no fixed pixel widths and no horizontal scroll container in the approver panel', async () => {
      const { container } = await renderCase(rafaelRecommended());

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('lets a long note and a long authority message wrap instead of overflowing', async () => {
      const LONG = 'Lorem'.repeat(40);
      await renderCase(rafaelRecommended({ recommendations: [{ ...RAFAEL_APPROVAL, note: LONG }] }));

      expect(screen.getByText(`Note: ${LONG}`).className).toMatch(/break-(words|all)/);
      const unavailable = screen.getByText(/Approve is unavailable\./);
      expect(unavailable.closest('[role="alert"], div')?.className ?? '').not.toMatch(/whitespace-nowrap/);
    });

    it('keeps the reason and note fields inside the screen with full-width form', async () => {
      await renderCase(joelRecommended());

      const form = screen.getByRole('form', { name: 'Decision' });
      expect(form).toHaveClass('w-full');
      expect(within(form).getByLabelText('Reason (required to decline)')).toBeVisible();
      expect(within(form).getByLabelText('Note (required to decline or return)')).toBeVisible();
    });

    it('lets the confirmation dialog shrink to the screen and stack its buttons on a phone', async () => {
      await renderCase(joelRecommended());

      click(screen.getByRole('button', { name: 'Approve' }));

      const dialog = screen.getByRole('dialog');
      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });
  });
});
