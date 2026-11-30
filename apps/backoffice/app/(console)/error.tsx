'use client';

import { ErrorView } from '@whitebank-lending-mvp/ui';

/** Next.js 16.3+ passes `retry`, which re-fetches and re-renders the segment. */
export default function ConsoleError({ retry }: { readonly error: unknown; readonly retry: () => void }) {
  return (
    <ErrorView
      detail="Something went wrong while loading this page. Try again."
      onRetry={retry}
      secondaryAction={{ href: '/cases', label: 'Back to cases' }}
    />
  );
}
