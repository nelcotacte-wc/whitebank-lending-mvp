import { REVIEW_MESSAGES } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase, NO_CASE_ACTIONS } from '@/test-support/application-fixtures';

// referral-recommendation "A missing override reason or note is named on its own field": each message once, only on
// the field that is missing, no banner, and the API's own refusal unchanged. Gaps beyond review-panels.test.tsx.

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { recommendAction } from './actions';
import { RecommendationPanel } from './recommendation-panel';
import { INITIAL_REVIEW_STATE } from './review-state';

const recommend = vi.mocked(recommendAction);
const KEY = '99999999-9999-4999-8999-999999999999';
const CHOOSE = 'Choose a reason.';
const ENTER = 'Enter a note.';

function renderForm(): void {
  render(<RecommendationPanel application={joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } })} idempotencyKey={KEY} />);
}

function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function enter(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

function send(): void {
  click(screen.getByRole('button', { name: 'Send recommendation' }));
}

function counterOfferWithTerms(): void {
  click(screen.getByRole('radio', { name: 'Counter-offer' }));
  enter(screen.getByLabelText('Counter-offer amount (PHP)'), '120000');
  enter(screen.getByLabelText('Counter-offer tenor (months)'), '36');
}

beforeEach(() => {
  recommend.mockReset();
  recommend.mockResolvedValue(INITIAL_REVIEW_STATE);
});
afterEach(cleanup);

describe('Each missing override field is named once, on its own field', () => {
  it('names the reason field and the note field, each exactly once, for a counter-offer with full terms and neither', () => {
    renderForm();
    counterOfferWithTerms();

    send();

    expect(screen.getAllByText(CHOOSE)).toHaveLength(1);
    expect(screen.getAllByText(ENTER)).toHaveLength(1);
    expect(screen.getByLabelText('Reason (required)')).toHaveAccessibleDescription(CHOOSE);
    expect(screen.getByLabelText('Note (required)')).toHaveAccessibleDescription(ENTER);
    expect(screen.getByLabelText('Counter-offer amount (PHP)')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Counter-offer tenor (months)')).not.toHaveAttribute('aria-invalid');
    expect(recommend).not.toHaveBeenCalled();
  });

  it('shows the same two messages on a decline with nothing filled in, and marks both fields invalid', () => {
    renderForm();
    click(screen.getByRole('radio', { name: 'Decline' }));

    send();

    expect(screen.getAllByText(CHOOSE)).toHaveLength(1);
    expect(screen.getAllByText(ENTER)).toHaveLength(1);
    expect(screen.getByLabelText('Reason (required)')).toBeInvalid();
    expect(screen.getByLabelText('Note (required)')).toBeInvalid();
  });

  it('names only the reason when a counter-offer has its terms and a note but no reason', () => {
    renderForm();
    counterOfferWithTerms();
    enter(screen.getByLabelText('Note (required)'), 'Lower instalment fits his take-home pay.');

    send();

    expect(screen.getAllByText(CHOOSE)).toHaveLength(1);
    expect(screen.queryByText(ENTER)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Note (required)')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Note (required)')).toHaveValue('Lower instalment fits his take-home pay.');
  });

  it('names only the note when a counter-offer has its terms and a reason but no note', () => {
    renderForm();
    counterOfferWithTerms();
    enter(screen.getByLabelText('Reason (required)'), 'RVW_AFFORDABILITY');

    send();

    expect(screen.getAllByText(ENTER)).toHaveLength(1);
    expect(screen.queryByText(CHOOSE)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Reason (required)')).toHaveValue('RVW_AFFORDABILITY');
  });

  it('names the reason and the note on their own fields together with a missing amount and tenor, each message once', () => {
    renderForm();
    click(screen.getByRole('radio', { name: 'Counter-offer' }));
    enter(screen.getByLabelText('Counter-offer amount (PHP)'), '');
    enter(screen.getByLabelText('Counter-offer tenor (months)'), '');

    send();

    expect(screen.getAllByText(CHOOSE)).toHaveLength(1);
    expect(screen.getAllByText(ENTER)).toHaveLength(1);
    expect(screen.getByLabelText('Counter-offer amount (PHP)')).toBeInvalid();
    expect(screen.getByLabelText('Counter-offer tenor (months)')).toBeInvalid();
  });

  it('never gathers the two sentences into one banner, and opens no confirmation', () => {
    renderForm();
    click(screen.getByRole('radio', { name: 'Decline' }));

    send();

    for (const element of screen.queryAllByRole('alert')) {
      const text = element.textContent ?? '';
      expect(text.includes(CHOOSE) && text.includes(ENTER), 'one element holding both sentences').toBe(false);
    }
    expect(screen.getByText(CHOOSE).nextElementSibling).toBeNull();
    expect(screen.getByLabelText('Reason (required)').nextElementSibling).toBe(screen.getByText(CHOOSE));
    expect(screen.getByLabelText('Note (required)').parentElement).toContainElement(screen.getByText(ENTER));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the override explanation once before sending, and still once after a refused send', () => {
    renderForm();
    click(screen.getByRole('radio', { name: 'Decline' }));
    expect(screen.getAllByText(REVIEW_MESSAGES.overrideReasonRequired)).toHaveLength(1);

    send();
    send();

    expect(screen.getAllByText(REVIEW_MESSAGES.overrideReasonRequired)).toHaveLength(1);
  });

  it('clears both messages and opens the confirmation once the fields are filled and sent again', () => {
    renderForm();
    click(screen.getByRole('radio', { name: 'Decline' }));
    send();

    enter(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required)'), 'Outside lending policy.');
    send();

    expect(screen.queryByText(CHOOSE)).not.toBeInTheDocument();
    expect(screen.queryByText(ENTER)).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Send this recommendation?' })).toBeVisible();
  });

  it('treats a note of only spaces as missing and keeps the spaces the person typed', () => {
    renderForm();
    click(screen.getByRole('radio', { name: 'Decline' }));
    enter(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required)'), '   \t  ');

    send();

    expect(screen.getAllByText(ENTER)).toHaveLength(1);
    expect(screen.getByLabelText('Note (required)')).toHaveValue('   \t  ');
    expect(screen.queryByText(CHOOSE)).not.toBeInTheDocument();
  });

  it('asks for neither a reason nor a note when the recommended terms are approved', () => {
    renderForm();
    click(screen.getByRole('radio', { name: 'Approve' }));

    send();

    expect(screen.queryByText(CHOOSE)).not.toBeInTheDocument();
    expect(screen.queryByText(ENTER)).not.toBeInTheDocument();
    expect(screen.queryByText(REVIEW_MESSAGES.overrideReasonRequired)).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Send this recommendation?' })).toBeVisible();
  });
});

describe("The API's own refusal is unchanged", () => {
  it('shows the API wording for a note it refuses, not the console wording', async () => {
    recommend.mockResolvedValue({ fieldErrors: [{ field: 'note', message: REVIEW_MESSAGES.noteRequired }], problem: null });
    renderForm();
    click(screen.getByRole('radio', { name: 'Decline' }));
    enter(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required)'), 'Outside lending policy.');
    send();

    click(screen.getByRole('button', { name: 'Confirm recommendation' }));

    expect(await screen.findByText(REVIEW_MESSAGES.noteRequired)).toBeVisible();
    await waitFor(() => expect(screen.getByLabelText('Note (required)')).toHaveAccessibleDescription(REVIEW_MESSAGES.noteRequired));
    expect(screen.queryByText(ENTER)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Note (required)')).toHaveValue('Outside lending policy.');
  });

  it('shows the API wording for a reason it refuses, on the reason field only', async () => {
    recommend.mockResolvedValue({ fieldErrors: [{ field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeUnknown }], problem: null });
    renderForm();
    click(screen.getByRole('radio', { name: 'Decline' }));
    enter(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required)'), 'Outside lending policy.');
    send();

    click(screen.getByRole('button', { name: 'Confirm recommendation' }));

    expect(await screen.findByText(REVIEW_MESSAGES.reasonCodeUnknown)).toBeVisible();
    expect(screen.getByLabelText('Reason (required)')).toHaveAccessibleDescription(REVIEW_MESSAGES.reasonCodeUnknown);
    expect(screen.getByLabelText('Note (required)')).not.toHaveAttribute('aria-invalid');
  });
});
