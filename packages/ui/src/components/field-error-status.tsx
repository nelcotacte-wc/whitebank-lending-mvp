/** "2 fields need attention." for n field errors, and null for none. */
export function fieldErrorSummary(count: number): string | null {
  if (count < 1) {
    return null;
  }
  return count === 1 ? '1 field needs attention.' : `${count} fields need attention.`;
}

/**
 * The one polite announcement of how many fields need attention. The `aria-live` container is in
 * the page from the first render, so a screen reader hears the sentence when it is added. The
 * sentence is a `role="status"` and never a `role="alert"`: the sign-in helper in e2e reads
 * `form [role="alert"]` as a refusal. The field messages stay quiet, each tied to its field with
 * `aria-describedby`.
 */
export function FieldErrorStatus({ count }: { readonly count: number }) {
  const summary = fieldErrorSummary(count);
  return (
    <div aria-live="polite" aria-atomic="true">
      {summary ? (
        <p role="status" className="sr-only">
          {summary}
        </p>
      ) : null}
    </div>
  );
}
