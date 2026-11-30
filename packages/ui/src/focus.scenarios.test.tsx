import { type ApplicationFormOptions } from '@whitebank-lending-mvp/core/api';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';
import { ConfirmDialog } from './components/confirm-dialog';
import { ErrorView } from './components/error-view';
import { Shell } from './components/shell';
import { NotAllowedView } from './components/not-allowed-view';
import { SignInForm } from './components/sign-in-form';

// console-ux "Focus is visible on every link and control": every focusable element that these views render
// carries the shared ring (2 px, offset, ring colour), whichever component made it. jsdom paints no focus, so
// the ring classes are what can be checked here; the colours are checked by styles.contrast.test.ts.

const RING = ['focus-visible:ring-2', 'focus-visible:ring-ring', 'focus-visible:ring-offset-2'] as const;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]):not([aria-hidden="true"]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function describeElement(element: Element): string {
  const label = element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40) ?? '';
  const name = element.getAttribute('name');
  return `<${element.tagName.toLowerCase()}${name ? ` name=${name}` : ''}> ${label}`;
}

/** Focusable elements in the document that lack any part of the shared ring. */
function withoutRing(): string[] {
  return [...document.querySelectorAll(FOCUSABLE)]
    .filter((element) => !RING.every((name) => element.classList.contains(name)))
    .map(describeElement);
}

function focusable(): Element[] {
  return [...document.querySelectorAll(FOCUSABLE)];
}

const OPTIONS: ApplicationFormOptions = {
  applicants: [{ id: '11111111-1111-4111-8111-111111111111', displayName: 'Joel Reyes', customerReference: 'SYN-0002' }],
  product: {
    code: 'personal_loan',
    name: 'Personal loan',
    version: 1,
    label: 'Personal loan v1',
    minAmount: '20000.00',
    maxAmount: '500000.00',
    minTenorMonths: 6,
    maxTenorMonths: 36,
  },
};

afterEach(cleanup);

describe('console-ux: Keyboard focus on a text link (every control)', () => {
  it('the new application form: every field, checkbox, select, button and the duplicate link carry the ring', () => {
    render(
      <ApplicationForm
        options={OPTIONS}
        idempotencyKey="33333333-3333-4333-8333-333333333333"
        action={vi.fn()}
        initialState={{
          ...INITIAL_APPLICATION_FORM_STATE,
          problem: { message: 'Joel Reyes already has an open application (APP-1002).', openApplicationId: 'case-1002' },
        }}
      />,
    );

    expect(focusable().length).toBeGreaterThan(8);
    expect(withoutRing()).toEqual([]);
  });

  it('the sign-in form: email, password and the sign-in button carry the ring', () => {
    render(<SignInForm title="Staff console" action={vi.fn()} />);

    expect(focusable()).toHaveLength(3);
    expect(withoutRing()).toEqual([]);
  });

  it('the shell: each navigation link, the menu button and the sign-out button carry the ring', () => {
    render(
      <Shell
        consoleName="Staff console"
        links={[
          { label: 'Case list', href: '/cases', current: true },
          { label: 'New application', href: '/applications/new' },
        ]}
        user={{ name: 'Paolo Tan', role: 'Loan officer' }}
        signOut={vi.fn()}
      >
        <main />
      </Shell>,
    );

    expect(focusable().map((element) => element.textContent)).toEqual([
      'Menu',
      'Case list',
      'New application',
      'Sign out',
    ]);
    expect(withoutRing()).toEqual([]);
  });

  it('the not-allowed page: the back link carries the ring', () => {
    render(<NotAllowedView detail="Your role cannot open this page." />);

    expect(focusable()).toHaveLength(1);
    expect(withoutRing()).toEqual([]);
  });

  it('the error page: both the "Try again" link and the "Try again" button carry the ring', () => {
    render(<ErrorView detail="The API did not answer." retryHref="/cases" />);
    expect(focusable()).toHaveLength(1);
    expect(withoutRing()).toEqual([]);
    cleanup();

    render(<ErrorView detail="The API did not answer." onRetry={vi.fn()} />);
    expect(focusable()).toHaveLength(1);
    expect(withoutRing()).toEqual([]);
  });

  it('an open confirmation: Cancel and the confirm button, destructive or not, carry the ring', () => {
    for (const confirmVariant of ['primary', 'destructive'] as const) {
      render(
        <ConfirmDialog open title="Decline this case?" confirmLabel="Confirm decline" confirmVariant={confirmVariant} onConfirm={vi.fn()} onCancel={vi.fn()}>
          <p>Body</p>
        </ConfirmDialog>,
      );

      expect(focusable()).toHaveLength(2);
      expect(withoutRing()).toEqual([]);
      cleanup();
    }
  });
});
