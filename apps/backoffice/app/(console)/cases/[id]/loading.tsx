import { CasePageSkeleton } from '@whitebank-lending-mvp/ui';

/** The shell is drawn by the layout; this stands in for the case page (console-ux: Loading keeps the layout). */
export default function Loading() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-8 md:p-0">
      <CasePageSkeleton />
    </main>
  );
}
