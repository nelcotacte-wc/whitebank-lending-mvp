import type {
  ApplicationDetail,
  ApplicationStatus,
  ApproverDecisionView,
  DecisionGrade,
  RecommendationView,
  ViewerAuthorityView,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  joelDisbursedCase,
  joelReferredCase,
  JOEL_ACCOUNT_NUMBER,
  NO_CASE_ACTIONS,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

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

import { approverDecisionAction } from './actions';
import { ApproverPanel } from './approver-panel';
import { CaseDetailView } from './case-detail-view';
import { RecommendationPanel } from './recommendation-panel';

// console-ux "Status pills show a tone, a dot or icon and a label", "Grades show as a badge", and the tabular-figures
// and monospace sentence of "Dates and money read the same way everywhere", as the case page renders them.

const KEY = '55555555-5555-4555-8555-555555555555';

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
const RINA: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };

function withGrade(grade: DecisionGrade | null): ApplicationDetail {
  const base = joelReferredCase({ actions: NO_CASE_ACTIONS });
  return { ...base, decision: { ...base.decision, grade } };
}

function recommended(grade: DecisionGrade | null = 'C'): ApplicationDetail {
  const base = withGrade(grade);
  return {
    ...base,
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: RINA,
    actions: { ...NO_CASE_ACTIONS, decide: true },
    pricing: { monthlyAddOnRatePercent: '1.6000', processingFeeRatePercent: '2.0000' },
  };
}

function gradeBadges(): HTMLElement[] {
  return screen.queryAllByRole('img', { name: /^Grade [A-E]$/ });
}

/** Every text node whose whole content satisfies `test`, with the element it sits in. */
function textElements(root: HTMLElement, test: (text: string) => boolean): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = (node.textContent ?? '').trim();
    if (text !== '' && test(text) && node.parentElement !== null) {
      found.push(node.parentElement);
    }
  }
  return found;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Approved reads as a state, not a button (case page)', () => {
  function approved(): ApplicationDetail {
    return joelReferredCase({ status: 'APPROVED', recommendations: [COUNTER_OFFER], approverDecisions: [APPROVAL], actions: NO_CASE_ACTIONS });
  }

  it('shows one status pill "Approved" in the ok tone in the case header', () => {
    const { container } = render(<CaseDetailView application={approved()} idempotencyKey={KEY} />);

    const pills = container.querySelectorAll('[data-tone]');
    expect(pills).toHaveLength(1);
    expect(pills[0]).toHaveAttribute('data-tone', 'ok');
    expect(pills[0]).toHaveTextContent(/^Approved$/);
    expect(screen.getByRole('heading', { level: 1 }).parentElement).toContainElement(pills[0] as HTMLElement);
  });

  it('does not make the status a button or a link, and uses no button colours', () => {
    const { container } = render(<CaseDetailView application={approved()} idempotencyKey={KEY} />);

    const pill = container.querySelector('[data-tone]') as HTMLElement;
    expect(pill.closest('button, a')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approved' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Approved' })).not.toBeInTheDocument();
    expect(pill.className).not.toMatch(/(bg|text|border)-(primary|accent|secondary)(?![-\w])/);
  });

  it.each<readonly [ApplicationStatus, string, string]>([
    ['REFERRED', 'warn', 'Referred for review'],
    ['AUTO_DECLINED', 'bad', 'Auto-declined'],
    ['DRAFT', 'neutral', 'Draft'],
    ['DISBURSED', 'ok', 'Disbursed'],
  ])('shows %s in the %s tone with the label "%s"', (status, tone, label) => {
    const { container } = render(<CaseDetailView application={joelReferredCase({ status, actions: NO_CASE_ACTIONS })} idempotencyKey={KEY} />);

    const pill = container.querySelector('[data-tone]') as HTMLElement;
    expect(pill).toHaveAttribute('data-tone', tone);
    expect(pill).toHaveTextContent(new RegExp(`^${label}$`));
  });
});

