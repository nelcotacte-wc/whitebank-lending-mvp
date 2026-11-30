import { CasePanel } from '@whitebank-lending-mvp/ui';
import type { ReactNode } from 'react';

/**
 * A titled card for a section of the case page (the panels and the read-only sections), drawn as the shared
 * `CasePanel`. The section is named by its heading, which can take focus from code (a panel moves focus there
 * while a send is pending).
 */
export function PanelCard({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <CasePanel id={id} title={title}>
      {children}
    </CasePanel>
  );
}
