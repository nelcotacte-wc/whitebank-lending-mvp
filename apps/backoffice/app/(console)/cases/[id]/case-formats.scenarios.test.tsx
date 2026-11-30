import type { ApplicationDetail, ServiceResultView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAN_SUBMIT_BOOKING,
  joelDisbursedCase,
  joelReferredCase,
  joelReplayMatches,
  mariaApprovedCase,
  mariaBookedCase,
  mariaDisbursedCase,
  mariaPendingCheckCase,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

// console-ux "Dates and money read the same way everywhere": scans of whole case pages for the old date style, bare
// amounts, and the monospaced and tabular faces. Adversarial gaps beyond case-readability.scenarios.test.tsx.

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
import { ReplayResult } from './replay-result';

const KEY = '77777777-7777-4777-8777-777777777777';

const PAGES: readonly (readonly [string, ApplicationDetail])[] = [
  ['auto-approved', mariaApprovedCase()],
  ['referred', joelReferredCase()],
  ['auto-declined', ramonDeclinedCase()],
  ['pending check', mariaPendingCheckCase({ actions: { ...CAN_SUBMIT_BOOKING, submitBooking: false } })],
  ['booked', mariaBookedCase()],
  ['disbursed (Maria)', mariaDisbursedCase()],
  ['disbursed (Joel)', joelDisbursedCase()],
];

const ISO_DATE = /\d{4}-\d{2}-\d{2}/;
const INSTANT_TEXT = /^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (AM|PM) \(Manila\)$/;
const PESOS_ONLY = /^₱\d{1,3}(,\d{3})*\.\d{2}$/;
/** A decimal with exactly two places that is not part of a peso amount. */
const BARE_AMOUNT = /(?<![₱\d,.])\d+\.\d{2}(?![\d%])/;

/** Everything a reader can see or hear as text: text nodes plus label and title attributes. */
function readableText(root: HTMLElement): string {
  const attributes = [...root.querySelectorAll('[aria-label], [title], [alt]')].map(
    (element) => `${element.getAttribute('aria-label') ?? ''} ${element.getAttribute('title') ?? ''} ${element.getAttribute('alt') ?? ''}`,
  );
  return [root.textContent ?? '', ...attributes].join('\n');
}

afterEach(cleanup);

const TABS = ['overview', 'decision', 'record', 'history'] as const;

/** The four tabs of one case, side by side in one container, so a format rule is checked across the whole case. */
function renderAllTabs(application: ApplicationDetail): { readonly container: HTMLElement } {
  const whole = document.createElement('div');
  for (const tab of TABS) {
    const { container, unmount } = render(<CaseDetailView application={application} tab={tab} idempotencyKey={KEY} />);
    whole.insertAdjacentHTML('beforeend', container.innerHTML);
    unmount();
  }
  return { container: whole };
}

describe('One date style on every kind of case page', () => {
  it.each(PAGES)('shows no "2026-11-29" style date or instant in the text of a %s case', (_name, application) => {
    const { container } = renderAllTabs(application);

    expect(readableText(container)).not.toMatch(ISO_DATE);
  });

  it('shows no ISO date in the replay result either', () => {
    const { container } = render(<ReplayResult result={joelReplayMatches()} storedReasons={joelReferredCase().decision.reasons} />);

    expect(readableText(container)).not.toMatch(ISO_DATE);
  });

  it.each(PAGES)('writes every <time> as a day-first Manila instant on a %s case', (_name, application) => {
    const { container } = renderAllTabs(application);

    const times = [...container.querySelectorAll('time')];
    expect(times.length).toBeGreaterThan(0);
    for (const time of times) {
      expect(time.textContent, `time ${time.getAttribute('datetime')}`).toMatch(INSTANT_TEXT);
    }
  });

  it('keeps the machine-readable instant on each <time> while the visible text is day-first', () => {
    const { container } = renderAllTabs(joelDisbursedCase());

    for (const time of container.querySelectorAll('time')) {
      expect(time.getAttribute('datetime')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(time.textContent).not.toMatch(/^\d{4}/);
    }
  });

  it('writes the offer, value, maturity and schedule dates of a disbursed case as calendar dates', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    expect(screen.getByText('Value date', { selector: 'dt' }).nextElementSibling).toHaveTextContent(/^15 Dec 2026$/);
    expect(screen.getByText('Maturity date', { selector: 'dt' }).nextElementSibling).toHaveTextContent(/^15 Dec 2029$/);
    const region = screen.getByRole('region', { name: 'Schedule lines' });
    const rows = within(region).getAllByRole('row', { hidden: true });
    expect(rows[1]).toHaveTextContent('15 Jan 2027');
    expect(rows[36]).toHaveTextContent('15 Dec 2029');
  });

  it('writes the decision date with no leading zero on the day', () => {
    render(<CaseDetailView application={joelReferredCase()} tab="record" idempotencyKey={KEY} />);

    expect(screen.getByText('Decision date', { selector: 'dt' }).nextElementSibling).toHaveTextContent(/^3 Mar 2026$/);
  });
});

describe('One money style on every kind of case page', () => {
  it.each(PAGES)('shows no bare two-decimal amount without the peso sign on a %s case', (_name, application) => {
    const { container } = renderAllTabs(application);

    expect(readableText(container)).not.toMatch(BARE_AMOUNT);
  });

  it.each(PAGES)('writes every peso amount with the sign, thousands separators and two decimals on a %s case', (_name, application) => {
    const { container } = renderAllTabs(application);

    const leaves = [...container.querySelectorAll('span, dd, td')].filter(
      (element) => element.children.length === 0 && (element.textContent ?? '').includes('₱'),
    );
    expect(leaves.length).toBeGreaterThan(0);
    for (const leaf of leaves) {
      const amounts = (leaf.textContent ?? '').match(/₱[\d,.]*\d/g) ?? [];
      expect(amounts.length, `amount in "${leaf.textContent}"`).toBeGreaterThan(0);
      for (const amount of amounts) {
        expect(amount).toMatch(PESOS_ONLY);
      }
    }
  });

  it.each(PAGES)('gives every standalone amount tabular figures on a %s case', (_name, application) => {
    const { container } = renderAllTabs(application);

    const leaves = [...container.querySelectorAll('span, dd, td')].filter((element) => PESOS_ONLY.test(element.textContent ?? '') && element.children.length === 0);
    expect(leaves.length).toBeGreaterThan(0);
    for (const leaf of leaves) {
      expect(leaf.closest('.tabular-nums'), `amount ${leaf.textContent}`).not.toBeNull();
    }
  });
});

describe('Monospaced faces', () => {
  it.each(PAGES)('sets every <time> in the monospaced face on a %s case', (_name, application) => {
    const { container } = renderAllTabs(application);

    for (const time of container.querySelectorAll('time')) {
      expect(time, `time ${time.getAttribute('datetime')}`).toHaveClass('font-mono');
    }
  });

  it('sets the loan account number in the monospaced face', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    expect(screen.getByText('SIM-LA-482914', { selector: 'span.font-mono' })).toBeVisible();
  });
});

