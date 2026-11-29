import type { DecisionGrade, ReplayResult as ReplayResultData } from '@whitebank-lending-mvp/core/api';
import { Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOEL_SUMMARY, joelReferredCase, joelReplayMatches, MARIA_SUMMARY, RAMON_SUMMARY } from '@/test-support/application-fixtures';

// console-ux "Grades show as a badge" where the case list shows the Grade column and card, and where the replay result
// shows its Grade. Gaps beyond list-links.scenarios.test.tsx (every letter, mixed rows, sentences stay text).

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { CaseListView } from './case-list-view';
import { ReplayResult } from './[id]/replay-result';

const GRADES: readonly DecisionGrade[] = ['A', 'B', 'C', 'D', 'E'];

afterEach(cleanup);

describe('Grades in the case list', () => {
  it.each(GRADES)('shows grade %s as one badge named "Grade %s" in the table and one in the card', (grade) => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, grade }]} role={Role.Approver} />);

    expect(screen.getAllByRole('img', { name: `Grade ${grade}`, hidden: true })).toHaveLength(2);
    expect(within(screen.getByRole('table', { hidden: true })).getByRole('img', { name: `Grade ${grade}`, hidden: true })).toHaveTextContent(
      new RegExp(`^${grade}$`),
    );
  });

  it('shows one badge per graded row and a dash for the ungraded row, in the table and in the cards', () => {
    render(<CaseListView cases={[{ ...MARIA_SUMMARY, grade: 'A' }, { ...JOEL_SUMMARY, grade: 'C' }, { ...RAMON_SUMMARY, grade: null }]} role={Role.LoanOfficer} />);

    expect(screen.getAllByRole('img', { name: /^Grade /, hidden: true })).toHaveLength(4);
    const table = screen.getByRole('table', { hidden: true });
    const rows = within(table).getAllByRole('row', { hidden: true }).slice(1);
    expect(rows).toHaveLength(3);
    const graded = rows.filter((row) => within(row).queryAllByRole('img', { name: /^Grade /, hidden: true }).length === 1);
    expect(graded).toHaveLength(2);
  });

  it('labels the grade in the card with the word Grade, so the badge is its own labelled value', () => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, grade: 'C' }]} role={Role.Approver} />);

    const card = within(screen.getByRole('list', { name: 'Cases, newest first', hidden: true })).getByRole('listitem', { hidden: true });
    expect(within(card).getByText('Grade', { exact: true })).toBeInTheDocument();
    expect(within(card).getByText('Grade', { exact: true })).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the Grade label readable by a screen reader when the case has no grade to badge', () => {
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, grade: null }]} role={Role.Approver} />);

    const card = within(screen.getByRole('list', { name: 'Cases, newest first', hidden: true })).getByRole('listitem', { hidden: true });
    expect(within(card).getByText('Grade', { exact: true })).not.toHaveAttribute('aria-hidden');
  });

  it('keeps a grade inside the first-reason sentence as text, with no badge made from it', () => {
    const sentence = 'Score is below the grade C floor.';
    render(<CaseListView cases={[{ ...JOEL_SUMMARY, grade: null, firstReason: sentence }]} role={Role.Approver} />);

    expect(screen.queryByRole('img', { name: /^Grade /, hidden: true })).not.toBeInTheDocument();
    expect(screen.getAllByText(sentence, { exact: false, ignore: 'script' }).length).toBeGreaterThan(0);
  });

  it('shows no grade badge for a list with no cases', () => {
    render(<CaseListView cases={[]} role={Role.Approver} />);

    expect(screen.queryByRole('img', { name: /^Grade /, hidden: true })).not.toBeInTheDocument();
  });
});

describe('The replay result grade', () => {
  const stored = joelReferredCase().decision.reasons;

  function replayWithGrade(grade: DecisionGrade | null): ReplayResultData {
    const base = joelReplayMatches();
    return { ...base, replayed: { ...base.stored, grade }, stored: { ...base.stored, grade } };
  }

  it.each(GRADES)('shows grade %s as a badge named "Grade %s", once', (grade) => {
    render(<ReplayResult result={replayWithGrade(grade)} storedReasons={stored} />);

    expect(screen.getAllByRole('img', { name: /^Grade / })).toHaveLength(1);
    expect(screen.getByRole('img', { name: `Grade ${grade}` })).toBeVisible();
  });

  it('shows the stored grade as a badge when the replay could not run', () => {
    const result: ReplayResultData = { ...replayWithGrade('B'), matches: false, replayed: null, cannotReplayReason: 'Engine retired.' };
    render(<ReplayResult result={result} storedReasons={stored} />);

    expect(screen.getByRole('img', { name: 'Grade B' })).toBeVisible();
  });

  it('keeps a differing grade in the differences list as text, beside the badge in the snapshot', () => {
    const base = replayWithGrade('C');
    const result: ReplayResultData = {
      ...base,
      matches: false,
      replayed: { ...base.stored, grade: 'D' },
      differences: [{ field: 'grade', stored: 'C', replayed: 'D' }],
    };
    render(<ReplayResult result={result} storedReasons={stored} />);

    expect(screen.getAllByRole('img', { name: /^Grade / })).toHaveLength(1);
    expect(screen.getByRole('img', { name: 'Grade D' })).toBeVisible();
    expect(screen.getByText('Stored: C')).toBeVisible();
    expect(screen.getByText('Replayed: D')).toBeVisible();
  });
});
