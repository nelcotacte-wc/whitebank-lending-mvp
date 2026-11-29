'use client';

import type { CurrentDecisionView } from '@whitebank-lending-mvp/core/api';
import { createContext, type ReactNode, useContext } from 'react';

/** What the re-check's status notice reads of the case's current decision, and nothing else. */
export type RecheckNoticeSource = Pick<CurrentDecisionView, 'id' | 'kind' | 'recheckedService' | 'outcome' | 'score' | 'grade'>;

const RecheckNoticeSourceContext = createContext<RecheckNoticeSource | null>(null);

/**
 * Hands the page's status notice the current decision. A re-check moves no status, so the notice cannot tell the
 * refreshed case from the old one by its status; the id of the current decision does. It travels beside the
 * notice's `detail` so that `detail` stays exactly the four fields the other notices read.
 */
export function RecheckNoticeSourceProvider({ source, children }: { readonly source: RecheckNoticeSource; readonly children: ReactNode }) {
  return <RecheckNoticeSourceContext.Provider value={source}>{children}</RecheckNoticeSourceContext.Provider>;
}

/** The current decision as the page last rendered it; null outside the provider (the notice then has no re-check sentence). */
export function useRecheckNoticeSource(): RecheckNoticeSource | null {
  return useContext(RecheckNoticeSourceContext);
}
