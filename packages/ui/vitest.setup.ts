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

// jsdom lacks the pointer-capture, scrollIntoView and ResizeObserver APIs that the styled select list (Radix Select) calls.
if (typeof window !== 'undefined') {
  const missing: Record<string, () => unknown> = {
    hasPointerCapture: () => false,
    setPointerCapture: () => undefined,
    releasePointerCapture: () => undefined,
    scrollIntoView: () => undefined,
  };
  for (const [name, value] of Object.entries(missing)) {
    if (!(name in window.Element.prototype)) {
      Object.defineProperty(window.Element.prototype, name, { value, writable: true, configurable: true });
    }
  }
  if (!('ResizeObserver' in window)) {
    Object.defineProperty(window, 'ResizeObserver', {
      value: class ResizeObserver {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
      writable: true,
      configurable: true,
    });
  }
}
