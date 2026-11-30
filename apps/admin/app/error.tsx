'use client';

import { ErrorView } from '@whitebank-lending-mvp/ui';

/** The backstop for an error the console frame cannot catch (a bug while reading the session). */
export default function RootError({ retry }: { readonly error: unknown; readonly retry: () => void }) {
  return <ErrorView detail="Something went wrong while loading this page. Try again." onRetry={retry} />;
}
