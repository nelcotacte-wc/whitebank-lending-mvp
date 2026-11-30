import { APPLICATION_STATUS_LABELS } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelDisbursedCase } from '@/test-support/application-fixtures';

// case-page-layout "The History tab holds the case history": History for a disbursed case.

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
  submitBookingAction: vi.fn(),
  checkBookingAction: vi.fn(),
  retryBookingAction: vi.fn(),
  retryDisbursementAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { CaseDetailView } from './case-detail-view';

const KEY = '88888888-8888-4888-8888-888888888888';

afterEach(cleanup);

describe('History for a disbursed case', () => {
  it('shows each entry with the actor, role, from and to statuses and the reason, newest first', () => {
    const application = joelDisbursedCase();
    render(<CaseDetailView application={application} tab="history" idempotencyKey={KEY} />);

    const expected = [...application.history].sort((a, b) => b.sequence - a.sequence);
    const entries = within(screen.getByRole('region', { name: 'History' })).getAllByRole('listitem');
    expect(entries).toHaveLength(expected.length);
    expected.forEach((event, index) => {
      const text = entries[index]?.textContent ?? '';
      const from = event.fromStatus === null ? 'New' : APPLICATION_STATUS_LABELS[event.fromStatus];
      expect(text).toContain(event.actor.displayName);
      expect(text).toContain(event.actor.roleLabel);
      expect(text).toContain(from);
      expect(text).toContain(APPLICATION_STATUS_LABELS[event.toStatus]);
      expect(text).toContain(event.reason);
    });
    expect(entries[0]?.textContent).toContain(APPLICATION_STATUS_LABELS.DISBURSED);
  });
});