describe('Grade badge in the decision summary', () => {
  it.each<DecisionGrade>(['A', 'B', 'C', 'D', 'E'])('shows grade %s as a badge named "Grade %s" and the banner score line as text', (grade) => {
    render(<CaseDetailView application={withGrade(grade)} tab="decision" idempotencyKey={KEY} />);

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).getByRole('img', { name: `Grade ${grade}` })).toHaveTextContent(grade);
    cleanup();
    render(<CaseDetailView application={withGrade(grade)} idempotencyKey={KEY} />);
    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByText(`Score 612, grade ${grade}`).children).toHaveLength(0);
    expect(within(banner).queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows the badge as the value of the "Grade" term, and only there on a referred case', () => {
    render(<CaseDetailView application={withGrade('C')} tab="decision" idempotencyKey={KEY} />);

    const badges = gradeBadges();
    expect(badges).toHaveLength(1);
    expect(badges[0]?.closest('dd')?.previousElementSibling).toHaveTextContent(/^Grade$/);
  });

  it('shows no badge anywhere when the case has no grade', () => {
    render(<CaseDetailView application={withGrade(null)} tab="decision" idempotencyKey={KEY} />);

    expect(gradeBadges()).toHaveLength(0);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows no badge for an unscored auto-declined case, and the Grade term is still listed', () => {
    render(<CaseDetailView application={{ ...ramonDeclinedCase(), actions: NO_CASE_ACTIONS }} tab="decision" idempotencyKey={KEY} />);

    expect(gradeBadges()).toHaveLength(0);
    expect(screen.getByText('Grade', { selector: 'dt' }).nextElementSibling?.textContent).not.toMatch(/[A-E]\b/);
  });

  it('shows no badge text "undefined" or "null" for a missing grade', () => {
    const { container } = render(<CaseDetailView application={withGrade(null)} tab="decision" idempotencyKey={KEY} />);

    const value = within(container).getByText('Grade', { selector: 'dt' }).nextElementSibling as HTMLElement;
    expect(value.textContent).not.toMatch(/undefined|null/i);
    expect(value.textContent?.trim()).not.toBe('');
  });
});

describe('Grades inside sentences stay text (approver view)', () => {
  it('has exactly one badge on the page, the decision summary value, and none in the approver panel', () => {
    render(<CaseDetailView application={recommended()} tab="decision" idempotencyKey={KEY} />);

    expect(gradeBadges()).toHaveLength(1);
    cleanup();
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);
    const panel = screen.getByRole('region', { name: 'Your decision' });
    expect(within(panel).queryByRole('img')).not.toBeInTheDocument();
    expect(within(panel).getByText('Score 612, grade C').children).toHaveLength(0);
  });

  it('keeps the approval confirmation title as plain text with no badge inside the dialog', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent="1.6000" />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    const dialog = screen.getByRole('dialog', { name: 'Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?' });
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
    expect(dialog.querySelector('[data-grade]')).toBeNull();
  });

  it('keeps the decline confirmation title as plain text for the same terms', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent="1.6000" />);
    fireEvent.change(screen.getByLabelText('Reason (required to decline)'), { target: { value: 'RVW_POLICY' } });
    fireEvent.change(screen.getByLabelText('Note (required to decline or return)'), { target: { value: 'Outside policy.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
    expect(dialog.querySelector('[data-grade]')).toBeNull();
  });

  it('keeps the authority line as one text node with all its grades, never a badge per grade', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent="1.6000" />);

    const line = screen.getByText('Your authority: up to ₱250,000.00 for grades A, B, C');
    expect(line.children).toHaveLength(0);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('keeps "grade not available" as text when the decision has no grade', () => {
    render(<ApproverPanel application={recommended(null)} idempotencyKey={KEY} monthlyRatePercent={null} />);

    expect(screen.getByText('Score 612, grade not available')).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('keeps an API refusal that names a grade as plain text in the alert', async () => {
    vi.mocked(approverDecisionAction).mockResolvedValue({
      fieldErrors: [],
      problem: { message: 'Grade C is outside the authority of this approver.', reload: false },
    });
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent="1.6000" />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm approval' }));

    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(alert).toHaveTextContent('Grade C is outside the authority of this approver.'));
    expect(within(alert).queryByRole('img')).not.toBeInTheDocument();
    expect(alert.querySelector('[data-grade]')).toBeNull();
  });

  it('keeps the earlier approval summary "grade C" as text on the case page', () => {
    const application = joelReferredCase({
      status: 'APPROVED',
      recommendations: [COUNTER_OFFER],
      approverDecisions: [APPROVAL],
      actions: NO_CASE_ACTIONS,
    });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const sentences = screen.getAllByText(/₱120,000\.00 over 36 months, grade C/);
    expect(sentences.length).toBeGreaterThan(0);
    for (const sentence of sentences) {
      expect(sentence.querySelector('[data-grade]')).toBeNull();
    }
    cleanup();
    render(<CaseDetailView application={application} tab="decision" idempotencyKey={KEY} />);
    expect(gradeBadges()).toHaveLength(1);
  });
});

