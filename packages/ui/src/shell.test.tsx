import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Shell, type ShellProps } from './components/shell';

const STAFF_LINKS = [
  { label: 'Case list', href: '/cases', current: true },
  { label: 'New application', href: '/applications/new' },
];

function renderShell(overrides: Partial<ShellProps> = {}) {
  return render(
    <Shell
      consoleName="Staff console"
      links={STAFF_LINKS}
      user={{ name: 'Paolo Tan', role: 'Loan officer' }}
      signOut={vi.fn()}
      {...overrides}
    >
      <main>
        <h1>Cases</h1>
      </main>
    </Shell>,
  );
}

describe('Shell: Signed-in pages sit in a shell', () => {
  it('shows the console name, navigation, name, role and Sign out beside the page (side panel at md)', () => {
    renderShell();
    const panel = screen.getByRole('complementary');

    expect(panel).toHaveClass('md:w-[248px]');
    expect(within(panel).getByText('WhiteBank')).toBeVisible();
    expect(within(panel).getByText('Staff console')).toBeVisible();
    expect(within(panel).getByRole('navigation', { name: 'Main' })).toBeVisible();
    expect(within(panel).getByText('Paolo Tan')).toBeVisible();
    expect(within(panel).getByText('Loan officer')).toBeVisible();
    expect(within(panel).getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Cases' })).toBeVisible();
  });

  it('has its own shell for the admin console', () => {
    renderShell({
      consoleName: 'Admin console',
      links: [{ label: 'Simulated services', href: '/', current: true }],
      user: { name: 'Leo Santiago', role: 'Tenant administrator' },
    });

    expect(screen.getByText('Admin console')).toBeVisible();
    expect(screen.getByText('Leo Santiago')).toBeVisible();
    expect(screen.getByText('Tenant administrator')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('submits the sign-out action only after the dialog is confirmed', async () => {
    const signOut = vi.fn();
    renderShell({ signOut });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out' }));

    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('adds no main region of its own (the page keeps its single main) and no alert', () => {
    const { container } = renderShell();

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('Shell: Navigation shows only what the role may open', () => {
  it('lists the given links and marks the current page', () => {
    renderShell();
    const nav = screen.getByRole('navigation', { name: 'Main' });

    expect(within(nav).getByRole('link', { name: 'Case list' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'New application' })).not.toHaveAttribute('aria-current');
  });

  it('lists no New application link when the role is not given it', () => {
    renderShell({ links: [{ label: 'Case list', href: '/cases', current: true }] });

    expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
  });

  it('marks Simulated services as current for the administrator', () => {
    renderShell({ consoleName: 'Admin console', links: [{ label: 'Simulated services', href: '/', current: true }] });

    expect(screen.getByRole('link', { name: 'Simulated services' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('Shell: The phone layout is a top bar with a menu', () => {
  it('shows a Menu button that reports closed, with the menu hidden below md', () => {
    renderShell();
    const button = screen.getByRole('button', { name: 'Menu' });
    const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveClass('md:hidden');
    expect(panel).toHaveClass('hidden', 'md:flex');
  });

  it('opens the navigation, name, role and Sign out and reports open', async () => {
    renderShell();
    const button = screen.getByRole('button', { name: 'Menu' });

    await userEvent.click(button);

    const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toHaveClass('flex');
    expect(panel).not.toHaveClass('hidden');
    expect(panel).toContainElement(screen.getByRole('navigation', { name: 'Main' }));
    expect(panel).toContainElement(screen.getByText('Paolo Tan'));
    expect(panel).toContainElement(screen.getByText('Loan officer'));
    expect(panel).toContainElement(screen.getByRole('button', { name: 'Sign out' }));
  });

  it('closes on Escape and puts focus on the Menu button', async () => {
    renderShell();
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);
    screen.getByRole('link', { name: 'Case list' }).focus();

    await userEvent.keyboard('{Escape}');

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('closes when the address changes (the layout persists across client-side navigation)', async () => {
    const view = renderShell({ pathname: '/cases' });
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');

    view.rerender(
      <Shell consoleName="Staff console" links={STAFF_LINKS} user={{ name: 'Paolo Tan', role: 'Loan officer' }} signOut={vi.fn()} pathname="/cases/1">
        <main />
      </Shell>,
    );

    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('ignores Escape pressed outside the menu (for example in a dialog elsewhere on the page)', async () => {
    render(
      <>
        <Shell consoleName="Staff console" links={STAFF_LINKS} user={{ name: 'Paolo Tan', role: 'Loan officer' }} signOut={vi.fn()}>
          <main>
            <button type="button">Elsewhere</button>
          </main>
        </Shell>
      </>,
    );
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    elsewhere.focus();

    await userEvent.keyboard('{Escape}');

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(elsewhere).toHaveFocus();
  });

  it('shows a display name that contains markup as text', () => {
    const { container } = renderShell({ user: { name: '<img src=x onerror=alert(1)>', role: 'Loan officer' } });

    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
    expect(container.querySelector('img')).toBeNull();
  });

  it('closes when a link is chosen', async () => {
    renderShell();
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);

    await userEvent.click(screen.getByRole('link', { name: 'Case list' }));

    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps every shell element within the width (no horizontal scroll at 360 px)', () => {
    const { container } = renderShell({ user: { name: 'A very long display name that must wrap rather than push the page', role: 'Loan officer' } });

    expect(container.querySelector('[data-shell-content]')).toHaveClass('min-w-0');
    expect(screen.getByText(/A very long display name/)).toHaveClass('break-words', 'min-w-0');
  });

  it('keeps 44 px tap targets on the menu button, links and Sign out', () => {
    renderShell();

    expect(screen.getByRole('button', { name: 'Menu' })).toHaveClass('min-h-touch');
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveClass('min-h-touch');
    expect(screen.getByRole('link', { name: 'Case list' })).toHaveClass('min-h-12', 'md:min-h-touch');
  });
});

describe('Shell: The shell labels what is simulated and what is not built', () => {
  it('shows "Prototype: services are simulated" exactly once', () => {
    renderShell();

    expect(screen.getAllByText('Prototype: services are simulated')).toHaveLength(1);
  });

  it('keeps the label once with the menu open', async () => {
    renderShell();
    await userEvent.click(screen.getByRole('button', { name: 'Menu' }));

    expect(screen.getAllByText('Prototype: services are simulated')).toHaveLength(1);
  });

  it('lists the three items under "Not in this release" as text, with no link, tag or ticket key', () => {
    const { container } = renderShell();
    const group = screen.getByRole('region', { name: 'Not in this release' });
    const items = within(group).getAllByRole('listitem');

    expect(items.map((item) => item.textContent)).toEqual([
      'Customer site',
      'Real credit bureau and KYC/AML',
      'Real core banking and payouts',
    ]);
    expect(within(group).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getAllByText('Not in this release')).toHaveLength(1);
    expect(container.textContent).not.toMatch(/AIM-\d+/);
  });

  it('omits the group when no items are given', () => {
    renderShell({ itemsNotInRelease: [] });

    expect(screen.queryByText('Not in this release')).not.toBeInTheDocument();
  });
});

describe('Shell: Sign out asks for confirmation', () => {
  it('opens a dialog with Cancel focused and calls nothing', async () => {
    const signOut = vi.fn();
    renderShell({ signOut });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    const dialog = screen.getByRole('dialog', { name: 'Sign out?' });
    expect(within(dialog).getByText('You will need to sign in again to use the console.')).toBeVisible();
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Cancel', 'Sign out']);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('keeps the session on Cancel and returns focus to Sign out', async () => {
    const signOut = vi.fn();
    renderShell({ signOut });
    const trigger = screen.getByRole('button', { name: 'Sign out' });
    await userEvent.click(trigger);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus();
  });

  it('keeps the session on Escape, closes only the dialog and leaves the phone menu open', async () => {
    const signOut = vi.fn();
    renderShell({ signOut });
    const menu = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(menu);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    // A browser turns Esc in a modal dialog into a cancelable "cancel" event on the dialog.
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);

    expect(cancel.defaultPrevented).toBe(true);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus();
  });

  it('signs out on confirm', async () => {
    const signOut = vi.fn();
    renderShell({ signOut });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out' }));

    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('opens the same single dialog from the phone menu, with 44 px buttons', async () => {
    renderShell();
    await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    const dialog = screen.getByRole('dialog');
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveClass('min-h-touch');
    expect(within(dialog).getByRole('button', { name: 'Sign out' })).toHaveClass('min-h-touch');
  });
});
