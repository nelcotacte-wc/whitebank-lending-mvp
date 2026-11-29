import type { ApplicationDetail } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase, NO_CASE_ACTIONS } from '@/test-support/application-fixtures';
import {
  CAN_RECHECK_BOTH,
  mariaBureauOutageCase,
  mariaKycOutageCase,
  mariaRecheckedCase,
} from '@/test-support/recheck-fixtures';

// decision-recheck "The case page offers the re-check to a loan officer": Re-check from the case page, Cancelling the
// confirmation sends nothing, Service still down shown on the page, No re-check action for others, Re-check at phone
// width. The API decides whether a re-check is allowed; the page reflects `actions.recheck`.

const actions = vi.hoisted(() => ({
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
vi.mock('./actions', () => actions);
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { CaseDetailView } from './case-detail-view';

const KEY = '66666666-6666-4666-8666-666666666666';
const NEXT_KEY = '77777777-7777-4777-8777-777777777777';
const BUREAU_BUTTON = 'Re-check credit bureau';
const KYC_BUTTON = 'Re-check KYC/AML';
const INITIAL = { fieldErrors: [], problem: null };

function show(application: ApplicationDetail): ReturnType<typeof render> {
  return render(<CaseDetailView application={application} idempotencyKey={KEY} />);
}

function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function panel(): HTMLElement {
  return screen.getByRole('region', { name: 'Re-check after an outage' });
}

function press(label: string): HTMLElement {
  click(within(panel()).getByRole('button', { name: label }));
  return screen.getByRole('dialog');
}

function confirm(): void {
  click(screen.getByRole('button', { name: 'Confirm re-check' }));
}

function sentForm(): FormData {
  const call = actions.recheckAction.mock.calls[0];
  if (!call) {
    throw new Error('recheckAction was not called');
  }
  return call[1] as FormData;
}

beforeEach(() => {
  for (const action of Object.values(actions)) {
    action.mockReset();
  }
});
afterEach(cleanup);

describe('decision-recheck: the case page offers the re-check to a loan officer', () => {
  describe('Scenario: Re-check from the case page', () => {
    it('offers "Re-check credit bureau" in a "Re-check after an outage" region on a bureau-outage case', () => {
      show(mariaBureauOutageCase());

      expect(within(panel()).getByRole('button', { name: BUREAU_BUTTON })).toBeVisible();
      expect(within(panel()).queryByRole('button', { name: KYC_BUTTON })).not.toBeInTheDocument();
    });

    it('offers "Re-check KYC/AML" on a KYC/AML-outage case', () => {
      show(mariaKycOutageCase());

      expect(within(panel()).getByRole('button', { name: KYC_BUTTON })).toBeVisible();
      expect(within(panel()).queryByRole('button', { name: BUREAU_BUTTON })).not.toBeInTheDocument();
    });

    it('offers one button per service when both were unavailable', () => {
      show(mariaBureauOutageCase({ actions: CAN_RECHECK_BOTH }));

      expect(within(panel()).getByRole('button', { name: BUREAU_BUTTON })).toBeVisible();
      expect(within(panel()).getByRole('button', { name: KYC_BUTTON })).toBeVisible();
    });

    it('says the service is simulated in the re-check region', () => {
      show(mariaBureauOutageCase());

      expect(panel()).toHaveTextContent(/simulated/i);
    });

    it('sends nothing until the confirmation is confirmed', () => {
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);

      expect(actions.recheckAction).not.toHaveBeenCalled();
    });

    it('asks for confirmation with a "Confirm re-check" button after "Cancel" when the button is pressed', () => {
      show(mariaBureauOutageCase());

      const dialog = press(BUREAU_BUTTON);

      const buttons = within(dialog).getAllByRole('button');
      expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Cancel', 'Confirm re-check']);
    });

    it('puts focus on Cancel when the confirmation opens', () => {
      show(mariaBureauOutageCase());

      const dialog = press(BUREAU_BUTTON);

      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    });

    it('names the credit bureau and the applicant in the confirmation', () => {
      show(mariaBureauOutageCase());

      const dialog = press(BUREAU_BUTTON);

      expect(dialog).toHaveTextContent(/credit bureau/i);
      expect(dialog).toHaveTextContent('Maria Santos');
    });

    it('names KYC/AML in the confirmation of "Re-check KYC/AML"', () => {
      show(mariaKycOutageCase());

      const dialog = press(KYC_BUTTON);

      expect(dialog).toHaveTextContent('KYC/AML');
    });

    it('sends the credit bureau, the case id and its version 3 when confirmed', async () => {
      actions.recheckAction.mockResolvedValue(INITIAL);
      const application = mariaBureauOutageCase();
      show(application);

      press(BUREAU_BUTTON);
      confirm();

      await waitFor(() => expect(actions.recheckAction).toHaveBeenCalledTimes(1));
      const form = sentForm();
      expect(form.get('service')).toBe('credit_bureau');
      expect(form.get('applicationId')).toBe(application.id);
      expect(form.get('version')).toBe('3');
    });

    it('sends KYC/AML when "Re-check KYC/AML" is confirmed, not the credit bureau', async () => {
      actions.recheckAction.mockResolvedValue(INITIAL);
      show(mariaBureauOutageCase({ actions: CAN_RECHECK_BOTH }));

      press(KYC_BUTTON);
      confirm();

      await waitFor(() => expect(actions.recheckAction).toHaveBeenCalledTimes(1));
      expect(sentForm().get('service')).toBe('kyc_aml');
    });

    it('sends the idempotency key the page was rendered with', async () => {
      actions.recheckAction.mockResolvedValue(INITIAL);
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();

      await waitFor(() => expect(actions.recheckAction).toHaveBeenCalledTimes(1));
      expect(sentForm().get('idempotencyKey')).toBe(KEY);
    });

    it('closes the confirmation once it is confirmed', async () => {
      actions.recheckAction.mockResolvedValue(INITIAL);
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('says the credit bureau was re-checked, with score 742 and grade A, and that he can now recommend', async () => {
      actions.recheckAction.mockResolvedValue(INITIAL);
      const { rerender } = show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();
      await waitFor(() => expect(actions.recheckAction).toHaveBeenCalledTimes(1));
      // The page revalidates: the re-checked case arrives with a fresh key.
      rerender(<CaseDetailView application={mariaRecheckedCase()} idempotencyKey={NEXT_KEY} />);

      const notice = await waitFor(() => {
        const region = screen.getAllByRole('status').find((candidate) => /re-checked/i.test(candidate.textContent ?? ''));
        expect(region).toBeDefined();
        return region as HTMLElement;
      });
      expect(notice).toHaveTextContent('Credit bureau re-checked');
      expect(notice).toHaveTextContent('742');
      expect(notice).toHaveTextContent(/grade A/i);
      expect(notice).toHaveTextContent(/recommend/i);
    });

    it('shows no re-check notice when the page has not changed yet', async () => {
      actions.recheckAction.mockResolvedValue(INITIAL);
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();
      await waitFor(() => expect(actions.recheckAction).toHaveBeenCalledTimes(1));

      expect(screen.getAllByRole('status').some((region) => /re-checked:/i.test(region.textContent ?? ''))).toBe(false);
    });

    it('offers no re-check action once the case has been re-checked', () => {
      show(mariaRecheckedCase());

      expect(screen.queryByRole('region', { name: 'Re-check after an outage' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: BUREAU_BUTTON })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Cancelling the confirmation sends nothing', () => {
    it('sends nothing when "Cancel" is pressed in the confirmation', () => {
      show(mariaBureauOutageCase());

      const dialog = press(BUREAU_BUTTON);
      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      expect(actions.recheckAction).not.toHaveBeenCalled();
    });

    it('closes the confirmation when "Cancel" is pressed', async () => {
      show(mariaBureauOutageCase());

      const dialog = press(BUREAU_BUTTON);
      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('leaves the case unchanged: no notice, no error, the button still offered', async () => {
      show(mariaBureauOutageCase());

      const dialog = press(BUREAU_BUTTON);
      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getAllByRole('status').some((region) => /re-checked:/i.test(region.textContent ?? ''))).toBe(false);
      expect(within(panel()).getByRole('button', { name: BUREAU_BUTTON })).toBeEnabled();
    });

    it('sends nothing when the confirmation is dismissed with Escape', () => {
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

      expect(actions.recheckAction).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: Service still down, shown on the page', () => {
    const STILL_DOWN =
      'Credit bureau (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back.';

    it('says the simulated credit bureau is still unavailable, nothing was changed, and to try again when it is back', async () => {
      actions.recheckAction.mockResolvedValue({ fieldErrors: [], problem: { message: STILL_DOWN, reload: false } });
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Credit bureau (simulated) is still unavailable');
      expect(alert).toHaveTextContent('Nothing was changed');
      expect(alert).toHaveTextContent('Try again when it is back');
    });

    it('shows the refusal inside the re-check region', async () => {
      actions.recheckAction.mockResolvedValue({ fieldErrors: [], problem: { message: STILL_DOWN, reload: false } });
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();

      const alert = await screen.findByRole('alert');
      expect(panel()).toContainElement(alert);
    });

    it('keeps the button so he can try again', async () => {
      actions.recheckAction.mockResolvedValue({ fieldErrors: [], problem: { message: STILL_DOWN, reload: false } });
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();

      await screen.findByRole('alert');
      expect(within(panel()).getByRole('button', { name: BUREAU_BUTTON })).toBeEnabled();
    });

    it('shows no success notice for a refused re-check', async () => {
      actions.recheckAction.mockResolvedValue({ fieldErrors: [], problem: { message: STILL_DOWN, reload: false } });
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();

      await screen.findByRole('alert');
      expect(screen.getAllByRole('status').some((region) => /re-checked:/i.test(region.textContent ?? ''))).toBe(false);
    });

    it('offers a way to reload the case when the page is out of date', async () => {
      actions.recheckAction.mockResolvedValue({
        fieldErrors: [],
        problem: { message: 'This case was changed by someone else. Reload the case to see its current state.', reload: true },
      });
      show(mariaBureauOutageCase());

      press(BUREAU_BUTTON);
      confirm();

      const alert = await screen.findByRole('alert');
      expect(within(alert).getByRole('link', { name: 'Reload' })).toBeVisible();
    });
  });

  describe('Scenario: No re-check action for others', () => {
    it("shows no re-check action to Rina Aquino on Maria Santos's bureau-outage case", () => {
      // The API gives an approver no re-check: the case is the same, `actions.recheck` is empty.
      show(mariaBureauOutageCase({ actions: { ...NO_CASE_ACTIONS, recheck: [] } }));

      expect(screen.queryByRole('region', { name: 'Re-check after an outage' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /re-check/i })).not.toBeInTheDocument();
    });

    it('shows no re-check action to Paolo Tan on Joel Reyes\'s case referred with both services answering', () => {
      show(joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }));

      expect(screen.queryByRole('region', { name: 'Re-check after an outage' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /re-check/i })).not.toBeInTheDocument();
    });

    it("shows Paolo Tan's other actions on Joel Reyes's case, with no re-check beside them", () => {
      show(joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }));

      expect(screen.getByRole('button', { name: 'Send recommendation' })).toBeInTheDocument();
      expect(screen.queryByText(/re-check after an outage/i)).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Re-check at phone width', () => {
    it('makes "Re-check credit bureau" full width on a phone and auto width from the sm breakpoint', () => {
      show(mariaBureauOutageCase());

      expect(within(panel()).getByRole('button', { name: BUREAU_BUTTON })).toHaveClass('w-full', 'sm:w-auto');
    });

    it('stacks the re-check buttons in a column on a phone and in a row from the sm breakpoint', () => {
      show(mariaBureauOutageCase({ actions: CAN_RECHECK_BOTH }));

      const form = within(panel()).getByRole('form', { name: 'Re-check' });
      expect(form).toHaveClass('w-full', 'flex-col', 'sm:flex-row');
    });

    it('uses no fixed pixel widths and no horizontal scroll container in the re-check region', () => {
      show(mariaBureauOutageCase({ actions: CAN_RECHECK_BOTH }));

      for (const element of [panel(), ...panel().querySelectorAll('*')]) {
        const classes = element.getAttribute('class') ?? '';
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('hides no part of the re-check region behind a breakpoint, so 1280 px shows what 360 px shows', () => {
      show(mariaBureauOutageCase());

      for (const element of [panel(), ...panel().querySelectorAll('*')]) {
        expect(element.getAttribute('class') ?? '').not.toMatch(/(^|\s)(hidden|sm:hidden|md:hidden|lg:hidden)(\s|$)/);
      }
    });

    it('lets the confirmation shrink to the screen and stack its buttons on a phone', () => {
      show(mariaBureauOutageCase());

      const dialog = press(BUREAU_BUTTON);

      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });
  });
});