describe('The recommendation form shows the automated grade as its own labelled value', () => {
  it('shows the grade as a badge named "Grade C"', () => {
    const application = joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } });
    render(<RecommendationPanel application={application} idempotencyKey={KEY} />);

    expect(screen.getByRole('img', { name: 'Grade C' })).toHaveTextContent('C');
  });

  it('shows no badge and no stray Grade label when the decision has no grade', () => {
    const base = joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } });
    const application = { ...base, decision: { ...base.decision, grade: null } };
    render(<RecommendationPanel application={application} idempotencyKey={KEY} />);

    expect(gradeBadges()).toHaveLength(0);
    expect(screen.queryByText('Grade')).not.toBeInTheDocument();
  });
});

describe('Types on a disbursed case page', () => {
  function disbursedPage(): HTMLElement {
    return render(<CaseDetailView application={{ ...joelDisbursedCase(), actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} />).container;
  }

  it('shows every peso amount that stands alone with tabular figures', () => {
    const page = disbursedPage();

    const amounts = textElements(page, (text) => /^₱[\d,]+\.\d{2}$/.test(text));
    expect(amounts.length).toBeGreaterThan(10);
    const without = amounts.filter((element) => element.closest('.tabular-nums') === null).map((element) => element.outerHTML);
    expect(without).toEqual([]);
  });

  it('shows every loan account number that stands alone in a monospaced face', () => {
    const page = disbursedPage();

    const numbers = textElements(page, (text) => text === JOEL_ACCOUNT_NUMBER);
    expect(numbers.length).toBeGreaterThan(0);
    const without = numbers.filter((element) => element.closest('.font-mono') === null).map((element) => element.outerHTML);
    expect(without).toEqual([]);
  });

  it('shows every moment in time in a monospaced time element', () => {
    const page = disbursedPage();

    const moments = textElements(page, (text) => /\(Manila\)$/.test(text));
    expect(moments.length).toBeGreaterThan(5);
    for (const moment of moments) {
      const time = moment.closest('time');
      expect(time, moment.outerHTML).not.toBeNull();
      expect(time).toHaveClass('font-mono');
    }
  });

  it('keeps a datetime attribute on every time element, and it parses', () => {
    const page = disbursedPage();

    const times = Array.from(page.querySelectorAll('time'));
    expect(times.length).toBeGreaterThan(5);
    for (const time of times) {
      const value = time.getAttribute('datetime');
      expect(value, time.outerHTML).toMatch(/^\d{4}-\d{2}-\d{2}/);
      expect(Number.isNaN(Date.parse(value ?? ''))).toBe(false);
    }
  });

  it('puts each moment in a time element whose datetime is the machine value, not the shown text', () => {
    const page = disbursedPage();

    for (const time of Array.from(page.querySelectorAll('time'))) {
      expect(time.getAttribute('datetime')).not.toMatch(/Manila/);
      expect(time.getAttribute('datetime')).not.toBe(time.textContent);
    }
  });
});