describe('Money in simulated service results', () => {
  function withBureauDetails(details: ServiceResultView['details']): ApplicationDetail {
    const base = joelReferredCase();
    return {
      ...base,
      decision: {
        ...base.decision,
        services: base.decision.services.map((service) => (service.service === 'credit_bureau' ? { ...service, details } : service)),
      },
    };
  }

  function obligations(): HTMLElement {
    return screen.getByText('Monthly obligations', { selector: 'dt' }).nextElementSibling as HTMLElement;
  }

  it.each([
    ['12000', '₱12,000.00'],
    ['12000.5', '₱12,000.50'],
    ['0.00', '₱0.00'],
    ['999.99', '₱999.99'],
    ['1234567.80', '₱1,234,567.80'],
    ['1000000', '₱1,000,000.00'],
    ['12000.005', '₱12,000.01'],
  ])('reads monthly obligations of %s as %s', (value, text) => {
    render(<CaseDetailView application={withBureauDetails({ monthlyObligations: value })} tab="decision" idempotencyKey={KEY} />);

    expect(obligations()).toHaveTextContent(text);
    expect(obligations().firstElementChild).toHaveClass('tabular-nums');
  });

  it.each(['n/a', '-5.00', '1,200.00', '12000.00 PHP', ''])('shows monthly obligations of %j as received, without a peso sign', (value) => {
    render(<CaseDetailView application={withBureauDetails({ monthlyObligations: value })} tab="decision" idempotencyKey={KEY} />);

    expect(obligations().textContent).not.toContain('₱');
    expect(obligations().textContent).toBe(value);
  });

  it('shows a numeric monthly obligations value as the number, never as pesos', () => {
    render(<CaseDetailView application={withBureauDetails({ monthlyObligations: 12000 })} tab="decision" idempotencyKey={KEY} />);

    expect(obligations()).toHaveTextContent(/^12000$/);
  });

  it('does not turn a count or a flag into pesos', () => {
    render(
      <CaseDetailView
        application={withBureauDetails({ tradeLines: 12000, existingDefault: false, reference: '12000.00' })}
        tab="decision"
        idempotencyKey={KEY}
      />,
    );

    expect(screen.getByText('Trade lines', { selector: 'dt' }).nextElementSibling).toHaveTextContent(/^12000$/);
    expect(screen.getByText('Reference', { selector: 'dt' }).nextElementSibling).toHaveTextContent(/^12000\.00$/);
  });

  it('shows a dash for a missing money detail rather than "₱null"', () => {
    render(<CaseDetailView application={withBureauDetails({ monthlyObligations: null })} tab="decision" idempotencyKey={KEY} />);

    expect(obligations().textContent).not.toContain('₱');
    expect(obligations().textContent).not.toContain('null');
  });
});

