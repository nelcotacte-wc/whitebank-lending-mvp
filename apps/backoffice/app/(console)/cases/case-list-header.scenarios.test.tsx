import { Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOEL_SUMMARY } from '@/test-support/application-fixtures';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { CaseListView } from './case-list-view';

// console-shell "Case list header for a loan officer" and "No action for a role that cannot start one", on the page's output
// (the shell is not mounted here).

afterEach(cleanup);

describe('Case list header for a loan officer', () => {
  it('reads "Loan officer · Paolo Tan", the heading "Cases" and "New application" as the one primary action', () => {
    render(<CaseListView cases={[JOEL_SUMMARY]} role={Role.LoanOfficer} userName="Paolo Tan" />);

    expect(screen.getByText('Loan officer · Paolo Tan')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
    const action = screen.getByRole('link', { name: 'New application' });
    expect(action).toHaveAttribute('href', '/applications/new');
    expect(screen.getAllByRole('link', { name: 'New application' })).toHaveLength(1);
  });
});

describe('No action for a role that cannot start one', () => {
  it('shows the heading "Cases" and no "New application" action to an approver', () => {
    render(<CaseListView cases={[JOEL_SUMMARY]} role={Role.Approver} userName="Rina Aquino" />);

    expect(screen.getByText('Approver · Rina Aquino')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'New application' })).not.toBeInTheDocument();
  });

  it('shows no "New application" action to any other role either', () => {
    for (const role of Object.values(Role).filter((r) => r !== Role.LoanOfficer)) {
      const { unmount } = render(<CaseListView cases={[]} role={role} />);
      expect(screen.queryByRole('link', { name: 'New application' }), role).not.toBeInTheDocument();
      unmount();
    }
  });
});
