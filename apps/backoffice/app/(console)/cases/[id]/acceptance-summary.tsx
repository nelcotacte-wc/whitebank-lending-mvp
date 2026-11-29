import type { AcceptanceView } from '@whitebank-lending-mvp/core/api';
import { formatInstant, SimulatedNote } from '@whitebank-lending-mvp/ui';

/**
 * The borrower's acceptance as the case records it: who accepted, who recorded it, the signature reference
 * labelled as simulated, and when it was signed.
 */
export function AcceptanceSummary({ acceptance }: { readonly acceptance: AcceptanceView }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="break-words font-semibold">
        Accepted by {acceptance.acceptedByName}, recorded by {acceptance.recordedBy.displayName}
      </p>
      <SimulatedNote>{acceptance.signatureProvider}</SimulatedNote>
      <p className="break-words text-sm">
        Signature reference <span className="font-medium">{acceptance.signatureReference}</span>
      </p>
      <p className="break-words text-sm text-muted-foreground">
        {acceptance.recordedBy.displayName} ({acceptance.recordedBy.roleLabel}) ·{' '}
        <time dateTime={acceptance.signedAt} className="font-mono">{formatInstant(acceptance.signedAt)}</time>
      </p>
    </div>
  );
}
