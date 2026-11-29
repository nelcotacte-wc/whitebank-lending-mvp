import { Alert } from '../primitives/alert';
import { Button } from '../primitives/button';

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
}

/** Shown when a page's data could not be loaded for a reason other than sign-in or role. */
export function ErrorView({ detail, requestId, retryHref = '/', onRetry, title = 'Something went wrong', action }: ErrorViewProps) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 sm:p-8">
      <h1 className="font-display text-xl font-semibold leading-tight">{title}</h1>
      <Alert variant="destructive">{detail}</Alert>
      {requestId ? (
        <p className="break-all text-sm text-muted-foreground">
          Request id: <code>{requestId}</code>
        </p>
      ) : null}
      {onRetry ? (
        <Button type="button" onClick={onRetry}>
          Try again
        </Button>
      ) : (
        <Button asChild>
          <a href={action?.href ?? retryHref}>{action?.label ?? 'Try again'}</a>
        </Button>
      )}
    </main>
  );
}
