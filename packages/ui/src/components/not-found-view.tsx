import type { ReactNode } from 'react';
import { StateLink, StatePage } from './state-page';

export interface NotFoundViewProps {
  /** What is missing and what to do. Defaults to the signed-in wording. */
  readonly text?: string;
  /** The one way forward, for example "Back to cases". */
  readonly actionLabel?: string;
  readonly actionHref?: string;
  /** Extra content under the text. */
  readonly children?: ReactNode;
}

/**
 * "Page not found": the same layout as ErrorView with a neutral "404" mark. Nothing failed, so it has no alert, no
 * request id and no "Try again".
 */
export function NotFoundView({
  text = 'There is no page at this address. Nothing has changed. Check the link, or go back to your cases.',
  actionLabel = 'Back to cases',
  actionHref = '/cases',
  children,
}: NotFoundViewProps) {
  return (
    <StatePage tone="neutral" glyph="404" title="Page not found" actions={<StateLink action={{ href: actionHref, label: actionLabel }} variant="primary" />}>
      <p className="text-base leading-[1.55]">{text}</p>
      {children}
    </StatePage>
  );
}
