export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-3xl p-4 sm:p-8" aria-busy="true">
      <p role="status" className="text-xl font-semibold text-muted-foreground">
        Loading…
      </p>
    </main>
  );
}
