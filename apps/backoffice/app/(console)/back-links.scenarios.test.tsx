import { HTTP_STATUS, ProblemCode, Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exceptionRow, joelDisbursedCase, joelReferredCase } from '@/test-support/application-fixtures';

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

  it('draws no "Back to …" link on the case list or on its booking exceptions view, the first page of the console', () => {
    const rows = [exceptionRow(joelDisbursedCase(), '2026-03-03T02:00:00.000Z', { kind: 'payout_not_started', label: 'Booked, payout not started', cause: null })];
    render(<CaseListView cases={[]} role={Role.LoanOperationsSupervisor} exceptions={rows} />);

    expect(screen.queryByRole('link', { name: /^Back to/ })).not.toBeInTheDocument();
  });

  it('gives every link whose name starts with "Back to" the same minimum height, on every page above that has one', () => {
    const views = [
      <CaseDetailView key="detail" application={joelReferredCase()} idempotencyKey={KEY} />,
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

  it('gives each tab on the case page a 44 px minimum height', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    const tabs = within(screen.getByRole('navigation', { name: 'Case sections' })).getAllByRole('link');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Overview', 'Decision', 'Decision record', 'History']);
    for (const tab of tabs) {
      expect(tab, tab.textContent ?? '').toHaveClass('min-h-touch');
    }
  });
});

describe('Badge and back link do not touch', () => {
  it('leaves the Prototype label to the shell on the case list for every role, with no back link', () => {
    for (const role of Object.values(Role)) {
      const { container, unmount } = render(<CaseListView cases={[]} role={role} />);

      expect(screen.queryByText('Prototype: services are simulated'), role).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Back to the console home' }), role).not.toBeInTheDocument();
      expect(container.querySelectorAll('main'), role).toHaveLength(1);
      unmount();
    }
  });

  it('leaves the Prototype label to the shell on the case page and draws no main of its own', () => {
    const { container } = render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.queryByText('Prototype: services are simulated')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to cases' })).toBeInTheDocument();
    expect(container.querySelectorAll('main')).toHaveLength(1);
  });
});
