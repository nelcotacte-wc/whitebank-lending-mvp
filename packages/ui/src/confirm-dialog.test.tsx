import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './components/confirm-dialog';

/** A form button that asks before it sends, the way the case page panels use the dialog. */
function Harness({ onSend }: { readonly onSend: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAsking(true)}>
        Send
      </button>
      <ConfirmDialog
        open={asking}
        title="Send this?"
        confirmLabel="Yes, send"
        onConfirm={() => {
          setAsking(false);
          onSend();
        }}
        onCancel={() => setAsking(false)}
      >
        <p>Approve ₱120,000.00 over 36 months?</p>
      </ConfirmDialog>
    </>
  );
}

describe('ConfirmDialog', () => {
  it('shows nothing until it is opened', () => {
    render(<Harness onSend={vi.fn()} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Approve ₱120,000.00 over 36 months?')).not.toBeInTheDocument();
  });

  it('shows its title and body in a modal dialog named by the title', async () => {
    const user = userEvent.setup();
    render(<Harness onSend={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Send' }));

    const dialog = screen.getByRole('dialog', { name: 'Send this?' });
    expect(dialog).toHaveAccessibleDescription('Approve ₱120,000.00 over 36 months?');
  });

  it('sends once when Confirm is pressed, and closes', async () => {
    const onSend = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSend={onSend} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await user.click(screen.getByRole('button', { name: 'Yes, send' }));

    expect(onSend).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends nothing when Cancel is pressed, and closes', async () => {
    const onSend = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSend={onSend} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends nothing when Esc cancels the dialog, and closes', async () => {
    const onSend = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSend={onSend} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    // A browser turns Esc into a cancelable "cancel" event on the dialog.
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);

    expect(cancel.defaultPrevented).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends nothing when the backdrop is clicked', async () => {
    const onSend = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSend={onSend} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await user.click(screen.getByRole('dialog'));

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not close when the text inside the dialog is clicked', async () => {
    const user = userEvent.setup();
    render(<Harness onSend={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await user.click(screen.getByText('Approve ₱120,000.00 over 36 months?'));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('puts focus on Cancel, the safe choice, when it opens', async () => {
    const user = userEvent.setup();
    render(<Harness onSend={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('returns focus to the button that opened it after Cancel', async () => {
    const user = userEvent.setup();
    render(<Harness onSend={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Send' })).toHaveFocus();
  });

  it('returns focus to the button that opened it after Esc', async () => {
    const user = userEvent.setup();
    render(<Harness onSend={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));

    expect(screen.getByRole('button', { name: 'Send' })).toHaveFocus();
  });

  it('scrolls long content inside the dialog instead of running off a short phone screen', async () => {
    const user = userEvent.setup();
    render(<Harness onSend={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('max-h-[calc(100dvh-2rem)]');
    expect(dialog).toHaveClass('overflow-y-auto');
  });

  it('uses the given button labels', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Open</button>
        <ConfirmDialog open title="Return the case?" confirmLabel="Return" cancelLabel="Keep it" onConfirm={vi.fn()} onCancel={vi.fn()}>
          <p>Body</p>
        </ConfirmDialog>
      </>,
    );

    expect(screen.getByRole('button', { name: 'Keep it' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return' })).toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Return' })).toHaveFocus();
  });
});

describe('ConfirmDialog button order and style', () => {
  function openDialog(confirmVariant?: 'primary' | 'destructive') {
    render(
      <ConfirmDialog
        open
        title="Decline this case?"
        confirmLabel="Decline"
        {...(confirmVariant ? { confirmVariant } : {})}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      >
        <p>Body</p>
      </ConfirmDialog>,
    );
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const confirm = screen.getByRole('button', { name: 'Decline' });
    return { cancel, confirm };
  }

  it('Cancel first at phone width: Cancel is the first button in reading order and focus starts on it', () => {
    const { cancel, confirm } = openDialog();

    const buttons = within(screen.getByRole('dialog')).getAllByRole('button');
    expect(buttons[0]).toBe(cancel);
    expect(buttons[1]).toBe(confirm);
    expect(cancel).toHaveFocus();
  });

  it('Cancel first on screen at every width: the wrapper uses no reversed order at any breakpoint', () => {
    const { cancel } = openDialog();

    const wrapper = cancel.parentElement;
    expect(wrapper?.className).not.toMatch(/reverse/);
    expect(wrapper).toHaveClass('flex-col');
    expect(wrapper).toHaveClass('sm:flex-row');
  });

  it('Cancel first at desktop width: Cancel comes before the destructive confirm button, and focus is on Cancel', () => {
    const { cancel, confirm } = openDialog('destructive');

    expect(cancel.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cancel).toHaveFocus();
    expect(confirm).toHaveClass('bg-destructive');
    expect(confirm).toHaveClass('text-destructive-foreground');
  });

  it('keeps the primary style for the confirm button unless it is told otherwise', () => {
    const { confirm } = openDialog();

    expect(confirm).toHaveClass('bg-primary');
    expect(confirm).not.toHaveClass('bg-destructive');
  });
});

describe('ConfirmDialog while pending', () => {
  it('disables Confirm and shows the pending label, and enables it again when the request is over', () => {
    const onConfirm = vi.fn();
    const props = { open: true, title: 'Send this?', confirmLabel: 'Yes, send', onConfirm, onCancel: vi.fn() };
    const { rerender } = render(
      <ConfirmDialog {...props} pending pendingLabel="Sending…">
        <p>Body</p>
      </ConfirmDialog>,
    );

    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Yes, send' })).not.toBeInTheDocument();

    rerender(
      <ConfirmDialog {...props} pending={false}>
        <p>Body</p>
      </ConfirmDialog>,
    );

    expect(screen.getByRole('button', { name: 'Yes, send' })).toBeEnabled();
  });

  it('keeps Cancel usable while pending', () => {
    render(
      <ConfirmDialog open pending title="Send this?" confirmLabel="Yes, send" onConfirm={vi.fn()} onCancel={vi.fn()}>
        <p>Body</p>
      </ConfirmDialog>,
    );

    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });
});
