import {
  type ApplicationDetail,
  ProblemCode,
  type ReplayResult as ReplayResultData,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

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
  getApplication: vi.fn(),
  getDecisionReplay: vi.fn(),
}));

import { ApiProblem, getApplication, getDecisionReplay } from '@/lib/api-client';
import CasePage from './page';

const getCase = vi.mocked(getApplication);
const getReplay = vi.mocked(getDecisionReplay);

const FIXED_WIDTH = /[ "](w-\[|min-w-[1-9[])|\[\d+(px|rem)\]/;

const VERSIONS = { product: 'Personal loan v1', ruleSet: 'v1', scorecard: 'v1', engine: 'engine-1.0.0' };

const BUREAU = {
  service: 'credit_bureau' as const,
  serviceName: 'Credit bureau',
  simulated: true as const,
  provider: 'Simulated credit bureau',
  availability: 'available' as const,
  cause: null,
  reference: 'SIM-CB-0002',
  details: { fileDepth: 'established', tradeLines: 5 },
  at: '2026-11-28T02:00:00+00:00',
};
const KYC = {
  service: 'kyc_aml' as const,
  serviceName: 'KYC/AML screening',
  simulated: true as const,
  provider: 'Simulated KYC/AML',
  availability: 'available' as const,
  cause: null,
  reference: 'SIM-KYC-0002',
  details: { sanctionsMatch: false },
  at: '2026-11-28T02:00:00+00:00',
};

const CONSENTS = (['credit_bureau_check', 'data_processing', 'terms_and_conditions'] as const).map((type) => ({
  type,
  textVersion: 'v1',
  channel: 'branch_assisted' as const,
  givenAt: '2026-11-28T02:00:00+00:00',
  recordedBy: 'Paolo Tan',
}));

/** The case's only decision record is the automated one, so the current decision is the same record (AIM-27). */
function withAutomatedRecord(
  detail: Omit<ApplicationDetail, 'currentDecision' | 'decisionRecords'>,
): ApplicationDetail {
  return {
    ...detail,
    currentDecision: {
      ...detail.decision,
      id: '7e000000-0000-4000-8000-000000002099',
      kind: 'automated',
      sequence: 1,
      supersedesId: null,
      recheckedService: null,
      requestedBy: null,
    },
    decisionRecords: [],
  };
}

/** Joel Reyes, F2: referred, score 612, grade C. */
const JOEL: ApplicationDetail = withAutomatedRecord({
  id: '22222222-2222-4222-8222-222222222222',
  reference: 'APP-1002',
  status: 'REFERRED',
  version: 2,
  applicant: { id: '0a1b2c3d-0002-4000-8000-000000000002', displayName: 'Joel Reyes', customerReference: 'SYN-0002', ageYears: 41 },
  productLabel: 'Personal loan v1',
  amount: '200000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '60000.00',
  verifiedMonthlyIncome: '58000.00',
  consents: CONSENTS,
  decision: {
    outcome: 'REFERRED',
    score: 612,
    grade: 'C',
    reasons: [{ code: 'REF_DTI', text: 'Debt-to-income 43% is above 40%.' }],
    recommendedTerms: { amount: '189119.88', tenorMonths: 24, note: null },
    inputs: {
      amount: '200000.00',
      tenorMonths: 24,
      declaredMonthlyIncome: '60000.00',
      verifiedMonthlyIncome: '58000.00',
      employmentType: 'employed',
      ageYears: 41,
      decisionDate: '2026-11-28',
    },
    services: [BUREAU, KYC],
    derived: { debtToIncome: '0.43', incomeVariance: '0.033333' },
    rules: [
      { id: 'age', kind: 'knockout', result: 'pass', value: '41', threshold: null },
      { id: 'dti', kind: 'trigger', result: 'warn', value: '0.43', threshold: '0.40' },
    ],
    scoreBreakdown: {
      lines: [
        { key: 'history', label: 'Credit history', detail: '7 years', points: 80 },
        { key: 'income', label: 'Income', detail: null, points: -10 },
      ],
      total: 612,
    },
    versions: VERSIONS,
    recordedAt: '2026-11-28T02:00:01+00:00',
  },
  history: [
    {
      sequence: 3,
      occurredAt: '2026-11-28T02:00:01+00:00',
      actor: { kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' },
      fromStatus: 'SUBMITTED',
      toStatus: 'REFERRED',
      reason: 'Referred: debt-to-income above 40%.',
      changes: { before: {}, after: {} },
    },
    {
      sequence: 2,
      occurredAt: '2026-11-28T02:00:00+00:00',
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      reason: 'Application submitted.',
      changes: { before: {}, after: {} },
    },
    {
      sequence: 1,
      occurredAt: '2026-11-28T02:00:00+00:00',
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      fromStatus: null,
      toStatus: 'DRAFT',
      reason: 'Application created.',
      changes: { before: {}, after: {} },
    },
  ],
  createdAt: '2026-11-28T02:00:00+00:00',
  recommendations: [],
  approverDecisions: [],
  viewerAuthority: null,
  actions: { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] },
  pricing: null,
  offer: null,
  acceptance: null,
  booking: null,
  loanAccount: null,
  disbursement: null,
  recordsAgree: null,
});

/** Ramon Cruz: a sanctions match, auto-declined without a score. */
const RAMON: ApplicationDetail = withAutomatedRecord({
  ...JOEL,
  id: '33333333-3333-4333-8333-333333333333',
  reference: 'APP-1003',
  status: 'AUTO_DECLINED',
  applicant: { id: '0a1b2c3d-0003-4000-8000-000000000003', displayName: 'Ramon Cruz', customerReference: 'SYN-0003', ageYears: 35 },
  decision: {
    ...JOEL.decision,
    outcome: 'AUTO_DECLINED',
    score: null,
    grade: null,
    reasons: [{ code: 'KO_SANCTIONS', text: 'Possible match on the simulated sanctions list.' }],
    recommendedTerms: null,
    scoreBreakdown: null,
    services: [BUREAU, { ...KYC, details: { sanctionsMatch: true } }],
  },
});

const MATCH: ReplayResultData = {
  matches: true,
  engineVersion: 'engine-1.0.0',
  versions: VERSIONS,
  stored: { outcome: 'REFERRED', score: 612, grade: 'C', reasonCodes: ['REF_DTI'], recommendedAmount: '189119.88', recommendedTenorMonths: 24 },
  replayed: { outcome: 'REFERRED', score: 612, grade: 'C', reasonCodes: ['REF_DTI'], recommendedAmount: '189119.88', recommendedTenorMonths: 24 },
  cannotReplayReason: null,
  differences: [],
};

function props(id: string, replay?: string, tab?: string) {
  return {
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve({
      ...(replay === undefined ? {} : { replay }),
      ...(tab === undefined ? {} : { tab }),
    }),
  };
}

beforeEach(() => {
  getCase.mockReset();
  getReplay.mockReset();
  nav.redirect.mockClear();
});

describe('Case page for a referred case (loan-applications: Referred case page)', () => {
  beforeEach(() => {
    getCase.mockResolvedValue(JOEL);
  });

  it('asks the API for the case in the URL', async () => {
    render(await CasePage(props(JOEL.id)));

    expect(getCase).toHaveBeenCalledWith(JOEL.id);
    expect(getReplay).not.toHaveBeenCalled();
  });

  it('shows the header facts, the banner, the amounts, the reasons and the history', async () => {
    render(await CasePage(props(JOEL.id)));

    expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
    expect(screen.getByText('Joel Reyes')).toBeVisible();
    expect(screen.getByText('SYN-0002')).toBeVisible();
    expect(screen.getAllByText('Personal loan v1').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');

    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByRole('heading', { name: 'Referred for review' })).toBeVisible();
    expect(banner).toHaveTextContent('Score 612, grade C');

    const request = screen.getByRole('region', { name: 'Request and income' });
    expect(request).toHaveTextContent('₱200,000.00 over 24 months');
    expect(request).toHaveTextContent('₱60,000.00');
    expect(request).toHaveTextContent('₱58,000.00');

    cleanup();
    render(await CasePage(props(JOEL.id, undefined, 'decision')));
    const decision = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(decision).getByText('Debt-to-income 43% is above 40%.')).toBeVisible();
    expect(within(decision).getByText('REF_DTI')).toBeVisible();
    expect(within(decision).getByText('Debt-to-income')).toBeVisible();
    expect(within(decision).getByText('Credit history')).toBeVisible();
    expect(within(decision).getByText('Total score')).toBeVisible();
    expect(decision).toHaveTextContent('₱189,119.88 over 24 months');
    expect(decision).toHaveTextContent('Personal loan v1');
    expect(decision).toHaveTextContent('engine-1.0.0');

    cleanup();
    render(await CasePage(props(JOEL.id, undefined, 'record')));
    expect(screen.getAllByText('41').length).toBeGreaterThan(0);

    cleanup();
    render(await CasePage(props(JOEL.id, undefined, 'history')));
    const history = screen.getByRole('region', { name: 'History' });
    expect(within(history).getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows the history newest first with who, role, time and reason (application-lifecycle: History on the case page)', async () => {
    render(await CasePage(props(JOEL.id, undefined, 'history')));

    const entries = within(screen.getByRole('region', { name: 'History' })).getAllByRole('listitem');
    expect(entries[0]).toHaveTextContent('Submitted → to Referred for review');
    expect(entries[0]).toHaveTextContent('System (automated decision)');
    expect(entries[0]).toHaveTextContent('Referred: debt-to-income above 40%.');
    expect(entries[1]).toHaveTextContent('Draft → to Submitted');
    expect(entries[2]).toHaveTextContent('New → to Draft');
    expect(entries[2]).toHaveTextContent('Paolo Tan');
    expect(entries[2]).toHaveTextContent('Loan officer');
    expect(within(entries[2] as HTMLElement).getByText(/28 Nov 2026/)).toBeVisible();
  });

  it('shows three consents with version, time, "branch-assisted" and who recorded them (loan-applications: Consents are recorded)', async () => {
    render(await CasePage(props(JOEL.id)));

    const consents = within(screen.getByRole('region', { name: 'Consents' })).getAllByRole('listitem');
    expect(consents).toHaveLength(3);
    expect(consents[0]).toHaveTextContent('Credit bureau check');
    expect(consents[1]).toHaveTextContent('Data processing (Data Privacy Act)');
    expect(consents[2]).toHaveTextContent('Terms and conditions');
    for (const consent of consents) {
      expect(consent).toHaveTextContent('Text v1');
      expect(consent).toHaveTextContent('branch-assisted');
      expect(consent).toHaveTextContent('Recorded by Paolo Tan');
      expect(consent).toHaveTextContent('28 Nov 2026');
    }
  });

  it('labels every service result "Simulated" beside its service name (simulated-services: Labels on the case page)', async () => {
    render(await CasePage(props(JOEL.id, undefined, 'decision')));

    const services = within(screen.getByRole('region', { name: 'Decision summary' })).getAllByRole('heading', { level: 4 });
    expect(services.map((heading) => heading.textContent)).toEqual(['Credit bureau', 'KYC/AML screening']);
    for (const heading of services) {
      expect(within(heading.parentElement as HTMLElement).getByText('Simulated')).toBeVisible();
    }
    expect(screen.getByText('File depth')).toBeVisible();
    expect(screen.getByText('established')).toBeVisible();
  });

  it('has the decision record with the stored inputs and a "Run replay check" link to ?tab=record&replay=1', async () => {
    render(await CasePage(props(JOEL.id, undefined, 'record')));

    const record = screen.getByRole('region', { name: 'Decision record' });
    expect(record).toHaveTextContent('Debt-to-income43%');
    expect(record).toHaveTextContent('₱200,000.00 over 24 months');
    expect(within(record).getByRole('link', { name: 'Run replay check' })).toHaveAttribute('href', '?tab=record&replay=1');
    expect(within(record).queryByRole('region', { name: 'Replay result' })).not.toBeInTheDocument();
  });

  it('shows the same case the same way when rendered twice from the same data (loan-applications: Case survives a reload)', async () => {
    const first = render(await CasePage(props(JOEL.id)));
    const firstHtml = first.container.innerHTML;
    first.unmount();

    const second = render(await CasePage(props(JOEL.id)));

    expect(second.container.innerHTML).toBe(firstHtml);
  });

  it('uses no pixel or rem width, so it reads at 360 px (loan-applications: Case page at phone width)', async () => {
    const { container } = render(await CasePage(props(JOEL.id)));

    expect(container.innerHTML).not.toMatch(FIXED_WIDTH);
  });
});

describe('Case page for an auto-declined case (automated-decision: Auto-declined case page)', () => {
  it('shows the "Auto-declined" banner, "Not scored", the sanctions reason and the KYC/AML result labelled "Simulated"', async () => {
    getCase.mockResolvedValue(RAMON);

    render(await CasePage(props(RAMON.id)));

    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByRole('heading', { name: 'Auto-declined' })).toBeVisible();
    expect(banner).toHaveTextContent('Not scored');

    cleanup();
    render(await CasePage(props(RAMON.id, undefined, 'decision')));
    const decision = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(decision).getByText('Possible match on the simulated sanctions list.')).toBeVisible();
    expect(within(decision).getAllByText('Not scored').length).toBeGreaterThan(0);
    expect(within(decision).getByText('No recommended terms for this outcome.')).toBeVisible();

    const kyc = within(decision).getByRole('heading', { name: 'KYC/AML screening' }).parentElement as HTMLElement;
    expect(within(kyc).getByText('Simulated')).toBeVisible();
  });

  it('says why there is no recommended amount when income supports less than the minimum', async () => {
    getCase.mockResolvedValue({
      ...JOEL,
      decision: {
        ...JOEL.decision,
        recommendedTerms: { amount: null, tenorMonths: 24, note: 'Verified income supports less than the product minimum.' },
      },
    });

    render(await CasePage(props(JOEL.id, undefined, 'decision')));

    expect(screen.getByText('Verified income supports less than the product minimum.')).toBeVisible();
  });
});

