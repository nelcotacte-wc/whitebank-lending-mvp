import type * as ApiClient from '@/lib/api-client';
import { type ApplicationDetail, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  joelDisbursedCase,
  joelReferredCase,
  joelReplayMatches,
  MARIA_OFFER,
  mariaApprovedCase,
  NO_CASE_ACTIONS,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';
import { mariaRecheckedCase } from '@/test-support/recheck-fixtures';

// case-page-layout (AIM-33), the tab frame: "The case page has four tabs, each at its own address", "Notices stay
// on the Overview", "Headings the journeys use stay, each on its tab", "Cross-references name the tab they point
// to", and the Decision tab, Decision record tab and History tab requirements. Driven through the real page and
// the real Server Actions; only the API client and the Next.js runtime are faked.

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getApplication: vi.fn(),
  getDecisionReplay: vi.fn(),
  prepareOffer: vi.fn(),
}));

import { ApiProblem, getApplication, getDecisionReplay, prepareOffer } from '@/lib/api-client';
import CasePage from './page';

const getMock = vi.mocked(getApplication);
const replayMock = vi.mocked(getDecisionReplay);
const prepareMock = vi.mocked(prepareOffer);

type Query = Readonly<Record<string, string>>;

async function renderCase(application: ApplicationDetail, query: Query = {}) {
  getMock.mockResolvedValue(application);
  return render(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve(query) }));
}

const tablist = (): HTMLElement => screen.getByRole('navigation', { name: 'Case sections' });
const tabList = (): HTMLElement => within(tablist()).getByRole('list');
const tabNames = (): readonly (string | null)[] => within(tablist()).getAllByRole('link').map((tab) => tab.textContent);
const region = (name: string): HTMLElement => screen.getByRole('region', { name });
const hasRegion = (name: string): boolean => screen.queryByRole('region', { name }) !== null;
const hasHeading = (name: string): boolean => screen.queryByRole('heading', { name }) !== null;

function currentTab(): string | null {
  const current = within(tablist())
    .getAllByRole('link')
    .filter((tab) => tab.getAttribute('aria-current') === 'page');
  expect(current).toHaveLength(1);
  expect(screen.queryAllByRole('tab')).toHaveLength(0);
  return current[0]?.textContent ?? null;
}

beforeEach(() => {
  getMock.mockReset();
  replayMock.mockReset();
  prepareMock.mockReset();
});
afterEach(cleanup);

