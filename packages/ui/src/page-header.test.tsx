import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PageHeader } from './components/page-header';

afterEach(cleanup);

// console-shell "Every page opens with the same header".
describe('PageHeader', () => {
  it('shows the context line, the level-one heading and the one action', () => {
    render(<PageHeader contextLine="Loan officer · Paolo Tan" title="Cases" action={<a href="/applications/new">New application</a>} />);

    expect(screen.getByText('Loan officer · Paolo Tan')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'New application' })).toBeInTheDocument();
  });

  it('shows no action when none is given', () => {
    render(<PageHeader contextLine="Approver · Rina Aquino" title="Cases" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('is a header whose row wraps at phone width', () => {
    const { container } = render(<PageHeader contextLine="Loan officer · Paolo Tan" title="Cases" />);

    expect(container.querySelector('header')).not.toBeNull();
    expect(container.querySelector('.flex-wrap')).not.toBeNull();
  });

  it('draws a way back above the context line', () => {
    render(<PageHeader contextLine="x" title="Case" back={<button type="button">Back to cases</button>} />);

    expect(screen.getByRole('button', { name: 'Back to cases' })).toBeInTheDocument();
  });

  it('makes the heading focusable by script, and not a tab stop, only when it has an id', () => {
    const { rerender } = render(<PageHeader contextLine="x" title="Cases" />);
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveAttribute('tabindex');

    rerender(<PageHeader contextLine="x" title="Cases" titleId="cases-heading" />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveAttribute('id', 'cases-heading');
    expect(heading).toHaveAttribute('tabindex', '-1');
  });
});
