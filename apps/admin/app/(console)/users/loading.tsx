import { ReadOnlyPageSkeleton } from '@whitebank-lending-mvp/ui';

/** Stands in for the Users and roles page and supplies the single main landmark while it loads. */
export default function Loading() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-8 md:p-0">
      <ReadOnlyPageSkeleton rows={4} />
    </main>
  );
}
