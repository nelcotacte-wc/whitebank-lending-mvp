import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NotFoundView } from './not-found-view';

describe('console-shell: an unknown address', () => {
  it('shows "Page not found" with one way forward to the cases', () => {
    render(<NotFoundView />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to cases' }).getAttribute('href')).toBe('/cases');
    expect(screen.queryByRole('link', { name: /try again/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull();
  });

  it('takes the administrator wording and target', () => {
    render(<NotFoundView actionLabel="Back to simulated services" actionHref="/services" text="There is no page at this address." />);
    expect(screen.getByRole('link', { name: 'Back to simulated services' }).getAttribute('href')).toBe('/services');
    expect(screen.getByText('There is no page at this address.')).toBeTruthy();
  });

  it('is not an alert and shows no request id', () => {
    render(<NotFoundView />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/request id/i)).toBeNull();
  });
});

describe('console-ux: Back links show an arrow (not found)', () => {
  it('shows an aria-hidden arrow before "Back to cases" without changing its name', () => {
    render(<NotFoundView />);
    const link = screen.getByRole('link', { name: 'Back to cases' });
    const arrow = link.querySelector('span[aria-hidden="true"]');
    expect(arrow?.textContent).toBe('←');
  });
});
