import { type AdminCreditPolicyView, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';
import { conditionText, percentText, pointsText, rateText } from './credit-policy-text';

// Scenarios of admin-read-only-views: the Credit policy page. Only the API client and the Next.js runtime are faked.
// The layout is checked by class: jsdom has no viewport, so the phone and desktop rules are read from the breakpoint classes.

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getConsoleHome: vi.fn(),
  getCreditPolicy: vi.fn(),
}));

import { ApiProblem, getConsoleHome, getCreditPolicy } from '@/lib/api-client';
import { resolvePage } from '@/test-support/resolve-page';
import CreditPolicyPage from './page';

const HOME = {
  user: { id: 'u-1', displayName: 'Leo Santiago', role: 'tenant_admin' as const },
  console: 'admin' as const,
  available: [],
  upcoming: [],
};

const POLICY: AdminCreditPolicyView = {
  product: {
    code: 'PL', name: 'Personal loan v1', version: 1, minAmount: '20000.00', maxAmount: '500000.00', autoApprovalLimit: '300000.00',
    minTenorMonths: 6, maxTenorMonths: 36, processingFeeRate: '2.0000',
    gradeRates: [
      { grade: 'A', monthlyRate: '1.2000' }, { grade: 'B', monthlyRate: '1.4000' }, { grade: 'C', monthlyRate: '1.6000' },
      { grade: 'D', monthlyRate: '1.8000' }, { grade: 'E', monthlyRate: '2.0000' },
    ],
  },
  ruleSet: {
    name: 'Rule set v1', version: 'v1',
    knockouts: [
      { description: 'Applicant is under 21 or over 65.' },
      { description: 'Sanctions match on the simulated KYC/AML check.' },
      { description: 'Existing default on the simulated credit bureau report.' },
    ],
    referralTriggers: [
      { description: 'Debt-to-income is above the limit.', threshold: '0.40' },
      { description: 'Thin credit bureau file.', threshold: null },
    ],
    bands: { approveFromScore: 700, referFromScore: 600 },
    gradeMinimumScores: [{ grade: 'A', minScore: 740 }, { grade: 'B', minScore: 700 }, { grade: 'C', minScore: 600 }, { grade: 'D', minScore: 560 }, { grade: 'E', minScore: 0 }],
  },
  scorecard: {
    name: 'Scorecard v1', version: 'v1', basePoints: 552,
    factors: [
      {
        label: 'Credit file depth',
        points: [{ label: 'Full file', bound: null, points: 45 }, { label: 'No file', bound: null, points: -10 }, { label: 'Thin file', bound: null, points: 0 }],
      },
      {
        label: 'Debt-to-income ratio',
        points: [
          { label: 'Ratio below 0.25', bound: { kind: 'below', value: '0.25' }, points: 45 },
          { label: 'Ratio below 0.45', bound: { kind: 'below', value: '0.45' }, points: 0 },
          { label: 'Ratio 0.45 or above', bound: { kind: 'from', value: '0.45' }, points: -35 },
          { label: 'Not stated', bound: null, points: 5 },
        ],
      },
    ],
    recommendedAmount: { incomeMultiple: '3', roundDownTo: '1000' },
  },
};

beforeEach(() => {
  vi.mocked(getConsoleHome).mockReset().mockResolvedValue(HOME);
  vi.mocked(getCreditPolicy).mockReset().mockResolvedValue(POLICY);
  nav.redirect.mockClear();
});

