import type { DecisionReasonView, ReasonCode, ReplayResult as ReplayResultData } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { joelReferredCase, joelReplayMatches } from '@/test-support/application-fixtures';
import { ReplayResult, replayReasonRows } from './replay-result';

// automated-decision "The replay result shows reasons in staff wording": gaps beyond
// case-readability.scenarios.test.tsx (order, case, markup, empty, a stored code the replay lost, no replay at all).

const STORED: readonly DecisionReasonView[] = joelReferredCase().decision.reasons;
const THIN = 'Thin credit bureau file: 1 trade line.';
const BAND = 'Score 612 is in the referral band (600–699).';

function replayOf(codes: readonly string[], overrides: Partial<ReplayResultData> = {}): ReplayResultData {
  const base = joelReplayMatches();
  return { ...base, replayed: { ...base.stored, reasonCodes: codes as readonly ReasonCode[] }, ...overrides };
}

function reasonRows(): readonly HTMLElement[] {
  const result = screen.getByRole('region', { name: 'Replay result' });
  const list = within(result).getByText('Reason codes', { selector: 'dt' }).parentElement as HTMLElement;
  return [...list.querySelectorAll('code')].map((code) => code.parentElement as HTMLElement);
}

afterEach(cleanup);

describe('replayReasonRows', () => {
  it('pairs each replayed code with the stored text of the same code, in replayed order', () => {
    expect(replayReasonRows(['REF_SCORE_BAND', 'REF_THIN_FILE'], STORED)).toEqual([
      { code: 'REF_SCORE_BAND', text: BAND },
      { code: 'REF_THIN_FILE', text: THIN },
    ]);
  });

  it('gives a code the stored decision lacks no text', () => {
    expect(replayReasonRows(['REF_DTI'], STORED)).toEqual([{ code: 'REF_DTI', text: null }]);
  });

  it('matches codes exactly, so a lower-case or padded code gets no text', () => {
    expect(replayReasonRows(['ref_thin_file', ' REF_THIN_FILE', 'REF_THIN_FILE '], STORED).map((row) => row.text)).toEqual([null, null, null]);
  });

  it('gives no text to names that exist on every object', () => {
    expect(replayReasonRows(['constructor', '__proto__', 'toString'], STORED).map((row) => row.text)).toEqual([null, null, null]);
  });

  it('returns no rows for no replayed codes, and no text when nothing was stored', () => {
    expect(replayReasonRows([], STORED)).toEqual([]);
    expect(replayReasonRows(['REF_THIN_FILE'], [])).toEqual([{ code: 'REF_THIN_FILE', text: null }]);
  });
});

describe('Replay result reasons, adversarial', () => {
  it('lists the reasons in the replayed order, not the stored order', () => {
    render(<ReplayResult result={replayOf(['REF_SCORE_BAND', 'REF_THIN_FILE'])} storedReasons={STORED} />);

    const rows = reasonRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(`${BAND}REF_SCORE_BAND`);
    expect(rows[1]).toHaveTextContent(`${THIN}REF_THIN_FILE`);
  });

  it('shows the wording of the stored code and the bare code of the new one when only one was stored', () => {
    const result = replayOf(['REF_THIN_FILE', 'REF_DTI'], {
      matches: false,
      differences: [{ field: 'reasonCodes', stored: 'REF_THIN_FILE, REF_SCORE_BAND', replayed: 'REF_THIN_FILE, REF_DTI' }],
    });
    render(<ReplayResult result={result} storedReasons={STORED} />);

    const rows = reasonRows();
    expect(rows[0]).toHaveTextContent(`${THIN}REF_THIN_FILE`);
    expect(rows[1]?.textContent).toBe('REF_DTI');
    expect(screen.getByText('Replay does not match the stored decision')).toBeVisible();
    expect(screen.getByText('Stored: REF_THIN_FILE, REF_SCORE_BAND')).toBeVisible();
  });

  it('does not list a stored reason that the replay no longer produces in the replayed reasons', () => {
    const result = replayOf(['REF_THIN_FILE'], {
      matches: false,
      differences: [{ field: 'reasonCodes', stored: 'REF_THIN_FILE, REF_SCORE_BAND', replayed: 'REF_THIN_FILE' }],
    });
    render(<ReplayResult result={result} storedReasons={STORED} />);

    expect(reasonRows()).toHaveLength(1);
    expect(screen.queryByText(BAND)).not.toBeInTheDocument();
    expect(screen.getByText('Replayed: REF_THIN_FILE')).toBeVisible();
  });

  it('shows no code alone with wording from another code', () => {
    render(<ReplayResult result={replayOf(['ref_thin_file'])} storedReasons={STORED} />);

    expect(reasonRows()[0]?.textContent).toBe('ref_thin_file');
    expect(screen.queryByText(THIN)).not.toBeInTheDocument();
  });

  it('renders stored wording that holds markup as text', () => {
    const stored: readonly DecisionReasonView[] = [{ code: 'REF_THIN_FILE', text: '<img src=x onerror=alert(1)> thin' }];
    const { container } = render(<ReplayResult result={replayOf(['REF_THIN_FILE'])} storedReasons={stored} />);

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)> thin')).toBeVisible();
  });

  it('says "None" and shows no code when the replay produced no reasons', () => {
    render(<ReplayResult result={replayOf([])} storedReasons={STORED} />);

    const result = screen.getByRole('region', { name: 'Replay result' });
    expect(result.querySelectorAll('code')).toHaveLength(0);
    expect(within(within(result).getByText('Reason codes', { selector: 'dt' }).parentElement as HTMLElement).getByText('None')).toBeVisible();
  });

  it('shows no wording when the case has no stored reasons at all', () => {
    render(<ReplayResult result={replayOf(['REF_THIN_FILE', 'REF_SCORE_BAND'])} storedReasons={[]} />);

    expect(reasonRows().map((row) => row.textContent)).toEqual(['REF_THIN_FILE', 'REF_SCORE_BAND']);
  });

  it('gives a replay that could not run its stored result in staff wording and no match claim', () => {
    const result: ReplayResultData = { ...joelReplayMatches(), matches: false, replayed: null, cannotReplayReason: 'Engine retired.' };
    render(<ReplayResult result={result} storedReasons={STORED} />);

    expect(screen.getByText('Cannot replay this decision')).toBeVisible();
    expect(screen.queryByText('Replay matches the stored decision')).not.toBeInTheDocument();
    expect(reasonRows()[0]).toHaveTextContent(`${THIN}REF_THIN_FILE`);
  });

  it('shows a dash, not a badge, when the replayed grade is none', () => {
    const base = joelReplayMatches();
    const result: ReplayResultData = { ...base, replayed: { ...base.stored, grade: null, score: null } };
    render(<ReplayResult result={result} storedReasons={STORED} />);

    const region = within(screen.getByRole('region', { name: 'Replay result' }));
    expect(region.queryByRole('img', { name: /^Grade / })).not.toBeInTheDocument();
    expect(region.getByText('Not scored')).toBeVisible();
  });
});
