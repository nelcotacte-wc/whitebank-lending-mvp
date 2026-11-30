import { Alert } from '../primitives/alert';
import { Button } from '../primitives/button';
import { StateLink, StatePage } from './state-page';

export interface ErrorViewAction {
  readonly href: string;
  readonly label: string;
}

export interface ErrorViewProps {
  /** The page heading. Defaults to "Something went wrong"; a not-found page names what is missing. */
  readonly title?: string;
  /** The API's user-facing message. Nothing else from the failure is shown. */
  readonly detail: string;
  /** Lets support find the request in the API log. */
  readonly requestId?: string | undefined;
  /** Reload target for the "Try again" link; used by Server Components. */
  readonly retryHref?: string;
  /** Handler for the "Try again" button; used by error boundaries. */
  readonly onRetry?: () => void;
  /** The way out, when "Try again" cannot help (for example "Back to cases"). Replaces the retry link; ignored when `onRetry` is given. */
  readonly action?: ErrorViewAction;
  /** A second way out shown after "Try again" (for example "Back to cases"). */
  readonly secondaryAction?: ErrorViewAction;
}

/** Shown when a page's data could not be loaded for a reason other than sign-in or role. */
export function ErrorView({ detail, requestId, retryHref = '/', onRetry, title = 'Something went wrong', action, secondaryAction }: ErrorViewProps) {
  return (
    <StatePage
      tone="destructive"
      glyph="!"
      title={title}
      actions={
        <>
          {onRetry ? (
            <Button type="button" onClick={onRetry}>
              Try again
            </Button>
          ) : (
            <StateLink action={{ href: action?.href ?? retryHref, label: action?.label ?? 'Try again' }} variant="primary" />
          )}
          {secondaryAction ? <StateLink action={secondaryAction} variant="default" /> : null}
        </>
      }
    >
      <Alert
        variant="destructive"
        className="flex items-start gap-2.5 text-[15px] font-bold leading-snug before:mt-px before:inline-flex before:size-5 before:flex-none before:items-center before:justify-center before:rounded-full before:bg-destructive before:text-xs before:font-extrabold before:text-destructive-foreground before:[content:'!'_/_'']"
      >
        {detail}
      </Alert>
      {requestId ? (
        <p className="break-all text-sm text-muted-foreground">
          Request id: <code className="font-mono text-foreground">{requestId}</code>
        </p>
      ) : null}
    </StatePage>
  );
}
