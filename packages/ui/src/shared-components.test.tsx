import {
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUSES,
  type CaseEventView,
  type DecisionReasonView,
  RULE_IDS,
  type RuleResultView,
  type ScoreBreakdownView,
} from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Fact, FactList } from './components/fact-list';
import { HistoryTimeline } from './components/history-timeline';
import { Money, pesos } from './components/money';
import { OutcomeBanner } from './components/outcome-banner';
import { ReasonList } from './components/reason-list';
import { RuleResultList } from './components/rule-result-list';
import { ScoreBreakdown } from './components/score-breakdown';
import { SimulatedBadge } from './components/simulated-badge';
import { SimulatedNote } from './components/simulated-note';
import { SyntheticBadge } from './components/synthetic-badge';
import { StatusPill } from './components/status-pill';

describe('FactList', () => {
  it('shows each fact as a term and its value in one definition list', () => {
    const { container } = render(
      <FactList>
        <Fact label="Age">34</Fact>
        <Fact label="Product">Personal loan</Fact>
      </FactList>,
    );

    expect(container.querySelectorAll('dl')).toHaveLength(1);
    expect(screen.getByText('Age', { selector: 'dt' })).toBeVisible();
    expect(screen.getByText('34', { selector: 'dd' })).toBeVisible();
    expect(screen.getByText('Personal loan', { selector: 'dd' })).toBeVisible();
  });
});

describe('SimulatedNote', () => {
  it('shows the Simulated badge beside the text it is given', () => {
    render(<SimulatedNote>Simulated e-signature</SimulatedNote>);

    expect(screen.getByText('Simulated')).toBeVisible();
    expect(screen.getByText('Simulated e-signature')).toBeVisible();
  });
});

describe('pesos', () => {
  it('formats a decimal string and returns anything else as received', () => {
    expect(pesos('5253.45')).toBe('₱5,253.45');
    expect(pesos('not an amount')).toBe('not an amount');
  });
});

describe('Money', () => {
  it('formats a decimal string as pesos to the centavo', () => {
    render(<Money amount="189119.88" />);
    expect(screen.getByText('₱189,119.88')).toBeVisible();
  });

  it('keeps a value a float would disturb', () => {
    render(<Money amount="5253.45" />);
    expect(screen.getByText('₱5,253.45')).toBeVisible();
  });

  it('keeps every digit of a large amount and pads the centavos', () => {
    render(<Money amount="9007199254740993" />);
    expect(screen.getByText('₱9,007,199,254,740,993.00')).toBeVisible();
  });

  it('shows something that is not a decimal string as received', () => {
    render(<Money amount="abc" />);
    expect(screen.getByText('abc')).toBeVisible();
  });
});

describe('StatusPill', () => {
  it.each(APPLICATION_STATUSES)('shows the staff label for %s', (status) => {
    render(<StatusPill status={status} />);
    expect(screen.getByText(APPLICATION_STATUS_LABELS[status])).toBeVisible();
  });

  it('reads REFERRED as "Referred for review"', () => {
    render(<StatusPill status="REFERRED" />);
    expect(screen.getByText('Referred for review')).toBeVisible();
  });
});

describe('SimulatedBadge', () => {
  it('says "Simulated"', () => {
    render(<SimulatedBadge />);
    expect(screen.getByText('Simulated')).toBeVisible();
  });
});

describe('SyntheticBadge', () => {
  it('says "Synthetic"', () => {
    render(<SyntheticBadge />);
    expect(screen.getByText('Synthetic')).toBeVisible();
  });
});

describe('OutcomeBanner', () => {
  it('reads an approval with its score and grade', () => {
    render(<OutcomeBanner outcome="AUTO_APPROVED" score={742} grade="A" />);
    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByRole('heading', { name: 'Auto-approved' })).toBeVisible();
    expect(within(banner).getByText('Score 742, grade A')).toBeVisible();
    expect(within(banner).getByText(/simulated/i)).toBeVisible();
  });

  it('reads a referral', () => {
    render(<OutcomeBanner outcome="REFERRED" score={612} grade="C" />);
    expect(screen.getByRole('heading', { name: 'Referred for review' })).toBeVisible();
    expect(screen.getByText('Score 612, grade C')).toBeVisible();
  });

  it('reads a knockout decline as "Not scored"', () => {
    render(<OutcomeBanner outcome="AUTO_DECLINED" score={null} grade={null} />);
    expect(screen.getByRole('heading', { name: 'Auto-declined' })).toBeVisible();
    expect(screen.getByText('Not scored')).toBeVisible();
  });
});