describe('The case page has four tabs, each at its own address', () => {
  const TABS = ['Overview', 'Decision', 'Decision record', 'History'];

  describe('Scenario: Default tab', () => {
    it('opens Overview by the plain address and lists the four tabs', async () => {
      await renderCase(joelReferredCase());

      expect(tabNames()).toEqual(TABS);
      expect(currentTab()).toBe('Overview');
      expect(hasRegion('Decision outcome')).toBe(true);
      expect(hasRegion('Request and income')).toBe(true);
    });

    it('links each tab to /cases/<id>?tab=<name>', async () => {
      const application = joelReferredCase();
      await renderCase(application);

      expect(within(tablist()).getAllByRole('link').map((tab) => tab.getAttribute('href'))).toEqual([
        `/cases/${application.id}?tab=overview`,
        `/cases/${application.id}?tab=decision`,
        `/cases/${application.id}?tab=record`,
        `/cases/${application.id}?tab=history`,
      ]);
    });
  });

  describe('Scenario: A tab opens by its address', () => {
    it.each([
      ['overview', 'Overview', 'Request and income', ['Decision summary', 'Decision record', 'History']],
      ['decision', 'Decision', 'Decision summary', ['Request and income', 'Decision record', 'History']],
      ['record', 'Decision record', 'Decision record', ['Request and income', 'Decision summary', 'History']],
      ['history', 'History', 'History', ['Request and income', 'Decision summary', 'Decision record']],
    ] as const)('?tab=%s opens %s and leaves the other tabs\' content off the page', async (tab, label, shown, absent) => {
      await renderCase(joelReferredCase(), { tab });

      expect(currentTab()).toBe(label);
      expect(hasRegion(shown)).toBe(true);
      for (const name of absent) {
        expect(hasRegion(name), `${name} is not on ${tab}`).toBe(false);
      }
    });

    it('shows the case history on ?tab=history', async () => {
      await renderCase(joelReferredCase(), { tab: 'history' });

      expect(within(region('History')).getAllByRole('listitem')).toHaveLength(3);
      expect(hasRegion('Decision outcome')).toBe(false);
    });
  });

  describe('Scenario: Unknown tab opens Overview', () => {
    it.each(['nonsense', '', 'HISTORY', 'overview%20', '__proto__'])('opens Overview for ?tab=%j', async (tab) => {
      await renderCase(joelReferredCase(), { tab });

      expect(currentTab()).toBe('Overview');
      expect(hasRegion('Request and income')).toBe(true);
    });
  });

  describe('Scenario: Header and tabs on every tab', () => {
    it.each(['overview', 'decision', 'record', 'history'])('shows the reference, the status pill and the tab bar above the %s tab', async (tab) => {
      const { container } = await renderCase(joelReferredCase(), { tab });

      expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
      const header = container.querySelector('header') as HTMLElement;
      expect(within(header).getByText('Referred for review')).toBeVisible();
      expect(tabNames()).toEqual(TABS);
      const main = container.querySelector('main') as HTMLElement;
      const content = [...main.children].filter((child) => child !== header && child !== tablist());
      expect(content.length).toBeGreaterThan(0);
      for (const child of content) {
        expect(tablist().compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
      expect(header.compareDocumentPosition(tablist()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  describe('Scenario: Tab bar at phone width (structure; the 360 px pixels are checked in the browser)', () => {
    it.each(['overview', 'decision', 'record', 'history'])('keeps every tab reachable, 44 px tall, with no sideways scroll on %s', async (tab) => {
      await renderCase(joelReferredCase(), { tab });

      for (const link of within(tablist()).getAllByRole('link')) {
        expect(link).toHaveClass('min-h-touch');
      }
      expect(tabList()).toHaveClass('flex-wrap', 'min-w-0');
      expect(tabList().className).not.toMatch(/overflow-x-(auto|scroll)/);
      expect(tablist().outerHTML).not.toMatch(/(^|[ "])(min-w|w)-\[\d+(px|rem)\]/);
    });
  });
});

describe('Notices stay on the Overview', () => {
  function noticeRegions(): readonly HTMLElement[] {
    return screen.queryAllByRole('status').filter((element) => element.closest('section') === null);
  }

  it('shows the status notice on the Overview, drops it on another tab, and does not bring it back on return', async () => {
    const before = mariaApprovedCase({ actions: { ...NO_CASE_ACTIONS, prepareOffer: true } });
    prepareMock.mockResolvedValue({ offer: MARIA_OFFER, existing: false });
    const view = await renderCase(before);
    expect(noticeRegions()).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Prepare offer' }));
    const after = mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } });
    getMock.mockResolvedValue(after);
    view.rerender(await CasePage({ params: Promise.resolve({ id: after.id }), searchParams: Promise.resolve({}) }));
    await waitFor(() => expect(noticeRegions()[0]?.textContent).toBe("Offer prepared. Record the borrower's acceptance next."));

    for (const tab of ['decision', 'record', 'history']) {
      view.rerender(await CasePage({ params: Promise.resolve({ id: after.id }), searchParams: Promise.resolve({ tab }) }));
      expect(noticeRegions(), `no notice on ${tab}`).toHaveLength(0);
      expect(screen.queryByText("Offer prepared. Record the borrower's acceptance next.")).not.toBeInTheDocument();
    }

    view.rerender(await CasePage({ params: Promise.resolve({ id: after.id }), searchParams: Promise.resolve({ tab: 'overview' }) }));
    expect(screen.queryByText("Offer prepared. Record the borrower's acceptance next.")).not.toBeInTheDocument();
  });

  it('keeps the live region and the role\'s panel on the Overview only', async () => {
    const application = mariaApprovedCase({ actions: { ...NO_CASE_ACTIONS, prepareOffer: true } });
    await renderCase(application);
    expect(screen.getByRole('button', { name: 'Prepare offer' })).toBeVisible();
    expect(noticeRegions()).toHaveLength(1);
    cleanup();

    for (const tab of ['decision', 'record', 'history']) {
      await renderCase(application, { tab });
      expect(screen.queryByRole('button', { name: 'Prepare offer' }), tab).not.toBeInTheDocument();
      expect(noticeRegions(), tab).toHaveLength(0);
      cleanup();
    }
  });

  it('keeps a refusal inside the panel on the Overview', async () => {
    prepareMock.mockRejectedValue(new ApiProblem(409, ProblemCode.ConcurrentUpdate, 'The case changed. Reload it.'));
    await renderCase(mariaApprovedCase({ actions: { ...NO_CASE_ACTIONS, prepareOffer: true } }));

    fireEvent.click(screen.getByRole('button', { name: 'Prepare offer' }));

    await screen.findByRole('alert');
    expect(noticeRegions()[0]?.textContent).toBe('');
  });
});

describe('The Decision record tab holds the stored record and the replay check', () => {
  beforeEach(() => {
    replayMock.mockResolvedValue(joelReplayMatches());
  });

  describe('Scenario: Replay from the record tab', () => {
    it('links "Run replay check" to ?tab=record&replay=1 and does not run the replay by itself', async () => {
      await renderCase(joelReferredCase(), { tab: 'record' });

      expect(within(region('Decision record')).getByRole('link', { name: 'Run replay check' })).toHaveAttribute('href', '?tab=record&replay=1');
      expect(replayMock).not.toHaveBeenCalled();
    });

    it('keeps the Decision record tab open and shows "Replay matches the stored decision"', async () => {
      const application = joelReferredCase();
      await renderCase(application, { tab: 'record', replay: '1' });

      expect(replayMock).toHaveBeenCalledWith(application.id);
      expect(currentTab()).toBe('Decision record');
      expect(within(region('Replay result')).getByText('Replay matches the stored decision')).toBeVisible();
    });

    it('links the failure alert to the same address', async () => {
      replayMock.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));
      await renderCase(joelReferredCase(), { tab: 'record', replay: '1' });

      expect(currentTab()).toBe('Decision record');
      expect(within(screen.getByRole('alert')).getByRole('link', { name: 'Run the replay check again' })).toHaveAttribute(
        'href',
        '?tab=record&replay=1',
      );
    });

    it.each(['overview', 'decision', 'history'])('shows no replay result, and does not run it, on the %s tab', async (tab) => {
      await renderCase(joelReferredCase(), { tab, replay: '1' });

      expect(replayMock).not.toHaveBeenCalled();
      expect(hasRegion('Replay result')).toBe(false);
    });
  });

  describe('Scenario: The older replay address', () => {
    it('opens the Decision record tab with the replay result for ?replay=1 and no tab', async () => {
      await renderCase(joelReferredCase(), { replay: '1' });

      expect(replayMock).toHaveBeenCalledTimes(1);
      expect(currentTab()).toBe('Decision record');
      expect(within(region('Replay result')).getByText('Replay matches the stored decision')).toBeVisible();
    });

    it('does not run the replay for a value other than 1', async () => {
      await renderCase(joelReferredCase(), { replay: '0' });

      expect(replayMock).not.toHaveBeenCalled();
      expect(currentTab()).toBe('Overview');
    });
  });
});

describe('Headings the journeys use stay, each on its tab', () => {
  const OVERVIEW = ['Request and income', 'Consents', 'Loan account'];
  const DECISION_H2 = ['Decision summary'];
  const DECISION_H3 = ['Reasons', 'Rule results', 'Score breakdown', 'Recommended terms', 'Versions used', 'Service results'];

  it('puts each heading on its own tab and on no other, for a disbursed case', async () => {
    const application = joelDisbursedCase();
    const expected: Readonly<Record<string, readonly string[]>> = {
      overview: [...OVERVIEW, 'Decision outcome', 'Records agree', 'Schedule lines'],
      decision: [...DECISION_H2, ...DECISION_H3],
      record: ['Decision record'],
      history: ['History'],
    };
    const everything = Object.values(expected).flat();
    for (const [tab, names] of Object.entries(expected)) {
      await renderCase(application, { tab });
      for (const name of names) {
        const present = hasHeading(name) || hasRegion(name);
        expect(present, `${name} on ${tab}`).toBe(true);
      }
      for (const name of everything.filter((other) => !names.includes(other))) {
        const present = hasHeading(name) || hasRegion(name);
        expect(present, `${name} is not on ${tab}`).toBe(false);
      }
      cleanup();
    }
  });
});

describe('Cross-references name the tab they point to', () => {
  describe('Scenario: Re-check note (same tab)', () => {
    it('may say "below", because the re-check summary and Service results are both on the Decision tab', async () => {
      await renderCase(mariaRecheckedCase(), { tab: 'decision' });

      expect(screen.getByText('The re-check used a simulated service. Its result is under Service results below.')).toBeVisible();
    });
  });

  describe('Scenario: Review note', () => {
    it('says "see Service results on the Decision tab" in the recommendation panel on the Overview', async () => {
      await renderCase(joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }));

      expect(screen.getByText('Based on simulated services — see Service results on the Decision tab.')).toBeVisible();
    });
  });

  describe('Scenario: Record note', () => {
    it('says the record holds the inputs below and the service results on the Decision tab', async () => {
      await renderCase(joelReferredCase(), { tab: 'record' });

      expect(region('Decision record')).toHaveTextContent(
        'The record is stored once and never changed. It holds the inputs below and the service results on the Decision tab.',
      );
    });

    it('names the Decision tab, not the Decision summary, for a re-checked case', async () => {
      await renderCase(mariaRecheckedCase(), { tab: 'record' });

      expect(region('Decision record')).toHaveTextContent('listed under Earlier decision records on the Decision tab');
    });
  });

  it('never says "above" or "below" for content on another tab', async () => {
    // The Decision tab holds both the re-check summary and Service results, so its own "below" is a same-tab pointer.
    for (const tab of ['overview', 'record', 'history']) {
      await renderCase(mariaRecheckedCase(), { tab });
      expect(document.body.textContent ?? '', tab).not.toMatch(/Service results (above|below)|results above/);
      cleanup();
    }
  });
});

describe('The Decision tab holds the decision summary', () => {
  it('shows Reasons, Rule results with all 12 rules, Score breakdown and Versions used for a referred case', async () => {
    const application = joelReferredCase();
    await renderCase(application, { tab: 'decision' });

    const summary = region('Decision summary');
    for (const name of ['Reasons', 'Rule results', 'Score breakdown', 'Versions used']) {
      expect(within(summary).getByRole('heading', { level: 3, name })).toBeVisible();
    }
    const rules = within(summary).getByRole('heading', { level: 3, name: 'Rule results' }).parentElement as HTMLElement;
    expect(within(rules).getAllByRole('listitem')).toHaveLength(12);
  });

  it('lists every Warning row before every Pass row, with no control to reveal them', async () => {
    const { container } = await renderCase(joelReferredCase(), { tab: 'decision' });

    const rules = screen.getByRole('heading', { level: 3, name: 'Rule results' }).parentElement as HTMLElement;
    const states = within(rules)
      .getAllByRole('listitem')
      .map((item) => (/(Fail|Warning|Pass|Not evaluated)$/.exec(item.querySelector('span.rounded-full')?.textContent ?? '') ?? [''])[0]);
    expect(states.lastIndexOf('Warning')).toBeLessThan(states.indexOf('Pass'));
    expect(container.querySelectorAll('details, summary, [hidden], [aria-expanded]')).toHaveLength(0);
  });

  it('keeps the earlier decision records of a re-checked case on this tab and off the Overview', async () => {
    await renderCase(mariaRecheckedCase(), { tab: 'decision' });
    expect(screen.getByRole('heading', { name: 'Earlier decision records' })).toBeVisible();
    cleanup();

    await renderCase(mariaRecheckedCase());
    expect(screen.queryByRole('heading', { name: 'Earlier decision records' })).not.toBeInTheDocument();
  });
});

describe('The History tab holds the case history', () => {
  it('shows every entry newest first with who, role, time, from, to and reason', async () => {
    await renderCase(joelDisbursedCase(), { tab: 'history' });

    const entries = within(region('History')).getAllByRole('listitem');
    expect(entries.length).toBeGreaterThan(0);
    const times = entries.map((entry) => entry.querySelector('time')?.getAttribute('datetime') ?? '');
    expect(times).toEqual([...times].sort().reverse());
    for (const entry of entries) {
      expect(entry.textContent).toMatch(/→/);
      expect(entry.querySelector('time')).not.toBeNull();
    }
  });

  it('says there is no history yet when the API sends none', async () => {
    await renderCase({ ...ramonDeclinedCase(), history: [] }, { tab: 'history' });

    expect(region('History')).toHaveTextContent('No history yet.');
  });
});
