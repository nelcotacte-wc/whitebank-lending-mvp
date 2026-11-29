import '@testing-library/jest-dom/vitest';

// jsdom has no showModal() or close() on <dialog>. These stand-ins keep the parts the tests rely on:
// the `open` attribute (which shows and hides the content) and the `close` event. Some test files
// run in a node environment, which has no DOM at all.
if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement): void {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement): void {
    if (this.hasAttribute('open')) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    }
  };
}
