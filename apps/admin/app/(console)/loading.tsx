import { ServicesSkeleton } from '@whitebank-lending-mvp/ui';

/**
 * The shell is drawn by the layout but renders no main; this stands in for the Simulated services page and supplies
 * the single main landmark (console-ux: Loading keeps the layout).
 */
export default function Loading() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-8 md:p-0">
      <ServicesSkeleton />
    </main>
  );
}
