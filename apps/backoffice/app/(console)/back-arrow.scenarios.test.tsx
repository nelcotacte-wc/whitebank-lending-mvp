import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';
import { joelReferredCase } from '@/test-support/application-fixtures';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('./cases/[id]/actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
  submitBookingAction: vi.fn(),
  checkBookingAction: vi.fn(),
  retryBookingAction: vi.fn(),
  retryDisbursementAction: vi.fn(),
}));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  getApplicationFormOptions: vi.fn(),
  submitApplication: vi.fn(),
}));

import { getApplicationFormOptions } from '@/lib/api-client';
import { CaseDetailView } from './cases/[id]/case-detail-view';
import NewApplicationPage from './applications/new/page';

// console-ux "Back links show an arrow": Scenario "Back to cases has an arrow".

afterEach(cleanup);

function expectArrow(link: HTMLElement): void {
  const arrow = link.querySelector('[aria-hidden="true"]');
  expect(arrow).toHaveTextContent('←');
  expect(link.firstElementChild).toBe(arrow);
  expect(link).toHaveAccessibleName('Back to cases');
}

describe('Back to cases has an arrow', () => {
  it('shows a leading arrow outside the name on the case page', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey="12121212-1212-4212-8212-121212121212" />);

    expectArrow(screen.getByRole('link', { name: 'Back to cases' }));
  });

  it('shows the same arrow on New application', async () => {
    vi.mocked(getApplicationFormOptions).mockResolvedValue({
      applicants: [],
      product: { code: 'personal_loan', name: 'Personal loan', version: 1, label: 'Personal loan v1', minAmount: '20000.00', maxAmount: '500000.00', minTenorMonths: 6, maxTenorMonths: 36 },
    });
    render(await NewApplicationPage());

    expectArrow(screen.getByRole('link', { name: 'Back to cases' }));
  });
});
