import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NotAllowedView } from './components/not-allowed-view';
import { RoleLabel } from './components/role-label';

const DETAIL = 'Your role (Loan officer) cannot use this. Sign in with an account that has access.';

describe('NotAllowedView (role-access: Page whose data the API refuses)', () => {
  it('names the user role through the API message', () => {
    render(<NotAllowedView detail={DETAIL} />);

    expect(screen.getByRole('heading', { level: 1, name: 'You are not allowed to open this page' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Loan officer');
  });

  it('offers "Back to sign-in" as a link to /sign-in by default', () => {
    render(<NotAllowedView detail={DETAIL} />);

    expect(screen.getByRole('link', { name: 'Back to sign-in' })).toHaveAttribute('href', '/sign-in');
  });

  it('goes back to the given sign-in address when one is passed', () => {
    render(<NotAllowedView detail={DETAIL} signInHref="/elsewhere" />);

    expect(screen.getByRole('link', { name: 'Back to sign-in' })).toHaveAttribute('href', '/elsewhere');
  });

  it('offers the given way back, with its label, instead of "Back to sign-in"', () => {
    render(<NotAllowedView detail={DETAIL} backHref="/cases" backLabel="Back to cases" />);

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByRole('link', { name: 'Back to sign-in' })).not.toBeInTheDocument();
  });

  it('shows no landing data: no user name, no upcoming list, no sign-out control', () => {
    render(<NotAllowedView detail={DETAIL} />);

    expect(screen.queryByText('Paolo Tan')).not.toBeInTheDocument();
    expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('has exactly one link, the way back', () => {
    render(<NotAllowedView detail={DETAIL} />);

    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('renders an API message that contains markup as text', () => {
    render(<NotAllowedView detail={'<script>alert(1)</script>'} />);

    expect(screen.getByRole('alert')).toHaveTextContent('<script>alert(1)</script>');
    expect(document.querySelector('script')).toBeNull();
  });
});

describe('RoleLabel', () => {
  it.each([
    ['loan_officer', 'Loan officer'],
    ['approver', 'Approver'],
    ['loan_operations', 'Loan operations'],
    ['loan_operations_supervisor', 'Loan operations supervisor'],
    ['tenant_admin', 'Tenant administrator'],
  ] as const)('shows %s as "%s"', (role, label) => {
    render(<RoleLabel role={role} />);

    expect(screen.getByText(label)).toBeVisible();
    expect(screen.queryByText(role)).not.toBeInTheDocument();
  });
});

describe('console-ux: Back links show an arrow (not allowed)', () => {
  it('shows an aria-hidden arrow before "Back to sign-in" without changing its name', () => {
    render(<NotAllowedView detail="Your role cannot open this page." />);
    const link = screen.getByRole('link', { name: 'Back to sign-in' });
    expect(link.querySelector('span[aria-hidden="true"]')?.textContent).toBe('←');
  });
});