describe('ReasonList', () => {
  it('lists each reason with its code', () => {
    const reasons: DecisionReasonView[] = [
      { code: 'REF_THIN_FILE', text: 'Thin credit bureau file: 1 trade line.' },
      { code: 'REF_SCORE_BAND', text: 'Score 612 is in the referral band (600–699).' },
    ];
    render(<ReasonList reasons={reasons} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Thin credit bureau file: 1 trade line.')).toBeVisible();
    expect(screen.getByText('REF_SCORE_BAND')).toBeVisible();
  });

  it('says there are no reasons for an approval', () => {
    render(<ReasonList reasons={[]} />);
    expect(screen.getByText(/nothing triggered/i)).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});

describe('RuleResultList', () => {
  const rules: RuleResultView[] = [
    { id: 'age', kind: 'knockout', result: 'pass', value: '34', threshold: '21-65' },
    { id: 'dti', kind: 'trigger', result: 'fail', value: '0.43', threshold: '0.40' },
    { id: 'above_auto_limit', kind: 'trigger', result: 'warn', value: '200000.00', threshold: '150000.00' },
    { id: 'refer_band', kind: 'trigger', result: 'not_evaluated', value: null, threshold: null },
  ];

  it('shows each rule with its result label', () => {
    render(<RuleResultList rules={rules} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(4);
    // Rows come Fail, Warning, Pass, then Not evaluated (console-ux "Failing rules first, all rules shown").
    expect(within(items[0]!).getByText('Fail')).toBeVisible();
    expect(within(items[1]!).getByText('Warning')).toBeVisible();
    expect(within(items[2]!).getByText('Pass')).toBeVisible();
    expect(within(items[3]!).getByText('Not evaluated')).toBeVisible();
  });

  it('words every rule the engine records, never a raw id, and shows the decline band as a score band, not a referral trigger', () => {
    const engineRules: RuleResultView[] = RULE_IDS.map((id) => ({
      id,
      kind: id === 'decline_band' ? 'band' : 'trigger',
      result: 'not_evaluated',
      value: null,
      threshold: null,
    }));
    const { container } = render(<RuleResultList rules={engineRules} />);
    for (const id of RULE_IDS.filter((entry) => entry.includes('_'))) {
      expect(container).not.toHaveTextContent(id);
    }
    expect(screen.getByText('Decline band (score)')).toBeVisible();
    expect(screen.getByText('Credit bureau available')).toBeVisible();
    expect(screen.getByText('KYC/AML screening available')).toBeVisible();
    expect(screen.getByText('Identity verification')).toBeVisible();
    const declineBand = screen.getByText('Decline band (score)').closest('li') as HTMLElement;
    expect(declineBand).toHaveTextContent('Score band');
    expect(declineBand).not.toHaveTextContent('Referral trigger');
  });

  it('words ratio and amount values, and shows others as stored', () => {
    render(<RuleResultList rules={rules} />);
    expect(screen.getByText(/Value 43% · Limit 40%/)).toBeVisible();
    expect(screen.getByText(/Value ₱200,000\.00 · Limit ₱150,000\.00/)).toBeVisible();
    expect(screen.getByText(/Value 34 · Limit 21-65/)).toBeVisible();
  });
});

describe('ScoreBreakdown', () => {
  const breakdown: ScoreBreakdownView = {
    lines: [
      { key: 'base', label: 'Base points', detail: null, points: 552 },
      { key: 'credit_history', label: 'Credit history', detail: '7 years', points: 70 },
      { key: 'missed', label: 'Recent missed payment', detail: 'None', points: 0 },
      { key: 'penalty', label: 'Penalty', detail: null, points: -20 },
    ],
    total: 742,
  };

  it('lists every line with signed points and the total', () => {
    render(<ScoreBreakdown breakdown={breakdown} />);
    const table = screen.getByRole('table', { name: 'Score breakdown' });
    expect(within(table).getByText('+70')).toBeVisible();
    expect(within(table).getByText('-20')).toBeVisible();
    expect(within(table).getByText('7 years')).toBeVisible();
    const total = within(table).getByRole('row', { name: /Total score/ });
    expect(total).toHaveTextContent('742');
  });

  it('says "Not scored" without a breakdown', () => {
    render(<ScoreBreakdown breakdown={null} />);
    expect(screen.getByText('Not scored')).toBeVisible();
  });
});

describe('HistoryTimeline', () => {
  const events: CaseEventView[] = [
    {
      sequence: 1,
      occurredAt: '2026-11-28T01:00:00.000Z',
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      fromStatus: null,
      toStatus: 'DRAFT',
      reason: 'Application captured.',
      changes: { before: {}, after: {} },
    },
    {
      sequence: 3,
      occurredAt: '2026-11-28T01:00:02.000Z',
      actor: { kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' },
      fromStatus: 'SUBMITTED',
      toStatus: 'AUTO_APPROVED',
      reason: 'Auto-approved by decision record 1.',
      changes: { before: {}, after: {} },
    },
    {
      sequence: 2,
      occurredAt: '2026-11-28T01:00:01.000Z',
      actor: { kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      reason: 'Application submitted.',
      changes: { before: {}, after: {} },
    },
  ];

  it('hides the arrow from assistive technology and reads it as "to"', () => {
    render(<HistoryTimeline events={events} />);
    const item = screen.getAllByRole('listitem')[0] as HTMLElement;

    expect(within(item).getByText('→')).toHaveAttribute('aria-hidden', 'true');
    expect(within(item).getByText('to')).toHaveClass('sr-only');
  });

  it('lists the newest entry first with from, to, actor, role, time and reason', () => {
    render(<HistoryTimeline events={events} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Submitted → to Auto-approved');
    expect(items[1]).toHaveTextContent('Draft → to Submitted');
    expect(items[2]).toHaveTextContent('New → to Draft');
    expect(within(items[0]!).getByText('System (automated decision)')).toBeVisible();
    expect(within(items[0]!).getByText('System')).toBeVisible();
    expect(within(items[2]!).getByText('Paolo Tan')).toBeVisible();
    expect(within(items[2]!).getByText('Loan officer')).toBeVisible();
    expect(within(items[0]!).getByText('Auto-approved by decision record 1.')).toBeVisible();
    expect(within(items[0]!).getByText(/28 Nov 2026/)).toHaveAttribute('datetime', '2026-11-28T01:00:02.000Z');
    expect(within(items[0]!).getByText(/\(Manila\)/)).toBeVisible();
  });

  it('has no fixed widths', () => {
    const { container } = render(<HistoryTimeline events={events} />);
    expect(container.innerHTML).not.toMatch(/[ "](w-\S|min-w-[1-9[])|\[\d+px\]/);
  });

  it('says there is no history for an empty list', () => {
    render(<HistoryTimeline events={[]} />);
    expect(screen.getByText('No history yet.')).toBeVisible();
  });
});