describe('Age and score read alike on every outcome', () => {
  it.each([
    [21, '21 years'],
    [65, '65 years'],
    [99, '99 years'],
  ])('writes the header age %i as "%s"', (age, text) => {
    const base = joelReferredCase();
    render(<CaseDetailView application={{ ...base, applicant: { ...base.applicant, ageYears: age } }} idempotencyKey={KEY} />);

    expect(screen.getByText('Age', { selector: 'dt' }).nextElementSibling).toHaveTextContent(new RegExp(`^${text}$`));
  });

  it('reads "Not scored" in the summary and the banner for an auto-declined case that was never scored', () => {
    render(<CaseDetailView application={ramonDeclinedCase()} tab="decision" idempotencyKey={KEY} />);

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).getByText('Score', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Not scored');
    cleanup();
    render(<CaseDetailView application={ramonDeclinedCase()} idempotencyKey={KEY} />);
    expect(within(screen.getByRole('region', { name: 'Decision outcome' })).getByText(/Not scored/)).toBeVisible();
  });

  it('shows the same score number in the banner and the summary for an auto-approved case', () => {
    const application = mariaApprovedCase();
    render(<CaseDetailView application={application} tab="decision" idempotencyKey={KEY} />);

    const score = String(application.decision.score);
    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).getByText('Score', { selector: 'dt' }).nextElementSibling).toHaveTextContent(new RegExp(`^${score}$`));
    cleanup();
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);
    expect(within(screen.getByRole('region', { name: 'Decision outcome' })).getByText(new RegExp(`Score ${score}, grade`))).toBeVisible();
  });

  it('shows a dash, not a badge, for the grade of an unscored case', () => {
    render(<CaseDetailView application={ramonDeclinedCase()} tab="decision" idempotencyKey={KEY} />);

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).queryByRole('img', { name: /^Grade / })).not.toBeInTheDocument();
    expect(within(summary).getByText('Grade', { selector: 'dt' }).nextElementSibling).not.toBeEmptyDOMElement();
  });
});
