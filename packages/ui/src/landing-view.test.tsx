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
    available: overrides.available ?? [],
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

describe('LandingView (loan-applications: Landing page leads to the cases)', () => {
  const CASE_LIST = { key: 'case-list', label: 'Case list', href: '/cases' };
  const NEW_APPLICATION = { key: 'new-application', label: 'New application', href: '/applications/new' };

  it('renders each available feature as a working link with its label and href', () => {
    render(<LandingView home={home({ available: [CASE_LIST, NEW_APPLICATION] })} signOutAction={vi.fn()} />);

    expect(screen.getByRole('link', { name: 'Case list' })).toHaveAttribute('href', '/cases');
    expect(screen.getByRole('link', { name: 'New application' })).toHaveAttribute('href', '/applications/new');
  });

  it('shows only "Case list" for a role the server gave only that link', () => {
    render(<LandingView home={home({ role: 'approver', available: [CASE_LIST] })} signOutAction={vi.fn()} />);

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
  });

  it('keeps the "Not in this release" list for upcoming features beside the available links', () => {
    render(<LandingView home={home({ available: [CASE_LIST] })} signOutAction={vi.fn()} />);

    const upcoming = screen.getByRole('list', { name: 'Planned features' });
    expect(within(upcoming).getAllByRole('listitem')).toHaveLength(UPCOMING.length);
    expect(within(upcoming).queryAllByRole('link')).toHaveLength(0);
    expect(within(upcoming).getAllByText('Not in this release')).toHaveLength(UPCOMING.length);
  });

  it('shows no "Available now" section when nothing is available', () => {
    render(<LandingView home={home({ available: [] })} signOutAction={vi.fn()} />);

    expect(screen.queryByText('Available now')).not.toBeInTheDocument();
  });

  it.each(['https://evil.test/cases', '//evil.test/cases', 'javascript:alert(1)', 'cases'])(
    'does not link to "%s", which is not a path inside this console',
    (href) => {
      render(<LandingView home={home({ available: [{ key: 'x', label: 'Case list', href }] })} signOutAction={vi.fn()} />);

      expect(screen.queryAllByRole('link')).toHaveLength(0);
    },
  );
});

describe('LandingView (role-access: Not-yet-built features are labelled)', () => {
  it('labels every upcoming feature "Not in this release", with no ticket key anywhere on the page', () => {
    const { container } = render(<LandingView home={home()} signOutAction={vi.fn()} />);

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(UPCOMING.length);
    for (const [index, feature] of UPCOMING.entries()) {
      expect(items[index]).toHaveTextContent(`${feature.label} · Not in this release`);
    }
    expect(container.textContent).not.toMatch(/AIM-\d/);
  });

  it('renders no link anywhere on the page when nothing is available, so no upcoming feature has a working link', () => {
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

  it('shows no planned-features section when nothing is planned (role-access: Nothing planned)', () => {
    render(<LandingView home={home({ upcoming: [] })} signOutAction={vi.fn()} />);

    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByText('Planned features')).not.toBeInTheDocument();
    expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing is planned/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('shows the "Planned features" card when something is planned', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    expect(screen.getByText('Planned features')).toBeVisible();
  });

  it('labels the prototype as simulated, in the present tense', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    expect(screen.getByText(/disbursement services are simulated; nothing here connects to a real provider/)).toBeVisible();
    expect(screen.queryByText(/will be simulated/)).not.toBeInTheDocument();
  });

  it('states the simulated services in the present tense (role-access: Simulated services are stated)', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    expect(
      screen.getByText(
        'The credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated; nothing here connects to a real provider.',
      ),
    ).toBeVisible();
    expect(screen.queryByText(/will be simulated/)).not.toBeInTheDocument();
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

describe('LandingView slots (admin console: a warning first, a section last, both inside main)', () => {
  it('shows the notice at the top of the main landmark, before the page heading', () => {
    render(
      <LandingView home={home()} signOutAction={vi.fn()} notice={<p>Something needs a look</p>}>
        <section aria-label="Extra section">More</section>
      </LandingView>,
    );

    const main = screen.getByRole('main');
    const notice = within(main).getByText('Something needs a look');
    const heading = within(main).getByRole('heading', { level: 1 });
    expect(notice.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(main.firstElementChild).toBe(notice);
  });

  it('shows the children inside the main landmark, after the built-in content', () => {
    render(
      <LandingView home={home()} signOutAction={vi.fn()}>
        <section aria-label="Extra section">More</section>
      </LandingView>,
    );

    const main = screen.getByRole('main');
    const extra = within(main).getByRole('region', { name: 'Extra section' });
    expect(main.lastElementChild).toBe(extra);
  });

  it('renders as before when no slot is given', () => {
    render(<LandingView home={home()} signOutAction={vi.fn()} />);

    const main = screen.getByRole('main');
    expect(main.firstElementChild?.tagName).toBe('HEADER');
    expect(main.lastElementChild?.tagName).toBe('P');
  });
});
