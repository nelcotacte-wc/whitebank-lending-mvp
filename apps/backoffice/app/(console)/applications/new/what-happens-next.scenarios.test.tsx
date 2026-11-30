import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getApplicationFormOptions: vi.fn(),
  getConsoleHome: vi.fn(),
  submitApplication: vi.fn(),
}));

import { getApplicationFormOptions, getConsoleHome } from '@/lib/api-client';
import NewApplicationPage from './page';

const OPTIONS: Awaited<ReturnType<typeof getApplicationFormOptions>> = {
  applicants: [{ id: '11111111-1111-4111-8111-111111111111', displayName: 'Maria Santos', customerReference: 'SYN-0001' }],
  product: { code: 'personal_loan', name: 'Personal loan', version: 1, label: 'Personal loan v1', minAmount: '20000.00', maxAmount: '500000.00', minTenorMonths: 6, maxTenorMonths: 36 },
};

beforeEach(() => {
  vi.mocked(getApplicationFormOptions).mockReset().mockResolvedValue(OPTIONS);
  vi.mocked(getConsoleHome)
    .mockReset()
    .mockResolvedValue({ user: { id: 'u-paolo', displayName: 'Paolo Tan', role: 'loan_officer' }, console: 'backoffice', available: [], upcoming: [] });
});

describe('loan-applications: The form says what happens next', () => {
  it('hints the applicant and verified income fields', async () => {
    render(await NewApplicationPage());

    expect(screen.getByText('Seeded synthetic applicants only.')).toBeVisible();
    expect(screen.getByText('Optional. Used to check the declared figure.')).toBeVisible();
  });

  it('lists the three steps in an "After you submit" panel', async () => {
    render(await NewApplicationPage());

    const panel = screen.getByRole('complementary', { name: 'After you submit' });
    const steps = within(panel).getAllByRole('listitem').map((li) => li.textContent);
    expect(steps).toEqual([
      'Policy rules run first, then the score.',
      'The case is auto-approved, referred for review or auto-declined, with readable reasons.',
      'You land on the new case to take the next step.',
    ]);
  });

  it('notes the bureau and KYC/AML answers are simulated', async () => {
    render(await NewApplicationPage());

    const panel = screen.getByRole('complementary', { name: 'After you submit' });
    expect(within(panel).getByText('Simulated')).toBeVisible();
    expect(panel).toHaveTextContent('Credit bureau and KYC/AML answers come from simulated services.');
  });
});