describe('Case page rule results (automated-decision: The case page explains the decision)', () => {
  const BAND_DECLINED: ApplicationDetail = {
    ...RAMON,
    decision: {
      ...RAMON.decision,
      score: 580,
      grade: 'E',
      reasons: [{ code: 'DECLINE_SCORE_BAND', text: 'Score 580 is below the minimum of 600.' }],
      rules: [
        { id: 'age', kind: 'knockout', result: 'pass', value: '41', threshold: '21-65' },
        { id: 'sanctions', kind: 'knockout', result: 'pass', value: 'clear', threshold: 'clear' },
        { id: 'existing_default', kind: 'knockout', result: 'pass', value: 'no', threshold: 'no' },
        { id: 'decline_band', kind: 'band', result: 'fail', value: '580', threshold: '>= 600' },
        { id: 'dti', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
        { id: 'refer_band', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
        { id: 'bureau_unavailable', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
        { id: 'kyc_aml_unavailable', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
        { id: 'identity_verified', kind: 'trigger', result: 'not_evaluated', value: null, threshold: 'verified' },
      ],
    },
  };

  it('words every engine rule and never shows a raw rule id or calls the decline band a referral trigger', async () => {
    getCase.mockResolvedValue(BAND_DECLINED);

    const { container } = render(await CasePage(props(BAND_DECLINED.id, undefined, 'decision')));

    expect(screen.getByText('Decline band (score)')).toBeVisible();
    expect(screen.getByText('Credit bureau available')).toBeVisible();
    expect(screen.getByText('KYC/AML screening available')).toBeVisible();
    expect(screen.getByText('Identity verification')).toBeVisible();
    const declineBand = screen.getByText('Decline band (score)').closest('li') as HTMLElement;
    expect(within(declineBand).getByText('Fail')).toBeVisible();
    expect(declineBand).toHaveTextContent('Score band');
    expect(declineBand).not.toHaveTextContent('Referral trigger');
    for (const id of ['decline_band', 'bureau_unavailable', 'kyc_aml_unavailable', 'identity_verified', 'refer_band']) {
      expect(container).not.toHaveTextContent(id);
    }
  });
});

describe('Case page replay check (automated-decision: Replay result on the case page)', () => {
  it('fetches the replay on the server for ?replay=1 and shows the match with the versions used', async () => {
    getCase.mockResolvedValue(JOEL);
    getReplay.mockResolvedValue(MATCH);

    render(await CasePage(props(JOEL.id, '1')));

    expect(getReplay).toHaveBeenCalledWith(JOEL.id);
    const result = screen.getByRole('region', { name: 'Replay result' });
    expect(within(result).getByText('Replay matches the stored decision')).toBeVisible();
    expect(result).toHaveTextContent('Personal loan v1');
    expect(result).toHaveTextContent('Rule set');
    expect(result).toHaveTextContent('Scorecard');
    expect(result).toHaveTextContent('engine-1.0.0');
    expect(result).toHaveTextContent('Referred for review');
    expect(result).toHaveTextContent('612');
    expect(result).toHaveTextContent('REF_DTI');
    expect(result).toHaveTextContent('₱189,119.88 over 24 months');
  });

  it.each([undefined, '0', 'yes'])('does not run the replay for replay=%s', async (value) => {
    getCase.mockResolvedValue(JOEL);

    render(await CasePage(props(JOEL.id, value)));

    expect(getReplay).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Replay result' })).not.toBeInTheDocument();
  });

  it('lists each difference when the replay does not match, and never says it matches', async () => {
    getCase.mockResolvedValue(JOEL);
    getReplay.mockResolvedValue({
      ...MATCH,
      matches: false,
      replayed: { ...MATCH.stored, score: 640, grade: 'B' },
      differences: [
        { field: 'score', stored: '612', replayed: '640' },
        { field: 'grade', stored: 'C', replayed: 'B' },
      ],
    });

    render(await CasePage(props(JOEL.id, '1')));

    const result = screen.getByRole('region', { name: 'Replay result' });
    expect(within(result).getByText('Replay does not match the stored decision')).toBeVisible();
    expect(within(result).queryByText('Replay matches the stored decision')).not.toBeInTheDocument();
    const differences = within(result).getAllByRole('listitem');
    expect(differences[0]).toHaveTextContent('ScoreStored: 612');
    expect(differences[1]).toHaveTextContent('GradeStored: C');
    expect(differences[0]).toHaveTextContent('Stored: 612');
    expect(differences[0]).toHaveTextContent('Replayed: 640');
    expect(differences[1]).toHaveTextContent('Stored: C');
  });

  it('shows the reason when the decision cannot be replayed, and never says it matches', async () => {
    getCase.mockResolvedValue(JOEL);
    getReplay.mockResolvedValue({
      ...MATCH,
      matches: false,
      replayed: null,
      cannotReplayReason: 'Engine version engine-0.9.0 is not available in this build.',
    });

    render(await CasePage(props(JOEL.id, '1')));

    const result = screen.getByRole('region', { name: 'Replay result' });
    expect(result).toHaveTextContent('Cannot replay this decision');
    expect(result).toHaveTextContent('Engine version engine-0.9.0 is not available in this build.');
    expect(result).toHaveTextContent('The decision itself is unaffected. Contact the platform team.');
    expect(within(result).queryByText('Replay matches the stored decision')).not.toBeInTheDocument();
  });

  it('keeps the case on screen and shows the API text when only the replay fails', async () => {
    getCase.mockResolvedValue(JOEL);
    getReplay.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

    render(await CasePage(props(JOEL.id, '1')));

    expect(screen.getByRole('heading', { level: 1, name: 'APP-1002' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
  });

  it('tells the user the record is unchanged and offers to run the replay check again', async () => {
    getCase.mockResolvedValue(JOEL);
    getReplay.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));

    render(await CasePage(props(JOEL.id, '1')));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The decision record is unchanged.');
    expect(within(alert).getByRole('link', { name: 'Run the replay check again' })).toHaveAttribute('href', '?tab=record&replay=1');
  });

  it('leaves the prototype label to the shell: it is not in the page and the page has exactly one main', async () => {
    getCase.mockResolvedValue(JOEL);

    const { container } = render(await CasePage(props(JOEL.id)));

    expect(screen.queryByText('Prototype: services are simulated')).not.toBeInTheDocument();
    expect(container.querySelectorAll('main')).toHaveLength(1);
  });

  it('ends the session when the replay gets a 401', async () => {
    getCase.mockResolvedValue(JOEL);
    getReplay.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session has expired.'));

    await expect(CasePage(props(JOEL.id, '1'))).rejects.toBeInstanceOf(nav.RedirectSignal);
    expect(nav.redirect).toHaveBeenCalledWith('/session/end?reason=expired');
  });
});

describe('Case page when the API refuses or cannot answer', () => {
  it('shows the not-allowed view naming the role for a 403, with none of the case data (loan-applications: Approver opens a case outside her view)', async () => {
    getCase.mockRejectedValue(
      new ApiProblem(403, ProblemCode.RoleNotAllowed, "Your role (Approver) can't open this case at its current stage."),
    );

    render(await CasePage(props(JOEL.id)));

    expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Approver');
    expect(screen.queryByText('APP-1002')).not.toBeInTheDocument();
    expect(screen.queryByText('Joel Reyes')).not.toBeInTheDocument();
    expect(getReplay).not.toHaveBeenCalled();
  });

  it('sends a 401 to /session/end', async () => {
    getCase.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionInvalid, 'Your session is no longer valid.'));

    await expect(CasePage(props(JOEL.id))).rejects.toBeInstanceOf(nav.RedirectSignal);
    expect(nav.redirect).toHaveBeenCalledWith('/session/end?reason=ended');
  });

  it('shows the API text in the error view for a 503', async () => {
    const detail = 'The service is not reachable. Try again shortly.';
    getCase.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, detail, { requestId: 'req-1' }));

    render(await CasePage(props(JOEL.id)));

    expect(screen.getByRole('alert')).toHaveTextContent(detail);
    expect(screen.getByText('req-1')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', `/cases/${JOEL.id}`);
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('offers "Back to cases" on the not-allowed view for a 403 (console-ux: Refused case has a way back)', async () => {
    getCase.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, "Your role (Approver) can't open this case at its current stage."));

    render(await CasePage(props(JOEL.id)));

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Back to sign-in' })).not.toBeInTheDocument();
  });

  it('shows "Case not found" with the API text and "Back to cases", and no "Try again", for a 404 (console-ux: Unknown case)', async () => {
    const detail = 'That case does not exist.';
    getCase.mockRejectedValue(new ApiProblem(404, ProblemCode.NotFound, detail, { requestId: 'req-1' }));

    render(await CasePage(props(JOEL.id)));

    expect(screen.getByRole('heading', { level: 1, name: 'Case not found' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(detail);
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('lets an unexpected, non-API error reach the error boundary', async () => {
    getCase.mockRejectedValue(new TypeError('boom'));

    await expect(CasePage(props(JOEL.id))).rejects.toThrow('boom');
  });
});
