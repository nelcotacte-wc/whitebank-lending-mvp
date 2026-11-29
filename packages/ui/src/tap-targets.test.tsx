import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ErrorView } from './components/error-view';
import { NotAllowedView } from './components/not-allowed-view';
import { LandingView } from './components/landing-view';

// console-ux "Tap targets at phone width" and "Error pages offer a way back", at the class level: the shared views'
// way-back and retry controls keep the 44 px minimum height, whatever label or address they are given.

afterEach(cleanup);

describe('The way back on the not-allowed view', () => {
  it.each([
    [{}, 'Back to sign-in', '/sign-in'],
    [{ signInHref: '/login' }, 'Back to sign-in', '/login'],
    [{ backHref: '/cases', backLabel: 'Back to cases' }, 'Back to cases', '/cases'],
    [{ signInHref: '/login', backHref: '/cases', backLabel: 'Back to cases' }, 'Back to cases', '/cases'],
  ])('is a single link with a 44 px minimum height for props %j', (props, name, href) => {
    render(<NotAllowedView detail="Your role cannot open this." {...props} />);

    const link = screen.getByRole('link', { name });
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveClass('min-h-touch');
  });

  it('never shows "Back to sign-in" beside a custom way back', () => {
    render(<NotAllowedView detail="Not allowed." backHref="/cases" backLabel="Back to cases" />);

    expect(screen.queryByText('Back to sign-in')).not.toBeInTheDocument();
  });
});

describe('The retry on the error view', () => {
  it('is a link with a 44 px minimum height when it reloads an address', () => {
    render(<ErrorView detail="The service is not reachable." retryHref="/cases/abc" />);

    expect(screen.getByRole('link', { name: 'Try again' })).toHaveClass('min-h-touch');
  });

  it('is a button with a 44 px minimum height when an error boundary retries', () => {
    render(<ErrorView detail="The service is not reachable." onRetry={() => undefined} />);

    expect(screen.getByRole('button', { name: 'Try again' })).toHaveClass('min-h-touch');
  });

  it('always says "Something went wrong" and never "Case not found", whatever the detail says', () => {
    render(<ErrorView detail="Case not found." retryHref="/cases/abc" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong' })).toBeVisible();
  });
});

describe('Links on the landing page', () => {
  it('keep a 44 px minimum height for every available link', () => {
    render(
      <LandingView
        home={{
          user: { id: 'u-1', displayName: 'Paolo Tan', role: 'loan_officer' },
          console: 'backoffice',
          available: [
            { key: 'case-list', label: 'Case list', href: '/cases' },
            { key: 'new-application', label: 'New application', href: '/applications/new' },
          ],
          upcoming: [],
        }}
        signOutAction={() => Promise.resolve()}
      />,
    );

    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveClass('min-h-touch');
    }
  });
});
