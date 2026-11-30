'use client';

import { ALERT_TONE_CLASSES, cn, NoticeToneIcon } from '@whitebank-lending-mvp/ui';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { accountNumberOf, type NoticeCase, noticeFor, noticeToneFor } from './notice-text';
import { useRecheckNoticeSource } from './recheck-notice-source';
import type { CaseActionKind, ReviewActionState } from './review-state';

// The status notice at the top of the case panels (design D6). The provider sits above the panels at a fixed
// place in the page, so what it holds survives the revalidation that replaces the acting panel.

type CaseAction = (previous: ReviewActionState, formData: FormData) => Promise<ReviewActionState>;

interface Reporter {
  /** An action of this kind succeeded. */
  readonly report: (kind: CaseActionKind) => void;
  /** An action is starting: remember the case it starts from, so its notice waits for the case to change. */
  readonly begin: () => void;
}

const NO_REPORTER: Reporter = { report: () => undefined, begin: () => undefined };

const ReportContext = createContext<Reporter>(NO_REPORTER);

/** A success this person reported. */
interface Reported {
  readonly kind: CaseActionKind;
  /** The signature of the case the action started from. The notice waits until the case is no longer this. */
  readonly baseline: string;
  /** The signature of the case the notice was first shown for (null until the refreshed case arrives). */
  readonly pin: string | null;
}

/**
 * The parts of the case a notice is worded from, as one string. Two cases with the same signature read the same, so
 * a notice stays only while the case still has the signature it was first shown against.
 */
function signatureOf(detail: NoticeCase, currentDecisionId: string | null): string {
  return JSON.stringify([
    detail.status,
    detail.offer !== null,
    detail.approverDecisions.map(({ id }) => id),
    accountNumberOf(detail),
    // A re-check moves no status: the new current decision is what tells the refreshed case from the old one.
    currentDecisionId,
  ]);
}

export interface CaseNoticesProps {
  /** The case as the page last rendered it: the notice is worded from this, so it reads the refreshed case. */
  readonly detail: NoticeCase;
  /** The panels. They report a successful action through `useReportingAction`. */
  readonly children: ReactNode;
}

/**
 * One polite live region, in the page from the first render and empty until an action succeeds (a live region
 * only announces what changes after it exists), then the panels. Never `role="alert"`: a refusal keeps the
 * panel's own error and adds no notice.
 *
 * A notice belongs to the case state it was reported against, not to the case as it is later. It waits while the
 * case is still the one the action started from, is pinned to the first case that differs (the signature of the
 * fields the sentence reads), and goes away as soon as the case moves on again, for example after someone else's
 * change and a reload, so it is never re-worded into something this person did not do.
 */
export function CaseNotices({ detail, children }: CaseNoticesProps) {
  const [reported, setReported] = useState<Reported | null>(null);
  const current = useRecheckNoticeSource();
  const signature = signatureOf(detail, current?.id ?? null);
  const latest = useRef(signature);
  const baseline = useRef(signature);
  useEffect(() => {
    latest.current = signature;
  });
  const begin = useCallback(() => {
    baseline.current = latest.current;
  }, []);
  const report = useCallback((kind: CaseActionKind) => setReported({ kind, baseline: baseline.current, pin: null }), []);
  const reporter = useMemo(() => ({ report, begin }), [report, begin]);

  // Adjusting state while rendering (not in an effect), so a stale notice is never painted.
  if (reported !== null && reported.pin === null && signature !== reported.baseline) {
    // The refreshed case has arrived: pin the notice to it.
    setReported({ ...reported, pin: signature });
  } else if (reported !== null && reported.pin !== null && reported.pin !== signature) {
    // The case has moved on since the notice was shown.
    setReported(null);
  }

  const text =
    reported !== null && signature !== reported.baseline && (reported.pin === null || reported.pin === signature)
      ? noticeFor(reported.kind, detail, current)
      : null;

  const tone = text !== null && reported !== null ? noticeToneFor(reported.kind, detail) : null;

  return (
    <ReportContext.Provider value={reporter}>
      <div
        role="status"
        className={cn(
          tone !== null
            ? cn('rounded-md border px-4 py-3 text-sm', ALERT_TONE_CLASSES[tone], tone !== 'success' && 'flex items-start gap-2')
            : // Off screen, not display:none, so it stays in the accessibility tree and a later notice is announced.
              'sr-only',
        )}
      >
        {/* A failure carries an icon with its words, so colour is not the only sign of the tone. */}
        {tone === 'warning' || tone === 'destructive' ? <NoticeToneIcon tone={tone} /> : null}
        {text !== null ? <p className="min-w-0 break-words">{text}</p> : null}
      </div>
      {children}
    </ReportContext.Provider>
  );
}

/**
 * Wraps a case Server Action so a panel reports its success to the page's notice before the page revalidates and
 * the panel goes away. A Server Action returns a refusal or, on success, the initial state; a return with no
 * problem and no field error is a success, so the wrapped action returns the `done` state for it. `kind` is the
 * action's kind, or a function that reads it from the form (the approver's one form sends three).
 * Outside `CaseNotices` it reports nowhere.
 */
export function useReportingAction(
  action: CaseAction,
  kind: CaseActionKind | ((formData: FormData) => CaseActionKind | null),
): CaseAction {
  const { report, begin } = useContext(ReportContext);
  return useCallback(
    async (previous, formData) => {
      begin();
      const next = await action(previous, formData);
      const succeeded = next.problem === null && next.fieldErrors.length === 0;
      const reported = typeof kind === 'function' ? kind(formData) : kind;
      if (!succeeded || reported === null) {
        return next;
      }
      report(reported);
      return { fieldErrors: [], problem: null, status: 'done', action: reported };
    },
    [action, kind, report, begin],
  );
}
