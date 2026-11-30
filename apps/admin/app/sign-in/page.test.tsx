import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('./actions', () => ({ signInAction: vi.fn() }));

import SignInPage from './page';

async function renderPage(reason?: string | string[], extra: Record<string, string> = {}) {
  const searchParams = Promise.resolve({ ...extra, ...(reason === undefined ? {} : { reason }) });
  render(await SignInPage({ searchParams }));
}

describe('Admin console sign-in page', () => {
  it('shows the Admin console sign-in form with no message by default', async () => {
    await renderPage();

    expect(screen.getByRole('form', { name: 'Admin console sign-in' })).toBeVisible();
    expect(screen.getByLabelText('Email')).toBeVisible();
    expect(screen.getByLabelText('Password')).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('greets with the admin account subtitle, not the staff one', async () => {
    await renderPage();

    expect(screen.getByText('Sign in with your WhiteBank admin account.')).toBeVisible();
    expect(screen.queryByText(/staff account/)).not.toBeInTheDocument();
  });

  it('shows "Your session expired. Sign in again." for reason=expired (staff-sign-in: Console asks the user to sign in again)', async () => {
    await renderPage('expired');

    expect(screen.getByRole('status')).toHaveTextContent('Your session expired. Sign in again.');
  });

  it('shows "Your session ended. Sign in again." for reason=ended (role-access: Console says the session ended)', async () => {
    await renderPage('ended');

    expect(screen.getByRole('status')).toHaveTextContent('Your session ended. Sign in again.');
  });

  it.each([
    ['an unknown word', 'anything-else'],
    ['markup', '<script>alert(1)</script>'],
    ['an image with a handler', '<img src=x onerror=alert(1)>'],
    ['an inherited object key', 'constructor'],
    ['the prototype key', '__proto__'],
    ['hasOwnProperty', 'hasOwnProperty'],
    ['different letter case', 'EXPIRED'],
    ['an empty string', ''],
    ['readable text pretending to be a message', 'Your session expired. Sign in again.'],
    ['a repeated parameter', ['expired', 'ended']],
  ])('renders no message for %s', async (_name, reason) => {
    await renderPage(reason);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(/session/i)).not.toBeInTheDocument();
  });

  it('never renders text from the query string, whatever the parameter', async () => {
    const hostile = 'HACKED-<b>bold</b>-MESSAGE';
    await renderPage('<script>' + hostile, { message: hostile, error: hostile, detail: hostile, notice: hostile });

    expect(document.body.textContent).not.toContain('HACKED');
    expect(document.body.innerHTML).not.toContain('HACKED');
    expect(document.querySelector('script, b')).toBeNull();
  });

  it('offers no link to the other console or elsewhere', async () => {
    await renderPage('ended');

    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});
