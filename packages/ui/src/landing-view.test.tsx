import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LandingView } from './components/landing-view';

const UPCOMING = [
  { key: 'case-list', label: 'Case list', item: 'AIM-2' },
  { key: 'approvals', label: 'Approvals', item: 'AIM-3' },
  { key: 'booking', label: 'Booking', item: 'AIM-4' },
];

function home(overrides: Partial<ConsoleHome> & { name?: string; role?: ConsoleHome['user']['role'] } = {}): ConsoleHome {
  return {
    user: { id: 'u-1', displayName: overrides.name ?? 'Paolo Tan', role: overrides.role ?? 'loan_officer' },
    console: overrides.console ?? 'backoffice',
    upcoming: overrides.upcoming ?? UPCOMING,
  };
}

describe('LandingView (role-access: Loan officer lands on the staff console)', () => {
  it('shows "Paolo Tan", "Loan officer" and a "Sign out" control', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Staff console' })).toBeVisible();
    expect(screen.getByText('Paolo Tan')).toBeVisible();
    expect(screen.getByText('Loan officer')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it.each([
    ['approver', 'Approver'],
    ['loan_operations', 'Loan operations'],
    ['loan_operations_supervisor', 'Loan operations supervisor'],
  ] as const)('shows the label "%s" as "%s", never the stored value', (role, label) => {
    render(<LandingView home={home({ role })} signOutAction={vi.fn()} />);

    expect(screen.getByText(label, { exact: true })).toBeVisible();
    expect(screen.queryByText(role)).not.toBeInTheDocument();
  });
});

describe('LandingView (role-access: Tenant administrator lands on the admin console)', () => {
  it('shows "Leo Santiago", "Tenant administrator" and the admin console title', () => {
    render(<LandingView home={home({ name: 'Leo Santiago', role: 'tenant_admin', console: 'admin' })} signOutAction={vi.fn()} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Admin console' })).toBeVisible();
    expect(screen.getByText('Leo Santiago')).toBeVisible();
    expect(screen.getByText('Tenant administrator')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });
});

describe('LandingView (role-access: Not-yet-built features are labelled)', () => {
  it('labels every upcoming feature "Not built yet"', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(UPCOMING.length);
    for (const [index, feature] of UPCOMING.entries()) {
      expect(within(items[index] as HTMLElement).getByText(feature.label)).toBeVisible();
      expect(within(items[index] as HTMLElement).getByText('Not built yet')).toBeVisible();
      expect(within(items[index] as HTMLElement).getByText(feature.item)).toBeVisible();
    }
  });

  it('renders no link anywhere on the page, so no upcoming feature has a working link', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(document.querySelectorAll('a, [href]')).toHaveLength(0);
  });

  it('still shows no link when a feature label looks like a URL or markup', () => {
    const upcoming = [{ key: 'x', label: '<a href="https://evil.test">Case list</a> https://evil.test', item: 'AIM-2' }];
    render(<LandingView home={home({ upcoming })} signOutAction={vi.fn()} />);

    expect(document.querySelectorAll('a, [href]')).toHaveLength(0);
    expect(screen.getByText(/evil\.test/, { selector: 'span' })).toBeVisible();
  });

  it('shows no upcoming rows and no crash when the list is empty', () => {
    render(<LandingView home={home({ upcoming: [] })} signOutAction={vi.fn()} />);

    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('labels the prototype as simulated', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    expect(screen.getByText(/will be simulated/)).toBeVisible();
  });
});

describe('LandingView sign out', () => {
  it('runs the sign-out action when "Sign out" is chosen', async () => {
    const signOutAction = vi.fn().mockResolvedValue(undefined);
    render(<LandingView home={home()} signOutAction={signOutAction} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));

    expect(signOutAction).toHaveBeenCalledTimes(1);
  });

  it('renders a display name that contains markup as text, not as elements', () => {
    render(<LandingView home={home({ name: '<img src=x onerror=alert(1)> Paolo' })} signOutAction={vi.fn()} />);

    expect(screen.getByText('<img src=x onerror=alert(1)> Paolo')).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
  });
});
