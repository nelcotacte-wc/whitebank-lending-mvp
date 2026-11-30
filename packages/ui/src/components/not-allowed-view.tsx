import { Alert } from '../primitives/alert';
import { StateLink, StatePage } from './state-page';

export interface NotAllowedViewProps {
  /** The API's user-facing message. It names the user's role. */
  readonly detail: string;
  /** Where "Back to sign-in" goes when no `backHref` is given. */
  readonly signInHref?: string;
  /** Where the way back goes, for a console whose users have somewhere better than sign-in (the staff console: its cases). */
  readonly backHref?: string;
  /** The text of the way back. Defaults to "Back to sign-in". */
  readonly backLabel?: string;
}

/** Shown when the API refuses a page's data for the signed-in role. It carries no page data. */
export function NotAllowedView({ detail, signInHref = '/sign-in', backHref = signInHref, backLabel = 'Back to sign-in' }: NotAllowedViewProps) {
  return (
    <StatePage
      tone="warning"
      glyph="!"
      title="You are not allowed to open this page"
      actions={<StateLink action={{ href: backHref, label: backLabel }} variant="primary" />}
    >
      <Alert variant="destructive" className="text-base font-semibold leading-[1.55]">{detail}</Alert>
    </StatePage>
  );
}
