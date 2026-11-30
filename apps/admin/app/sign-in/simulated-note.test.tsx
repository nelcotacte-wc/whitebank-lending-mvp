import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('./actions', () => ({ signInAction: vi.fn() }));

import SignInPage from './page';

const SENTENCE =
  'The credit bureau, KYC/AML, core banking, e-signature and disbursement services are simulated. Nothing connects to a real provider.';

async function renderPage(reason?: string) {
  render(await SignInPage({ searchParams: Promise.resolve(reason === undefined ? {} : { reason }) }));
}

function expectNoteOutsideAnnouncements(): void {
  const note = screen.getByText(SENTENCE);
  expect(note).toBeVisible();
  expect(note.closest('[role="alert"], [role="status"]')).toBeNull();
}

describe('simulated-service-modes: the admin sign-in page says the services are simulated', () => {
  it('shows the sentence, outside any alert or status, with no session notice', async () => {
    await renderPage();

    expectNoteOutsideAnnouncements();
  });

  it('shows the sentence, outside any alert or status, next to a session-ended notice', async () => {
    await renderPage('expired');

    expect(screen.getByRole('status')).toHaveTextContent('Your session expired. Sign in again.');
    expect(screen.getByRole('status')).not.toHaveTextContent('simulated');
    expectNoteOutsideAnnouncements();
  });
});

describe('console-shell: Sign-in has no shell', () => {
  it.each([[undefined], ['ended']])('has no navigation, no Sign out and no user name (reason: %s)', async (reason) => {
    await renderPage(reason);

    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByText('Leo Santiago')).not.toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });
});
