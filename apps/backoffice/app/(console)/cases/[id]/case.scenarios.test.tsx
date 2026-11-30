import type * as ApiClient from '@/lib/api-client';
import { HTTP_STATUS, ProblemCode, type ReplayResult, type ServiceResultView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  joelReferredCase,
  joelReplayMatches,
  MARIA_DECISION_RECORD_ID,
  mariaApprovedCase,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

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
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>();
  return { ...actual, getApplication: vi.fn(), getDecisionReplay: vi.fn() };
});

import { ApiProblem, getApplication, getDecisionReplay } from '@/lib/api-client';
import CasePage from './page';

const getMock = vi.mocked(getApplication);
const replayMock = vi.mocked(getDecisionReplay);

async function renderCase(id: string, query: Record<string, string> = {}) {
  return render(await CasePage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) }));
}

function region(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

beforeEach(() => {
  nav.redirect.mockClear();
  getMock.mockReset();
  replayMock.mockReset();
});
afterEach(cleanup);

describe('Referred case page (loan-applications: The case page shows the whole case clearly)', () => {
  beforeEach(() => {
    getMock.mockResolvedValue(joelReferredCase());
  });

  it('shows the "Referred for review" outcome with score and grade', async () => {
    await renderCase(joelReferredCase().id);

    const banner = region('Decision outcome');
    expect(within(banner).getByRole('heading', { name: 'Referred for review' })).toBeVisible();
    expect(banner).toHaveTextContent('Score 612, grade C');
  });

  it('shows the reference, status, applicant, customer reference, age and product', async () => {
    await renderCase(joelReferredCase().id);

    expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
    const facts = screen.getByText('Applicant').closest('dl');
    expect(facts).toHaveTextContent('Joel Reyes');
    expect(facts).toHaveTextContent('SYN-0002');
    expect(facts).toHaveTextContent('34');
    expect(facts).toHaveTextContent('Personal loan v1');
    expect(screen.getAllByText('Referred for review').length).toBeGreaterThanOrEqual(2); // status pill and banner
  });

  it('shows "₱200,000.00 over 24 months" and both incomes to the centavo', async () => {
    await renderCase(joelReferredCase().id);

    const request = region('Request and income');
    expect(request).toHaveTextContent('₱200,000.00 over 24 months');
    expect(request).toHaveTextContent('Declared monthly income₱40,000.00');
    expect(request).toHaveTextContent('Verified monthly income₱40,000.00');
  });

  it('shows the reasons for the referral', async () => {
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const summary = region('Decision summary');
    expect(within(summary).getByText('Thin credit bureau file: 1 trade line.')).toBeVisible();
    expect(within(summary).getByText('Score 612 is in the referral band (600–699).')).toBeVisible();
  });

  it('shows the history of the case', async () => {
    await renderCase(joelReferredCase().id, { tab: 'history' });

    expect(within(region('History')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows recommended terms of "₱160,000.00 over 24 months"', async () => {
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const summary = region('Decision summary');
    const terms = within(summary).getByRole('heading', { name: 'Recommended terms' }).parentElement;
    expect(terms).toHaveTextContent('₱160,000.00 over 24 months');
  });

  it('links back to the case list', async () => {
    await renderCase(joelReferredCase().id);

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
  });

  it('shows a centavo amount exactly, without float rounding', async () => {
    getMock.mockResolvedValue(joelReferredCase({ amount: '150000.05', declaredMonthlyIncome: '40000.10' }));
    await renderCase(joelReferredCase().id);

    const request = region('Request and income');
    expect(request).toHaveTextContent('₱150,000.05 over 24 months');
    expect(request).toHaveTextContent('₱40,000.10');
  });

  it('says no amount is recommended when verified income supports less than the product minimum', async () => {
    const base = joelReferredCase();
    getMock.mockResolvedValue({
      ...base,
      decision: {
        ...base.decision,
        recommendedTerms: { amount: null, tenorMonths: 24, note: 'Verified income supports less than the product minimum.' },
      },
    });
    await renderCase(base.id, { tab: 'decision' });

    expect(region('Decision summary')).toHaveTextContent('Verified income supports less than the product minimum.');
  });
});

describe('Consents are recorded (loan-applications: UI part)', () => {
  it('shows three consents, each with text version, time, "branch-assisted" and "Recorded by Paolo Tan"', async () => {
    getMock.mockResolvedValue(mariaApprovedCase());
    await renderCase(mariaApprovedCase().id);

    const items = within(region('Consents')).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Credit bureau check');
    expect(items[1]).toHaveTextContent('Data processing (Data Privacy Act)');
    expect(items[2]).toHaveTextContent('Terms and conditions');
    for (const item of items) {
      expect(item).toHaveTextContent('Text v1');
      expect(item).toHaveTextContent('branch-assisted');
      expect(item).toHaveTextContent('Recorded by Paolo Tan');
      const time = item.querySelector('time');
      expect(time).toHaveAttribute('dateTime', '2026-03-02T01:15:30.000Z');
      expect(time?.textContent).toContain('2 Mar 2026');
      expect(time?.textContent).toContain('(Manila)');
    }
  });

  it('does not show the stored channel value "branch_assisted"', async () => {
    getMock.mockResolvedValue(mariaApprovedCase());
    await renderCase(mariaApprovedCase().id);

    expect(region('Consents')).not.toHaveTextContent('branch_assisted');
  });
});

describe('Case survives a reload (loan-applications: UI part)', () => {
  it('renders the same reference, amounts, status, decision and history from the same API data', async () => {
    getMock.mockResolvedValue(mariaApprovedCase());

    const first = await renderCase(mariaApprovedCase().id);
    const firstHtml = first.container.innerHTML;
    const firstText = first.container.textContent;
    first.unmount();
    const second = await renderCase(mariaApprovedCase().id);

    expect(second.container.innerHTML).toBe(firstHtml);
    expect(second.container.textContent).toBe(firstText);
    expect(second.container).toHaveTextContent('APP-1001');
    expect(second.container).toHaveTextContent('₱150,000.00 over 24 months');
    expect(second.container).toHaveTextContent('Auto-approved');
    expect(second.container).toHaveTextContent('Score 742, grade A');
    cleanup();
    await renderCase(mariaApprovedCase().id, { tab: 'history' });
    expect(within(region('History')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('asks the API for the case named in the address each time', async () => {
    getMock.mockResolvedValue(mariaApprovedCase());

    await renderCase(mariaApprovedCase().id);
    cleanup();
    await renderCase(mariaApprovedCase().id);

    expect(getMock).toHaveBeenCalledTimes(2);
    expect(getMock).toHaveBeenNthCalledWith(1, mariaApprovedCase().id);
    expect(getMock).toHaveBeenNthCalledWith(2, mariaApprovedCase().id);
  });
});

describe('History on the case page (application-lifecycle)', () => {
  beforeEach(() => {
    getMock.mockResolvedValue(mariaApprovedCase());
  });

  it('shows "Submitted → Auto-approved" by the system first, then "Draft → Submitted", then the creation entry', async () => {
    await renderCase(mariaApprovedCase().id, { tab: 'history' });

    const items = within(region('History')).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Submitted → to Auto-approved');
    expect(items[0]).toHaveTextContent('System (automated decision)');
    expect(items[0]).toHaveTextContent('System');
    expect(items[1]).toHaveTextContent('Draft → to Submitted');
    expect(items[1]).toHaveTextContent('Paolo Tan');
    expect(items[1]).toHaveTextContent('Loan officer');
    expect(items[2]).toHaveTextContent('New → to Draft');
    expect(items[2]).toHaveTextContent('Paolo Tan');
    expect(items[2]).toHaveTextContent('Loan officer');
  });

  it('shows each entry with its time and its reason', async () => {
    await renderCase(mariaApprovedCase().id, { tab: 'history' });

    const items = within(region('History')).getAllByRole('listitem');
    const reasons = [
      `Automated decision: Auto-approved (decision record ${MARIA_DECISION_RECORD_ID}).`,
      'Application submitted',
      'Application captured',
    ];
    items.forEach((item, index) => {
      expect(item).toHaveTextContent(reasons[index] as string);
      const time = item.querySelector('time');
      expect(time).toHaveAttribute('dateTime');
      expect(time?.textContent).toMatch(/2 Mar 2026.*\(Manila\)/);
    });
  });

  it('shows newest first even when the API sends the entries oldest first', async () => {
    const application = mariaApprovedCase();
    getMock.mockResolvedValue({ ...application, history: [...application.history].reverse() });
    await renderCase(application.id, { tab: 'history' });

    const items = within(region('History')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Submitted → to Auto-approved');
    expect(items[2]).toHaveTextContent('New → to Draft');
  });

  it('says there is no history yet when the API sends none', async () => {
    getMock.mockResolvedValue(mariaApprovedCase({ history: [] }));
    await renderCase(mariaApprovedCase().id, { tab: 'history' });

    expect(region('History')).toHaveTextContent('No history yet.');
  });
});

describe('Case page at phone width (loan-applications and application-lifecycle)', () => {
  // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check
  // the structure that keeps a 360 px screen from scrolling sideways: one column, wrapping
  // text, no fixed pixel widths and nothing that forces a horizontal scroll.
  const LONG = 'Lorem'.repeat(30);

  beforeEach(() => {
    getMock.mockResolvedValue(joelReferredCase());
  });

  async function renderLong(tab: string = 'overview') {
    const base = joelReferredCase();
    getMock.mockResolvedValue({
      ...base,
      reference: `APP-${'1'.repeat(40)}`,
      applicant: { ...base.applicant, displayName: `Joel ${LONG}` },
      decision: {
        ...base.decision,
        reasons: [{ code: 'REF_THIN_FILE', text: LONG }],
      },
      history: base.history.map((event) => ({ ...event, reason: LONG })),
    });
    return renderCase(base.id, { tab });
  }

  it('shows the outcome, amounts, reasons and history on a narrow screen', async () => {
    await renderCase(joelReferredCase().id);

    expect(region('Decision outcome')).toHaveTextContent('Referred for review');
    expect(region('Request and income')).toHaveTextContent('₱200,000.00 over 24 months');
    cleanup();
    await renderCase(joelReferredCase().id, { tab: 'decision' });
    expect(region('Decision summary')).toHaveTextContent('Thin credit bureau file: 1 trade line.');
    cleanup();
    await renderCase(joelReferredCase().id, { tab: 'history' });
    expect(within(region('History')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('stacks every facts grid in one column below 640 px', async () => {
    const { container } = await renderCase(joelReferredCase().id);

    const grids = [...container.querySelectorAll('dl')];
    expect(grids.length).toBeGreaterThan(0);
    for (const grid of grids) {
      expect(grid.className).toContain('grid-cols-1');
    }
  });

  it('lets a long reference, name, reason and history reason wrap instead of overflowing', async () => {
    await renderLong();

    const wrapsText = (element: Element | null) => /break-(words|all)/.test(element?.className ?? '');
    expect(wrapsText(screen.getByRole('heading', { level: 1 }))).toBe(true);
    expect(wrapsText(screen.getByText(`Joel ${LONG}`))).toBe(true);
    cleanup();
    await renderLong('decision');
    const summary = region('Decision summary');
    expect(wrapsText(within(summary).getByText(LONG))).toBe(true);
    cleanup();
    await renderLong('history');
    for (const reason of within(region('History')).getAllByText(LONG)) {
      expect(wrapsText(reason)).toBe(true);
    }
  });

  it('uses no fixed pixel widths and no horizontal scroll containers', async () => {
    const { container } = await renderLong();

    for (const element of container.querySelectorAll('*')) {
      const classes = element.getAttribute('class') ?? '';
      expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
    }
  });

  it('keeps the score breakdown table inside the screen with fixed table layout', async () => {
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const table = within(region('Decision summary')).getByRole('table', { name: 'Score breakdown' });
    expect(table).toHaveClass('w-full', 'table-fixed');
  });

  it('shows every history entry actor, time, statuses and reason in the markup', async () => {
    await renderCase(joelReferredCase().id, { tab: 'history' });

    for (const item of within(region('History')).getAllByRole('listitem')) {
      expect(item.textContent).toMatch(/→/);
      expect(item.querySelector('time')).not.toBeNull();
      expect(item.textContent?.length).toBeGreaterThan(30);
    }
  });
});

describe('Joel Reyes\'s reasons read plainly (automated-decision)', () => {
  it('shows the two reasons in plain staff wording, with their codes', async () => {
    getMock.mockResolvedValue(joelReferredCase());
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const reasons = within(region('Decision summary'))
      .getByRole('heading', { name: 'Reasons' })
      .parentElement?.querySelectorAll('li');
    expect(reasons).toHaveLength(2);
    expect(reasons?.[0]).toHaveTextContent('Thin credit bureau file: 1 trade line.');
    expect(reasons?.[0]).toHaveTextContent('REF_THIN_FILE');
    expect(reasons?.[1]).toHaveTextContent('Score 612 is in the referral band (600–699).');
    expect(reasons?.[1]).toHaveTextContent('REF_SCORE_BAND');
  });

  it('says nothing triggered a referral when an approved case has no reasons', async () => {
    getMock.mockResolvedValue(mariaApprovedCase());
    await renderCase(mariaApprovedCase().id, { tab: 'decision' });

    expect(region('Decision summary')).toHaveTextContent('No reasons: nothing triggered a referral or a decline.');
  });
});

describe('Decision record content (automated-decision: UI part)', () => {
  beforeEach(() => {
    getMock.mockResolvedValue(joelReferredCase());
  });

  it('shows the amount, tenor and incomes submitted', async () => {
    await renderCase(joelReferredCase().id, { tab: 'record' });

    const record = region('Decision record');
    expect(record).toHaveTextContent('Amount₱200,000.00 over 24 months');
    expect(record).toHaveTextContent('Declared monthly income₱40,000.00');
    expect(record).toHaveTextContent('Verified monthly income₱40,000.00');
  });

  it('shows debt-to-income of 30%', async () => {
    await renderCase(joelReferredCase().id, { tab: 'record' });

    expect(region('Decision record')).toHaveTextContent('Debt-to-income30%');
  });

  it('shows the outcome REFERRED in staff wording and the time it was recorded', async () => {
    await renderCase(joelReferredCase().id, { tab: 'record' });

    const record = region('Decision record');
    expect(record).toHaveTextContent('OutcomeReferred for review');
    const time = record.querySelector('time');
    expect(time).toHaveAttribute('dateTime', '2026-03-02T01:15:31.000Z');
    expect(time?.textContent).toContain('(Manila)');
  });

  it('shows every rule with its result and value', async () => {
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const rules = within(region('Decision summary')).getByRole('heading', { name: 'Rule results' }).parentElement;
    const items = rules?.querySelectorAll('li');
    expect(items).toHaveLength(12);
    expect(rules).toHaveTextContent('Applicant age');
    expect(rules).toHaveTextContent('Bureau file depth');
    expect(rules).toHaveTextContent('Decline band (score)');
    expect(rules).toHaveTextContent('Credit bureau available');
    expect(rules).toHaveTextContent('KYC/AML screening available');
    expect(rules).toHaveTextContent('Identity verification');
    expect(rules).toHaveTextContent('Warning');
    expect(rules).toHaveTextContent('Pass');
    expect(rules).toHaveTextContent('Value 30%');
    expect(rules).toHaveTextContent('Limit 40%');
  });

  it('shows the score breakdown lines adding up to score 612 and grade C', async () => {
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const table = within(region('Decision summary')).getByRole('table', { name: 'Score breakdown' });
    const points = within(table)
      .getAllByRole('row')
      .slice(1, -1)
      .map((row) => Number(within(row).getAllByRole('cell')[1]?.textContent));
    expect(points.reduce((sum, value) => sum + value, 0)).toBe(612);
    expect(within(table).getByRole('row', { name: /Total score/ })).toHaveTextContent('612');
    cleanup();
    await renderCase(joelReferredCase().id);
    expect(region('Decision outcome')).toHaveTextContent('grade C');
  });

  it('shows the versions used and the engine version', async () => {
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const versions = within(region('Decision summary')).getByRole('heading', { name: 'Versions used' }).parentElement;
    expect(versions).toHaveTextContent('ProductPersonal loan v1');
    expect(versions).toHaveTextContent('Rule setv1');
    expect(versions).toHaveTextContent('Scorecardv1');
    expect(versions).toHaveTextContent('Engineengine-v1');
  });

  it('shows the bureau and KYC/AML results, each labelled "Simulated"', async () => {
    await renderCase(joelReferredCase().id, { tab: 'decision' });

    const services = within(region('Decision summary')).getByRole('heading', { name: 'Service results' }).parentElement;
    const items = services?.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items?.[0]).toHaveTextContent('Credit bureau');
    expect(items?.[0]).toHaveTextContent('Simulated');
    expect(items?.[0]).toHaveTextContent('File depth');
    expect(items?.[0]).toHaveTextContent('thin');
    expect(items?.[1]).toHaveTextContent('KYC/AML screening');
    expect(items?.[1]).toHaveTextContent('Simulated');
  });

  it('says the record is stored once and never changed, and offers no way to edit it', async () => {
    await renderCase(joelReferredCase().id, { tab: 'record' });

    const record = region('Decision record');
    expect(record).toHaveTextContent('stored once and never changed');
    expect(within(record).queryByRole('button')).not.toBeInTheDocument();
    expect(within(record).queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('says debt-to-income is not available when the bureau gave no data', async () => {
    const base = joelReferredCase();
    getMock.mockResolvedValue({ ...base, decision: { ...base.decision, derived: { debtToIncome: null, incomeVariance: '0' } } });
    await renderCase(base.id, { tab: 'record' });

    expect(region('Decision record')).toHaveTextContent('Debt-to-incomeNot available');
  });
});

describe('Auto-declined case page (automated-decision)', () => {
  beforeEach(() => {
    getMock.mockResolvedValue(ramonDeclinedCase());
  });

  it('shows an "Auto-declined" banner', async () => {
    await renderCase(ramonDeclinedCase().id);

    expect(within(region('Decision outcome')).getByRole('heading', { name: 'Auto-declined' })).toBeVisible();
  });

  it('shows "Not scored" in the banner and the summary, and no grade', async () => {
    await renderCase(ramonDeclinedCase().id);

    expect(region('Decision outcome')).toHaveTextContent('Not scored');
    expect(region('Decision outcome')).not.toHaveTextContent(/grade/);
    cleanup();
    await renderCase(ramonDeclinedCase().id, { tab: 'decision' });
    const scoreFact = screen.getAllByText('Score').find((element) => element.tagName === 'DT');
    expect(scoreFact?.nextElementSibling).toHaveTextContent('Not scored');
    expect(within(region('Decision summary')).queryByRole('table', { name: 'Score breakdown' })).not.toBeInTheDocument();
  });

  it('shows the reason "Possible match on the simulated sanctions list."', async () => {
    await renderCase(ramonDeclinedCase().id, { tab: 'decision' });

    expect(within(region('Decision summary')).getByText('Possible match on the simulated sanctions list.')).toBeVisible();
  });

  it('shows the KYC/AML result labelled "Simulated"', async () => {
    await renderCase(ramonDeclinedCase().id, { tab: 'decision' });

    const kyc = screen.getByRole('heading', { level: 4, name: 'KYC/AML screening' }).closest('li');
    expect(kyc).toHaveTextContent('Simulated');
    expect(kyc).toHaveTextContent('Sanctions match');
    expect(kyc).toHaveTextContent('Yes');
  });

  it('shows rules that were not run as "Not evaluated" and the failed knockout as "Fail"', async () => {
    await renderCase(ramonDeclinedCase().id, { tab: 'decision' });

    const rules = within(region('Decision summary')).getByRole('heading', { name: 'Rule results' }).parentElement;
    const sanctions = within(rules as HTMLElement).getByText('Sanctions screening').closest('li');
    expect(sanctions).toHaveTextContent('Fail');
    expect(rules).toHaveTextContent('Not evaluated');
  });

  it('shows no recommended terms for a declined case', async () => {
    await renderCase(ramonDeclinedCase().id, { tab: 'decision' });

    expect(region('Decision summary')).toHaveTextContent('No recommended terms for this outcome.');
  });
});

describe('Labels on the case page (simulated-services)', () => {
  it('labels the credit bureau and KYC/AML results "Simulated" beside the service name on a decided case', async () => {
    getMock.mockResolvedValue(mariaApprovedCase());
    await renderCase(mariaApprovedCase().id, { tab: 'decision' });

    const headings = screen.getAllByRole('heading', { level: 4 });
    expect(headings.map((heading) => heading.textContent)).toEqual(['Credit bureau', 'KYC/AML screening']);
    for (const heading of headings) {
      expect(within(heading.closest('li') as HTMLElement).getByText('Simulated')).toBeVisible();
    }
  });

  it('labels a service that was in outage as unavailable and still "Simulated"', async () => {
    const base = mariaApprovedCase();
    const outage: ServiceResultView = {
      ...(base.decision.services[0] as ServiceResultView),
      availability: 'unavailable',
      cause: 'outage',
      reference: null,
      details: {},
    };
    getMock.mockResolvedValue({
      ...base,
      decision: { ...base.decision, services: [outage, base.decision.services[1] as ServiceResultView] },
    });
    await renderCase(base.id, { tab: 'decision' });

    const bureau = screen.getByRole('heading', { level: 4, name: 'Credit bureau' }).closest('li');
    expect(bureau).toHaveTextContent('Unavailable (simulated outage)');
    expect(bureau).toHaveTextContent('Simulated');
  });

  it('labels a service that timed out as a simulated timeout', async () => {
    const base = mariaApprovedCase();
    const timeout: ServiceResultView = {
      ...(base.decision.services[1] as ServiceResultView),
      availability: 'unavailable',
      cause: 'timeout',
      reference: null,
      details: {},
    };
    getMock.mockResolvedValue({
      ...base,
      decision: { ...base.decision, services: [base.decision.services[0] as ServiceResultView, timeout] },
    });
    await renderCase(base.id, { tab: 'decision' });

    expect(screen.getByRole('heading', { level: 4, name: 'KYC/AML screening' }).closest('li')).toHaveTextContent(
      'Unavailable (simulated timeout)',
    );
  });

  it('says the decision used simulated results in the outcome banner', async () => {
    getMock.mockResolvedValue(mariaApprovedCase());
    await renderCase(mariaApprovedCase().id);

    expect(region('Decision outcome')).toHaveTextContent('Decided using simulated bureau and screening results.');
  });

  it('says no service was called when the decision has no service results', async () => {
    const base = mariaApprovedCase();
    getMock.mockResolvedValue({ ...base, decision: { ...base.decision, services: [] } });
    await renderCase(base.id, { tab: 'decision' });

    expect(region('Decision summary')).toHaveTextContent('No service was called for this decision.');
  });
});

describe('Replay result on the case page (automated-decision)', () => {
  beforeEach(() => {
    getMock.mockResolvedValue(joelReferredCase());
    replayMock.mockResolvedValue(joelReplayMatches());
  });

  it('offers "Run replay check" as a link to ?tab=record&replay=1 and does not run the replay by itself', async () => {
    await renderCase(joelReferredCase().id, { tab: 'record' });

    expect(within(region('Decision record')).getByRole('link', { name: 'Run replay check' })).toHaveAttribute('href', '?tab=record&replay=1');
    expect(replayMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Replay result' })).not.toBeInTheDocument();
  });

  it('shows "Replay matches the stored decision" with the versions it used', async () => {
    await renderCase(joelReferredCase().id, { tab: 'record', replay: '1' });

    const result = region('Replay result');
    expect(replayMock).toHaveBeenCalledWith(joelReferredCase().id);
    expect(result).toHaveTextContent('Replay matches the stored decision');
    expect(result).toHaveTextContent('Recomputed from the stored inputs and service results. No service was called.');
    expect(result).toHaveTextContent('ProductPersonal loan v1');
    expect(result).toHaveTextContent('Rule setv1');
    expect(result).toHaveTextContent('Scorecardv1');
    expect(result).toHaveTextContent('Engineengine-v1');
  });

  it('shows the replayed outcome, score, grade, reason codes and recommended terms', async () => {
    await renderCase(joelReferredCase().id, { tab: 'record', replay: '1' });

    const result = region('Replay result');
    expect(result).toHaveTextContent('OutcomeReferred for review');
    expect(result).toHaveTextContent('Score612');
    expect(result).toHaveTextContent('GradeC');
    expect(result).toHaveTextContent('Thin credit bureau file: 1 trade line.');
    expect(result).toHaveTextContent('REF_THIN_FILE');
    expect(result).toHaveTextContent('REF_SCORE_BAND');
    expect(result).not.toHaveTextContent('REF_THIN_FILE, REF_SCORE_BAND');
    expect(result).toHaveTextContent('Recommended terms₱160,000.00 over 24 months');
  });

  it('shows each difference with the stored and replayed values when the replay does not match', async () => {
    const mismatch: ReplayResult = {
      ...joelReplayMatches(),
      matches: false,
      replayed: { ...joelReplayMatches().stored, score: 640, grade: 'C' },
      differences: [{ field: 'score', stored: '612', replayed: '640' }],
    };
    replayMock.mockResolvedValue(mismatch);
    await renderCase(joelReferredCase().id, { tab: 'record', replay: '1' });

    const result = region('Replay result');
    expect(result).toHaveTextContent('Replay does not match the stored decision');
    expect(result).not.toHaveTextContent('Replay matches the stored decision');
    expect(result).toHaveTextContent('Stored: 612');
    expect(result).toHaveTextContent('Replayed: 640');
  });

  it('names each differing field in staff wording and never shows a raw field key', async () => {
    const stored = joelReplayMatches().stored;
    replayMock.mockResolvedValue({
      ...joelReplayMatches(),
      matches: false,
      replayed: { ...stored, outcome: 'AUTO_APPROVED', score: 640, grade: 'B', reasonCodes: ['REF_DTI'], recommendedAmount: '170000.00', recommendedTenorMonths: 36 },
      differences: [
        { field: 'outcome', stored: 'REFERRED', replayed: 'AUTO_APPROVED' },
        { field: 'score', stored: '612', replayed: '640' },
        { field: 'grade', stored: 'C', replayed: 'B' },
        { field: 'reasonCodes', stored: 'REF_THIN_FILE, REF_SCORE_BAND', replayed: 'REF_DTI' },
        { field: 'recommendedAmount', stored: '160000.00', replayed: '170000.00' },
        { field: 'recommendedTenorMonths', stored: '24', replayed: '36' },
      ],
    });
    await renderCase(joelReferredCase().id, { tab: 'record', replay: '1' });

    const differences = within(within(region('Replay result')).getByRole('heading', { name: 'Differences' }).parentElement as HTMLElement);
    const items = differences.getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('span')?.textContent)).toEqual([
      'Outcome',
      'Score',
      'Grade',
      'Reason codes',
      'Recommended amount',
      'Recommended tenor',
    ]);
    const text = region('Replay result').textContent ?? '';
    for (const rawKey of ['reasonCodes', 'recommendedAmount', 'recommendedTenorMonths']) {
      expect(text).not.toContain(rawKey);
    }
  });

  it('never reports a match when the stored engine version cannot be replayed', async () => {
    replayMock.mockResolvedValue({
      ...joelReplayMatches(),
      matches: false,
      replayed: null,
      cannotReplayReason: 'Engine version engine-v0 cannot be replayed by this build.',
    });
    await renderCase(joelReferredCase().id, { tab: 'record', replay: '1' });

    const result = region('Replay result');
    expect(result).toHaveTextContent('Cannot replay this decision');
    expect(result).toHaveTextContent('Engine version engine-v0 cannot be replayed by this build.');
    expect(result).not.toHaveTextContent('Replay matches the stored decision');
  });

  it('ignores a replay value other than 1', async () => {
    await renderCase(joelReferredCase().id, { replay: '0' });

    expect(replayMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Replay result' })).not.toBeInTheDocument();
  });

  it('keeps showing the case, with the error and request id beside the record, when the replay fails', async () => {
    replayMock.mockRejectedValue(
      new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', {
        requestId: 'req-5530',
      }),
    );
    await renderCase(joelReferredCase().id, { tab: 'record', replay: '1' });

    expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
    expect(within(region('Decision record')).getByRole('alert')).toHaveTextContent(
      'The service is not reachable. Try again shortly. Request id: req-5530',
    );
  });

  it('ends the session when the replay is refused with 401', async () => {
    replayMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.SessionExpired, 'Your session expired.'));

    await expect(
      CasePage({ params: Promise.resolve({ id: joelReferredCase().id }), searchParams: Promise.resolve({ replay: '1' }) }),
    ).rejects.toMatchObject({ url: expect.stringContaining('/session/end?reason=') });
  });
});

describe('Approver opens a case outside her view (loan-applications: UI part)', () => {
  const DETAIL = 'Your role (Approver) is not allowed to open this case.';

  beforeEach(() => {
    getMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, DETAIL));
  });

  it('shows the "not allowed" view naming her role', async () => {
    await renderCase(joelReferredCase().id);

    expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(DETAIL);
  });

  it('shows none of the case\'s data', async () => {
    const { container } = await renderCase(joelReferredCase().id);

    for (const secret of ['APP-1002', 'Joel Reyes', 'SYN-0002', '200,000.00', '612', 'Thin credit bureau', 'Referred for review']) {
      expect(container).not.toHaveTextContent(secret);
    }
  });

  it('does not ask for the replay of a case she may not see', async () => {
    await renderCase(joelReferredCase().id, { replay: '1' });

    expect(replayMock).not.toHaveBeenCalled();
  });
});

describe('when the case cannot be loaded', () => {
  it('shows "Case not found" with the API wording and a way back to the cases, and no retry link, on 404', async () => {
    getMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.NotFound, ProblemCode.NotFound, 'The case was not found.', { requestId: 'req-7' }));
    await renderCase('9f000000-0000-4000-8000-00000000ffff');

    expect(screen.getByRole('heading', { level: 1, name: 'Case not found' })).toBeVisible();
    expect(screen.getByText(/The case was not found\./)).toBeVisible();
    expect(screen.getByText(/req-7/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: /try again|retry/i })).not.toBeInTheDocument();
  });

  it('ends the session on 401', async () => {
    getMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Unauthorized, ProblemCode.SessionExpired, 'Your session expired.'));

    await expect(
      CasePage({ params: Promise.resolve({ id: 'x' }), searchParams: Promise.resolve({}) }),
    ).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });

  it('lets an unexpected failure surface instead of showing a half case', async () => {
    getMock.mockRejectedValue(new TypeError('boom'));

    await expect(
      CasePage({ params: Promise.resolve({ id: 'x' }), searchParams: Promise.resolve({}) }),
    ).rejects.toThrow('boom');
  });

  it('encodes an odd id in the retry link', async () => {
    getMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.UnprocessableEntity, ProblemCode.ValidationFailed, 'The id must be a UUID.'));
    await renderCase('not a uuid/../x');

    expect(screen.getByRole('link', { name: /try again|retry/i })).toHaveAttribute('href', '/cases/not%20a%20uuid%2F..%2Fx');
  });
});
