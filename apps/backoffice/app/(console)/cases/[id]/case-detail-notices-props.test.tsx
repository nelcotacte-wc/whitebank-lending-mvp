import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase } from '@/test-support/application-fixtures';

// CaseNotices is a client component, so every prop reaches the browser. The page hands it only the four fields a
// notice is worded from, never the whole case (which holds the applicant's details).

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

const received = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));

vi.mock('./case-notices', () => ({
  CaseNotices: (props: { readonly children: ReactNode } & Record<string, unknown>) => {
    received.props.push(props);
    return <>{props.children}</>;
  },
  useReportingAction: (action: unknown) => action,
}));

import { CaseDetailView } from './case-detail-view';

afterEach(() => {
  cleanup();
  received.props.length = 0;
});

describe('CaseDetailView hands CaseNotices only what a notice reads', () => {
  it('passes a detail with exactly status, offer, approverDecisions and loanAccount', () => {
    const application = joelReferredCase();

    render(<CaseDetailView application={application} idempotencyKey="33333333-3333-4333-8333-333333333333" />);

    expect(received.props).toHaveLength(1);
    const { detail } = received.props[0] as { detail: Record<string, unknown> };
    expect(Object.keys(detail).sort()).toEqual(['approverDecisions', 'loanAccount', 'offer', 'status']);
    expect(detail).toEqual({
      status: application.status,
      offer: application.offer,
      approverDecisions: application.approverDecisions,
      loanAccount: application.loanAccount,
    });
  });

  it('passes nothing else to the component besides the detail and the panels', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey="33333333-3333-4333-8333-333333333333" />);

    expect(Object.keys(received.props[0] as object).sort()).toEqual(['children', 'detail']);
  });
});
