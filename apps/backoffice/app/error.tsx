'use client';

import { ErrorView } from '@whitebank-lending-mvp/ui';

/** Backstop for an error outside the console pages' own boundary. Next.js 16.3+ passes `retry`. */
export default function RootError({ retry }: { readonly error: unknown; readonly retry: () => void }) {
  return (
    <ErrorView
      detail="Something went wrong while loading this page. Try again."
      onRetry={retry}
      secondaryAction={{ href: '/cases', label: 'Back to cases' }}
    />
  );
}
