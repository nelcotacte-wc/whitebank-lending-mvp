import type { CaseEventView } from '@whitebank-lending-mvp/core/api';
import { HistoryTimeline } from '@whitebank-lending-mvp/ui';
import { PanelCard } from './panel-card';
import { SECTION_IDS } from './section-ids';

/** The History tab: the case history, newest first. */
export function HistoryTab({ events }: { readonly events: readonly CaseEventView[] }) {
  return (
    <PanelCard id={SECTION_IDS.history} title="History">
      <HistoryTimeline events={events} />
    </PanelCard>
  );
}
