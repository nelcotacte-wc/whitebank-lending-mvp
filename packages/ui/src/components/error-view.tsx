import { Alert } from '../primitives/alert';
import { Button } from '../primitives/button';

export interface ErrorViewProps {
  /** The API's user-facing message. Nothing else from the failure is shown. */
  readonly detail: string;
  /** Lets support find the request in the API log. */
  readonly requestId?: string | undefined;
  /** Reload target for the "Try again" link; used by Server Components. */
  readonly retryHref?: string;
  /** Handler for the "Try again" button; used by error boundaries. */
  readonly onRetry?: () => void;
}

/** Shown when a page's data could not be loaded for a reason other than sign-in or role. */
export function ErrorView({ detail, requestId, retryHref = '/', onRetry }: ErrorViewProps) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 sm:p-8">
      <h1 className="text-xl font-semibold leading-tight">Something went wrong</h1>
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
          <a href={retryHref}>Try again</a>
        </Button>
      )}
    </main>
  );
}
