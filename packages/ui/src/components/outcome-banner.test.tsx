import type { DecisionReasonView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OutcomeBanner } from './outcome-banner';

// automated-decision "The outcome banner shows its reasons" and "...is labelled as the automated decision".

const JOEL_REASONS: readonly DecisionReasonView[] = [
  { code: 'REF_THIN_FILE', text: 'Thin credit bureau file: 1 trade line.' },
  { code: 'REF_SCORE_BAND', text: 'Score 612 is in the referral band (600–699).' },
];

afterEach(cleanup);

describe('OutcomeBanner reasons', () => {
  it('lists each reason of a referral with its code, and does not point elsewhere for them', () => {
    render(<OutcomeBanner outcome="REFERRED" score={612} grade="C" reasons={JOEL_REASONS} />);

    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByRole('heading', { name: 'Referred for review' })).toBeVisible();
    const items = within(banner).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Thin credit bureau file: 1 trade line.');
    expect(items[0]).toHaveTextContent('REF_THIN_FILE');
    expect(items[1]).toHaveTextContent('Score 612 is in the referral band (600–699).');
    expect(items[1]).toHaveTextContent('REF_SCORE_BAND');
    expect(banner).not.toHaveTextContent('See the reasons below');
  });

  it('lists the reason of an auto-decline', () => {
    const reasons = [{ code: 'KO_SANCTIONS', text: 'Possible match on the simulated sanctions list.' }] as const;
    render(<OutcomeBanner outcome="AUTO_DECLINED" score={null} grade={null} reasons={reasons} />);

    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByRole('heading', { name: 'Auto-declined' })).toBeVisible();
    expect(within(banner).getByText('Possible match on the simulated sanctions list.')).toBeVisible();
    expect(within(banner).getByText('KO_SANCTIONS')).toBeVisible();
    expect(banner).not.toHaveTextContent('See the reasons below');
  });

  it('shows no reasons list for an approval, with the score line', () => {
    render(<OutcomeBanner outcome="AUTO_APPROVED" score={742} grade="A" reasons={[]} />);

    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByRole('heading', { name: 'Auto-approved' })).toBeVisible();
    expect(within(banner).queryByRole('list')).not.toBeInTheDocument();
    expect(within(banner).getByText('Score 742, grade A')).toBeVisible();
  });

  it('does not list reasons passed to an approval', () => {
    render(<OutcomeBanner outcome="AUTO_APPROVED" score={742} grade="A" reasons={JOEL_REASONS} />);

    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});

describe('OutcomeBanner label', () => {
  it('labels the banner "Automated decision" outside the heading, which stays the outcome alone', () => {
    render(<OutcomeBanner outcome="REFERRED" score={612} grade="C" reasons={JOEL_REASONS} />);

    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    const label = within(banner).getByText('Automated decision');
    expect(label.tagName).toBe('P');
    const heading = within(banner).getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent(/^Referred for review$/);
    expect(heading).not.toContainElement(label);
    expect(within(banner).getByText('Score 612, grade C')).toBeVisible();
    expect(within(banner).getByText('Decided using simulated bureau and screening results.')).toBeVisible();
  });

  it('keeps exactly one region named "Decision outcome"', () => {
    render(<OutcomeBanner outcome="REFERRED" score={612} grade="C" reasons={JOEL_REASONS} />);

    expect(screen.getAllByRole('region', { name: 'Decision outcome' })).toHaveLength(1);
  });
});
