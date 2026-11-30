import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ErrorView } from './components/error-view';

describe('ErrorView (role-access: Unexpected error on a console page)', () => {
  it('shows the API message, the request id labelled "Request id" and a "Try again" control', () => {
    render(<ErrorView detail="Something went wrong. Try again shortly." requestId="req-abc-123" />);

    expect(screen.getByRole('alert').textContent).toBe('Something went wrong. Try again shortly.');
    expect(screen.getByText(/Request id/)).toBeVisible();
    expect(screen.getByText('req-abc-123')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try again' })).toBeVisible();
  });

  it('has exactly one heading, an h1', () => {
    render(<ErrorView detail="x" requestId="r-1" />);

    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
  });

  it('shows no "Request id" when the API gave none', () => {
    render(<ErrorView detail="The service is not reachable. Try again shortly." />);

    expect(screen.queryByText(/Request id/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toBeVisible();
  });

  it('shows no "Request id" line for an empty request id', () => {
    render(<ErrorView detail="x" requestId="" />);

    expect(screen.queryByText(/Request id/)).not.toBeInTheDocument();
  });

  it('shows none of a console landing page: no name, no upcoming list, no "Sign out"', () => {
    render(<ErrorView detail="x" requestId="r-1" />);

    expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('"Try again" reloads the landing page by default', () => {
    render(<ErrorView detail="x" />);

    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/');
  });

  it('"Try again" goes to the given address when one is passed', () => {
    render(<ErrorView detail="x" retryHref="/somewhere" />);

    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/somewhere');
  });

  it('"Try again" is a button that calls the handler once when an error boundary passes one', async () => {
    const onRetry = vi.fn();
    render(<ErrorView detail="x" onRetry={onRetry} />);

    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders an API message and request id that contain markup as text', () => {
    render(<ErrorView detail="<script>alert(1)</script>" requestId="<img src=x onerror=alert(1)>" />);

    expect(screen.getByRole('alert')).toHaveTextContent('<script>alert(1)</script>');
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
    expect(document.querySelector('script, img')).toBeNull();
  });

  it('shows the given title and a link to the given way out instead of "Try again"', () => {
    render(<ErrorView title="Case not found" detail="No such case." action={{ href: '/cases', label: 'Back to cases' }} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Case not found' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('keeps "Something went wrong" and the retry link when no title or action is given', () => {
    render(<ErrorView detail="x" retryHref="/cases/1" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/cases/1');
  });
});

describe('console-ux: Back links show an arrow (error view)', () => {
  it('shows the arrow on the "Back to" links only, never on "Try again"', () => {
    render(<ErrorView detail="x" retryHref="/r" secondaryAction={{ href: '/cases', label: 'Back to cases' }} />);
    const back = screen.getByRole('link', { name: 'Back to cases' });
    expect(back.querySelector('span[aria-hidden="true"]')?.textContent).toBe('←');
    expect(screen.getByRole('link', { name: 'Try again' }).querySelector('span[aria-hidden="true"]')).toBeNull();
  });
});
