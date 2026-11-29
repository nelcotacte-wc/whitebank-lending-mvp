import type { ConsoleHome } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LandingView } from './components/landing-view';

// role-access "Each role lands on a console page that shows who is signed in": ticket keys, empty and full planned
// lists on both consoles, the simulated-services sentence, and phone-width classes. Gaps beyond landing-view.test.tsx.

afterEach(cleanup);

const CONSOLES = [
  ['backoffice', 'loan_officer', 'Paolo Tan', 'Staff console'],
  ['admin', 'tenant_admin', 'Leo Santiago', 'Admin console'],
] as const;

const TICKETS = [
  { key: 'case-list', label: 'Case list', item: 'AIM-2' },
  { key: 'approvals', label: 'Approvals', item: 'AIM-3' },
  { key: 'booking', label: 'Booking', item: 'AIM-4' },
  { key: 'aim-9-audit', label: 'Audit trail', item: 'aim-9' },
  { key: 'reports', label: 'Reports', item: 'AIM-10 part 2' },
];

function home(console: 'backoffice' | 'admin', role: 'loan_officer' | 'tenant_admin', name: string, overrides: Partial<ConsoleHome> = {}): ConsoleHome {
  return { user: { id: 'u-1', displayName: name, role }, console, available: [], upcoming: TICKETS, ...overrides };
}

describe.each(CONSOLES)('The %s landing page', (console, role, name, title) => {
  it('shows no ticket key anywhere in its markup, text or attributes, however the API spells it', () => {
    const { container } = render(<LandingView home={home(console, role, name)} signOutAction={vi.fn()} />);

    expect(container.innerHTML).not.toMatch(/aim-\d/i);
    expect(container.textContent).not.toMatch(/AIM|ticket/i);
  });

  it('shows each planned feature once with its label and "Not in this release", and no working link', () => {
    render(<LandingView home={home(console, role, name)} signOutAction={vi.fn()} />);

    const list = screen.getByRole('list', { name: 'Planned features' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(TICKETS.length);
    for (const [index, feature] of TICKETS.entries()) {
      expect(items[index]).toHaveTextContent(`${feature.label} · Not in this release`);
    }
    expect(within(list).queryAllByRole('link')).toHaveLength(0);
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(list.querySelectorAll('[tabindex], [href], [onclick]')).toHaveLength(0);
  });

  it('shows no planned-features section, heading, description or empty list when nothing is planned', () => {
    const { container } = render(<LandingView home={home(console, role, name, { upcoming: [] })} signOutAction={vi.fn()} />);

    expect(screen.queryByText('Planned features')).not.toBeInTheDocument();
    expect(screen.queryByText(/planned/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Not in this release/)).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/aim-\d/i);
  });

  it('still shows the name, role label, title and Sign out when nothing is planned and nothing is available', () => {
    render(<LandingView home={home(console, role, name, { upcoming: [] })} signOutAction={vi.fn()} />);

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible();
    expect(screen.getByText(name)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('states the five simulated services once, in the present tense, with and without planned features', () => {
    const sentence =
      'The credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated; nothing here connects to a real provider.';
    for (const upcoming of [TICKETS, []]) {
      const view = render(<LandingView home={home(console, role, name, { upcoming })} signOutAction={vi.fn()} />);

      expect(screen.getAllByText(sentence)).toHaveLength(1);
      expect(view.container.textContent).not.toMatch(/will be|going to be|not yet simulated|future/i);
      view.unmount();
    }
  });

  it('wraps a very long display name instead of widening the page, and stacks the sign-out control on a phone', () => {
    const long = 'Z'.repeat(200);
    const { container } = render(<LandingView home={home(console, role, long)} signOutAction={vi.fn()} />);

    const nameLine = screen.getByText(long).closest('p');
    expect(nameLine).toHaveClass('break-words');
    expect(nameLine?.parentElement).toHaveClass('min-w-0');
    expect(container.querySelector('header')).toHaveClass('flex-col');
    expect(container.innerHTML).not.toMatch(/[ "](w-\[|min-w-\[|min-w-[1-9])/);
  });

  it('keeps the page free of fixed pixel widths so 360 px needs no horizontal scrolling', () => {
    const { container } = render(<LandingView home={home(console, role, name)} signOutAction={vi.fn()} />);

    expect(container.innerHTML).not.toMatch(/\bw-\[\d+px\]|\bmin-w-\[\d+px\]|\bwidth:\s*\d+px/);
  });
});