function panel(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

describe('Scenario: The product in force', () => {
  it('shows the limits, the fee and the monthly rate for grades A to E', async () => {
    render(await resolvePage(CreditPolicyPage));

    const product = panel('Personal loan v1');
    expect(product).toHaveTextContent('Product PL · version v1');
    expect(within(product).getByText('Amount').nextElementSibling).toHaveTextContent('₱20,000.00 to ₱500,000.00');
    expect(within(product).getByText('Tenor').nextElementSibling).toHaveTextContent('6 to 36 months');
    expect(within(product).getByText('Auto-approval limit').nextElementSibling).toHaveTextContent('₱300,000.00');
    expect(within(product).getByText('Processing fee').nextElementSibling).toHaveTextContent('2% of the amount');
    const rates = within(within(product).getByRole('list', { name: 'Monthly rate by grade' })).getAllByRole('listitem');
    expect(rates.map((tile) => [within(tile).getByRole('img').getAttribute('aria-label'), tile.textContent?.replace(/^[A-E]/, '')])).toEqual([
      ['Grade A', '1.2%'], ['Grade B', '1.4%'], ['Grade C', '1.6%'], ['Grade D', '1.8%'], ['Grade E', '2.0%'],
    ]);
  });
});

describe('Scenario: The rule set in force', () => {
  it('lists knockouts and referral triggers with their limits in two cards', async () => {
    render(await resolvePage(CreditPolicyPage));

    const rules = panel('Rule set v1');
    expect(rules).toHaveTextContent('version v1');
    const knockouts = within(rules).getByRole('heading', { name: 'Knockouts (the application is declined)' }).parentElement?.parentElement as HTMLElement;
    const triggers = within(rules).getByRole('heading', { name: 'Referral triggers (a person decides)' }).parentElement?.parentElement as HTMLElement;
    expect(within(knockouts).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Applicant is under 21 or over 65.',
      'Sanctions match on the simulated KYC/AML check.',
      'Existing default on the simulated credit bureau report.',
    ]);
    expect(within(triggers).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Debt-to-income is above the limit.limit 40%',
      'Thin credit bureau file.',
    ]);
    expect(knockouts.className).toContain('border-t-destructive');
    expect(triggers.className).toContain('border-t-warning');
    // The circle marks are decorative and kept out of the accessible text.
    expect(knockouts.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(triggers.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('draws the decision bands as one scale, each band named in words', async () => {
    render(await resolvePage(CreditPolicyPage));

    const rules = panel('Rule set v1');
    const bands = within(within(rules).getByRole('list', { name: 'Decision bands' })).getAllByRole('listitem');
    expect(bands.map((band) => band.textContent)).toEqual([
      'DeclineBelow score 600',
      'ReferFrom score 600 up to the approve score',
      'ApproveFrom score 700',
    ]);
    expect(bands[0]?.className).toContain('bg-destructive-soft');
    expect(bands[1]?.className).toContain('bg-warning-soft');
    expect(bands[2]?.className).toContain('bg-success-soft');
    expect(within(rules).getByText('Knockouts and referral triggers apply first, whatever the score.')).toBeVisible();
  });
});

describe('Scenario: The scorecard in force', () => {
  it('shows the base points, the recommended amount and the lowest score for each grade', async () => {
    render(await resolvePage(CreditPolicyPage));

    const card = panel('Scorecard v1');
    expect(within(card).getByText('Base points').nextElementSibling).toHaveTextContent('552');
    expect(within(card).getByText('Recommended amount').nextElementSibling).toHaveTextContent('3 times monthly income, rounded down to ₱1,000.00');
    const tiles = within(within(card).getByRole('list', { name: 'Lowest score for each grade' })).getAllByRole('listitem');
    expect(tiles.map((tile) => [within(tile).getByRole('img').getAttribute('aria-label'), tile.textContent?.replace(/^[A-E]/, '')])).toEqual([
      ['Grade A', 'from740'], ['Grade B', 'from700'], ['Grade C', 'from600'], ['Grade D', 'from560'], ['Grade E', 'from0'],
    ]);
  });

  it('shows each factor as a card of conditions and signed points, a real minus in red, ratios from the bound', async () => {
    render(await resolvePage(CreditPolicyPage));

    const card = panel('Scorecard v1');
    const depth = within(card).getByRole('table', { name: 'Credit file depth: points' });
    expect(within(depth).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['Full file+45', 'No file−10', 'Thin file0']);
    expect(within(depth).getByText('−10').className).toContain('text-destructive');
    expect(within(depth).getByText('+45').className).not.toContain('text-destructive');
    const ratio = within(card).getByRole('table', { name: 'Debt-to-income ratio: points' });
    expect(within(ratio).getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
      'Ratio below 25%+45', 'Ratio below 45%0', '45% or above−35', 'Not stated+5',
    ]);
    expect(within(card).getByRole('heading', { level: 4, name: 'Credit file depth' })).toBeVisible();
    expect(within(depth).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Condition', 'Points']);
  });
});

describe('Scenario: Versions are named and the replay line is shown', () => {
  it('names the three versions and says decisions can be replayed', async () => {
    render(await resolvePage(CreditPolicyPage));

    expect(panel('Personal loan v1')).toHaveTextContent('version v1');
    expect(panel('Rule set v1')).toHaveTextContent('version v1');
    expect(panel('Scorecard v1')).toHaveTextContent('version v1');
    expect(screen.getByText('Every decision records the product, rule set and scorecard versions it used, so it can be replayed.')).toBeVisible();
  });

  it('offers jump links to the three panels, each pointing at an id on the page', async () => {
    render(await resolvePage(CreditPolicyPage));

    const links = within(screen.getByRole('navigation', { name: 'Policy sections' })).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Personal loan v1', 'Rule set v1', 'Scorecard v1']);
    for (const [index, name] of ['Personal loan v1', 'Rule set v1', 'Scorecard v1'].entries()) {
      const target = links[index]?.getAttribute('href')?.slice(1) ?? '';
      expect(target).not.toBe('');
      expect(document.getElementById(target)).toBe(within(panel(name)).getByRole('heading', { level: 2, name }));
      expect(links[index]?.className).toContain('min-h-touch');
    }
    expect(screen.getByRole('navigation', { name: 'Policy sections' }).querySelector('ul')?.className).toContain('flex-wrap');
  });
});

describe('Scenario: Header and label / Nothing to edit', () => {
  it('opens with the context line, the heading and Read only beside it', async () => {
    render(await resolvePage(CreditPolicyPage));

    const main = screen.getByRole('main');
    expect(main.firstElementChild?.tagName).toBe('HEADER');
    expect(within(main).getByText('Tenant administrator · Leo Santiago')).toBeVisible();
    const heading = within(main).getByRole('heading', { level: 1, name: 'Credit policy' });
    expect(heading.closest('header')).toContainElement(screen.getByText('Read only'));
  });

  it('has no form, input or button', async () => {
    render(await resolvePage(CreditPolicyPage));

    expect(document.querySelector('form, input, select, textarea, button')).toBeNull();
    expect(screen.queryByText(/Editing credit policy/)).not.toBeInTheDocument();
  });
});

describe('Scenario: Credit policy at phone width and desktop width', () => {
  it('keeps every section a wrapping block that cannot widen the page', async () => {
    render(await resolvePage(CreditPolicyPage));

    const main = screen.getByRole('main');
    expect(main.className).toContain('flex-col');
    for (const name of ['Personal loan v1', 'Rule set v1', 'Scorecard v1']) {
      expect(panel(name).className).toContain('min-w-0');
    }
    expect(within(panel('Personal loan v1')).getAllByRole('definition')[0]?.className).toContain('break-words');
  });

  it('stacks on a phone and spreads out from the breakpoints the design names', async () => {
    render(await resolvePage(CreditPolicyPage));

    // Product facts: stacked on a phone, four in a row from lg.
    const facts = within(panel('Personal loan v1')).getAllByRole('definition')[0]?.closest('dl');
    expect(facts?.className).toContain('grid-cols-1');
    expect(facts?.className).toContain('lg:grid-cols-4');
    // Rule cards: stacked on a phone, side by side from lg.
    const cards = within(panel('Rule set v1')).getByRole('heading', { name: /^Knockouts/ }).parentElement?.parentElement?.parentElement;
    expect(cards?.className).toContain('grid-cols-1');
    expect(cards?.className).toContain('lg:grid-cols-2');
    // Factor cards: one column on a phone, two from md, three from lg.
    const grid = within(panel('Scorecard v1')).getByRole('heading', { level: 4, name: 'Credit file depth' }).parentElement?.parentElement;
    expect(grid?.className).toContain('grid-cols-1');
    expect(grid?.className).toContain('md:grid-cols-2');
    expect(grid?.className).toContain('lg:grid-cols-3');
    // Grade tiles stay five equal columns and wrap their text.
    expect(within(panel('Personal loan v1')).getByRole('list', { name: 'Monthly rate by grade' }).className).toContain('grid-cols-5');
  });
});

describe('percentText', () => {
  it.each([['1.2000', '1.2%'], ['2.0000', '2%'], ['2', '2%'], ['10.50', '10.5%'], ['x', 'x']])('shows %s as %s without arithmetic', (input, expected) => {
    expect(percentText(input)).toBe(expected);
  });
});

describe('rateText, pointsText and conditionText', () => {
  it.each([['1.2000', '1.2%'], ['2.0000', '2.0%'], ['2', '2.0%'], ['x', 'x']])('shows the rate %s as %s', (input, expected) => {
    expect(rateText(input)).toBe(expected);
  });

  it.each([[-10, '−10'], [45, '+45'], [0, '0']])('shows %s points as %s', (input, expected) => {
    expect(pointsText(input)).toBe(expected);
  });

  it.each([
    [{ label: 'Ratio below 0.25', bound: { kind: 'below' as const, value: '0.25' }, points: 45 }, 'Ratio below 25%'],
    [{ label: 'Ratio 0.45 or above', bound: { kind: 'from' as const, value: '0.45' }, points: -35 }, '45% or above'],
    [{ label: 'Ratio 0 or above', bound: { kind: 'from' as const, value: '0' }, points: 0 }, '0% or above'],
    [{ label: 'Full file', bound: null, points: 45 }, 'Full file'],
    [{ label: 'Ratio below soon', bound: { kind: 'below' as const, value: 'soon' }, points: 1 }, 'Ratio below soon'],
  ])('reads the line %j as "%s"', (line, expected) => {
    expect(conditionText(line)).toBe(expected);
  });
});

describe('Failure states', () => {
  it('shows the API message and no policy when the read fails', async () => {
    vi.mocked(getCreditPolicy).mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

    render(await resolvePage(CreditPolicyPage));

    expect(screen.getByText('The service is not reachable. Try again shortly.')).toBeVisible();
    expect(screen.queryByText('Personal loan v1')).not.toBeInTheDocument();
  });

  it('sends a 401 to sign in again', async () => {
    vi.mocked(getCreditPolicy).mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session has ended.'));

    await expect(resolvePage(CreditPolicyPage)).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });
});
