import { HTTP_STATUS, ProblemCode, Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exceptionRow, joelDisbursedCase, joelReferredCase, JOEL_SUMMARY } from '@/test-support/application-fixtures';

// console-ux "Badge and back link do not touch" and "Tap targets at phone width" on every page that has a "Back to …"
// link, at the class level (a browser checks the pixels). Gaps beyond list-links.scenarios.test.tsx.

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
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

import { CaseListView } from './cases/case-list-view';
import { CaseDetailView } from './cases/[id]/case-detail-view';
import { ApiProblem } from '@/lib/api-client';
import { problemView } from './problem-view';

const KEY = '12121212-1212-4212-8212-121212121212';

/** The gap, in Tailwind steps of 4 px, that a flex-col wrapper puts between its children; 0 when it has none. */
function gapSteps(element: Element | null): number {
  const match = /(?:^|\s)gap-(\d+(?:\.\d+)?)(?:\s|$)/.exec(element?.getAttribute('class') ?? '');
  return match ? Number(match[1]) : 0;
}

afterEach(cleanup);

describe('Back links have a tappable height on every page', () => {
  it('gives "Back to cases" on the case page a 44 px minimum height', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveClass('min-h-touch', 'inline-flex', 'items-center');
  });

  it('gives "Back to cases" on "Case not found" a 44 px minimum height', () => {
    render(problemView(new ApiProblem(HTTP_STATUS.NotFound, ProblemCode.NotFound, 'No case has that address.'), '/cases/x', { caseRoute: true }));

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveClass('min-h-touch');
  });

  it('gives "Back to cases" on the not-allowed view a 44 px minimum height', () => {
    render(problemView(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, 'Not allowed.'), '/cases/x'));

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveClass('min-h-touch');
  });

  it('gives "Back to the console home" a 44 px minimum height on the booking exceptions view as well', () => {
    const rows = [exceptionRow(joelDisbursedCase(), '2026-03-03T02:00:00.000Z', { kind: 'payout_not_started', label: 'Booked, payout not started', cause: null })];
    render(<CaseListView cases={[]} role={Role.LoanOperationsSupervisor} exceptions={rows} />);

    expect(screen.getByRole('link', { name: 'Back to the console home' })).toHaveClass('min-h-touch', 'inline-flex', 'items-center');
  });

  it('gives every link whose name starts with "Back to" the same minimum height, on every page above', () => {
    const views = [
      <CaseDetailView key="detail" application={joelReferredCase()} idempotencyKey={KEY} />,
      <CaseListView key="list" cases={[JOEL_SUMMARY]} role={Role.Approver} />,
      problemView(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, 'Not allowed.'), '/cases'),
    ];
    for (const view of views) {
      const { unmount } = render(view);
      for (const link of screen.getAllByRole('link', { name: /^Back to/ })) {
        expect(link, link.textContent ?? '').toHaveClass('min-h-touch');
      }
      unmount();
    }
  });

  it('gives each section link on the case page a 44 px minimum height', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    for (const link of screen.getAllByRole('link', { name: /^(Decision|Offer|Booking|Loan account|History)$/ })) {
      expect(link, link.textContent ?? '').toHaveClass('min-h-touch');
    }
  });
});

describe('The Prototype badge and a back link never touch', () => {
  it('puts at least 8 px (gap-2) between the badge and the back link on the case list for every role', () => {
    for (const role of Object.values(Role)) {
      const { unmount } = render(<CaseListView cases={[]} role={role} />);

      const badge = screen.getByText('Prototype: services are simulated');
      const back = screen.getByRole('link', { name: 'Back to the console home' });
      expect(badge.parentElement, role).toBe(back.parentElement);
      expect(gapSteps(badge.parentElement), role).toBeGreaterThanOrEqual(2);
      unmount();
    }
  });

  it('keeps at least 8 px between the back link and the badge on the case page', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    const badge = screen.getByText('Prototype: services are simulated');
    const back = screen.getByRole('link', { name: 'Back to cases' });
    expect(back.parentElement).toBe(badge.parentElement?.closest('header'));
    expect(gapSteps(back.parentElement)).toBeGreaterThanOrEqual(2);
  });
});
