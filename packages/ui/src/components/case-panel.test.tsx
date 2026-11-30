import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CasePanel } from './case-panel';

afterEach(cleanup);

describe('CasePanel', () => {
  it('is a region named by its focusable heading', () => {
    render(
      <CasePanel id="offer-heading" title="Offer">
        <p>Body</p>
      </CasePanel>,
    );
    const heading = screen.getByRole('heading', { name: 'Offer' });
    expect(heading).toHaveAttribute('id', 'offer-heading');
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('region', { name: 'Offer' })).toHaveTextContent('Body');
  });

  it('shows the eyebrow, the pill and the Simulated note only when given', () => {
    const { rerender } = render(<CasePanel id="p" title="Plain" />);
    expect(screen.queryByText('Simulated')).toBeNull();
    rerender(<CasePanel id="p" title="Full" eyebrow="Next step · Approver" pill={<span>Waiting</span>} simulated="Core banking is simulated." />);
    expect(screen.getByText('Next step · Approver')).toBeVisible();
    expect(screen.getByText('Waiting')).toBeVisible();
    expect(screen.getByText('Simulated')).toBeVisible();
    expect(screen.getByText('Core banking is simulated.')).toBeVisible();
  });
});
