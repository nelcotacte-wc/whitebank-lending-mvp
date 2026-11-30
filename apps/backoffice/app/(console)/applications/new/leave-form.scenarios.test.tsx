import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getApplicationFormOptions: vi.fn(),
  submitApplication: vi.fn(),
}));

import { getApplicationFormOptions, submitApplication } from '@/lib/api-client';
import NewApplicationPage from './page';

// loan-applications "Back to the case list", "Cancel leaves without submitting" and "Way back at phone width".

const OPTIONS: Awaited<ReturnType<typeof getApplicationFormOptions>> = {
  applicants: [{ id: '11111111-1111-4111-8111-111111111111', displayName: 'Maria Santos', customerReference: 'SYN-0001' }],
  product: {
    code: 'personal_loan',
    name: 'Personal loan',
    version: 1,
    label: 'Personal loan v1',
    minAmount: '20000.00',
    maxAmount: '500000.00',
    minTenorMonths: 6,
    maxTenorMonths: 36,
  },
};

async function openForm(): Promise<void> {
  vi.mocked(getApplicationFormOptions).mockResolvedValue(OPTIONS);
  render(await NewApplicationPage());
}

afterEach(() => {
  cleanup();
  vi.mocked(submitApplication).mockClear();
});

describe('Back to the case list', () => {
  it('links "Back to cases" to the case list and creates nothing, even with values entered', async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText('Loan amount (PHP)'), { target: { value: '150000.00' } });

    const back = screen.getByRole('link', { name: /Back to cases/ });
    expect(back).toHaveAttribute('href', '/cases');
    expect(submitApplication).not.toHaveBeenCalled();
  });
});

describe('Cancel leaves without submitting', () => {
  it('has "Cancel" as a link to the case list, not a submit control, and creates nothing', async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText('Loan amount (PHP)'), { target: { value: '150000.00' } });

    const cancel = screen.getByRole('link', { name: 'Cancel' });
    expect(cancel).toHaveAttribute('href', '/cases');
    expect(cancel.closest('form')).toBeNull();
    expect(submitApplication).not.toHaveBeenCalled();
  });
});

describe('Way back at phone width', () => {
  it('gives "Back to cases" and "Cancel" a 44 px minimum height (min-h-touch)', async () => {
    await openForm();

    for (const link of [screen.getByRole('link', { name: /Back to cases/ }), screen.getByRole('link', { name: 'Cancel' })]) {
      expect(link).toHaveClass('min-h-touch');
    }
  });
});
