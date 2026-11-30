'use client';

import { ErrorView, type ErrorViewProps } from './error-view';

export type ReloadErrorViewProps = Pick<ErrorViewProps, 'detail' | 'requestId'> & { readonly secondaryAction?: ErrorViewProps['secondaryAction'] | undefined };

/** The error view whose "Try again" reloads the address the user opened (a layout is not given the pathname; the session cookie is kept). */
export function ReloadErrorView({ detail, requestId, secondaryAction }: ReloadErrorViewProps) {
  const reload = () => window.location.reload();
  return secondaryAction === undefined ? (
    <ErrorView detail={detail} requestId={requestId} onRetry={reload} />
  ) : (
    <ErrorView detail={detail} requestId={requestId} onRetry={reload} secondaryAction={secondaryAction} />
  );
}
