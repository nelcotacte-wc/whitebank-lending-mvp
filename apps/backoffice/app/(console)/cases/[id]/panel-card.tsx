import { Card, CardContent, CardHeader, CardTitle } from '@whitebank-lending-mvp/ui';
import type { ReactNode } from 'react';

/**
 * A titled card for a section of the case page (the panels and the read-only sections). The section is named
 * by its heading, which can take focus from code (a panel moves focus there while a send is pending).
 */
export function PanelCard({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle id={id} tabIndex={-1}>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <section aria-labelledby={id} className="flex flex-col gap-4">
          {children}
        </section>
      </CardContent>
    </Card>
  );
}
