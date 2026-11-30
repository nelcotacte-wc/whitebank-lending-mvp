'use client';

import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from '../primitives/button';

export interface ConfirmDialogProps {
  /** Whether the dialog is showing. The owner decides: Confirm and Cancel only report the choice. */
  readonly open: boolean;
  readonly title: string;
  /** What the person is about to do, in full, for example the terms of a loan. */
  readonly children: ReactNode;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  /** The confirm button's style. Use 'destructive' for an action that refuses or reverses a case. */
  readonly confirmVariant?: 'primary' | 'destructive';
  /** True while the confirmed request is in flight: Confirm is disabled and shows `pendingLabel`, so it cannot send twice. */
  readonly pending?: boolean;
  /** Confirm's text while `pending`. */
  readonly pendingLabel?: string;
  /** Called when Confirm is pressed. The owner sends the request and closes the dialog. */
  readonly onConfirm: () => void;
  /** Called for Cancel, for Esc and for a click on the backdrop. Nothing was sent. */
  readonly onCancel: () => void;
}

/**
 * A confirmation before a consequential action, on the native `<dialog>` element so the browser
 * brings the focus trap, Esc and the backdrop (no extra library). Focus starts on Cancel, the
 * safe choice, and returns to the control that opened the dialog when it closes.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  confirmVariant = 'primary',
  pending = false,
  pendingLabel = 'Working…',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) {
      return undefined;
    }
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => {
      if (dialog.open) {
        dialog.close();
      }
      if (opener?.isConnected) {
        opener.focus();
      }
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-11/12 max-w-[30rem] overflow-y-auto rounded-lg border border-border bg-card p-0 text-card-foreground shadow-overlay backdrop:bg-foreground/55"
      onCancel={(event) => {
        // Esc: the owner closes the dialog by setting `open` to false, so the browser must not.
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        // The dialog has no padding of its own, so a click on the dialog element itself is a click on the backdrop.
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      {open ? (
        <div className="flex flex-col gap-3 p-5 sm:p-6">
          <h2 id={titleId} className="break-words font-display text-[21px] font-bold leading-tight">
            {title}
          </h2>
          <div id={bodyId} className="flex min-w-0 flex-col gap-2 break-words text-[15px] leading-[1.55]">
            {children}
          </div>
          {/* Cancel is first in the DOM and on screen at every width: no reversed order at any breakpoint. */}
          <div className="mt-2 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
            <Button ref={cancelRef} type="button" variant="default" className="min-w-32 flex-1" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button type="button" variant={confirmVariant} className="min-w-32 flex-1" disabled={pending} onClick={onConfirm}>
              {pending ? pendingLabel : confirmLabel}
            </Button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
