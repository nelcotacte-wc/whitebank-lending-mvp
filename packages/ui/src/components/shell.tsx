'use client';

import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { BrandMark } from './brand-mark';
import { ConfirmDialog } from './confirm-dialog';
import { ITEMS_NOT_IN_RELEASE } from './items-not-in-release';

export interface ShellLink {
  readonly label: string;
  readonly href: string;
  readonly current?: boolean;
}

export interface ShellProps {
  readonly consoleName: 'Staff console' | 'Admin console';
  readonly links: readonly ShellLink[];
  readonly user: { readonly name: string; readonly role: string };
  /** A Server Action that ends the session and redirects to the sign-in page. */
  readonly signOut: () => Promise<void>;
  readonly itemsNotInRelease?: readonly string[];
  /** The open address. The layout outlives client-side navigation, so a new value closes the phone menu. */
  readonly pathname?: string;
  readonly children: ReactNode;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/**
 * The frame around every signed-in console page. One structure serves both widths: from 768 px (md) the
 * panel is a 248 px side panel; below it the panel is a 60 px top bar whose "Menu" button opens the rest.
 * The page keeps its own single main landmark (every page already renders one), so the shell draws a plain content wrapper beside the navigation and no alert.
 */
export function Shell({ consoleName, links, user, signOut, itemsNotInRelease = ITEMS_NOT_IN_RELEASE, pathname, children }: ShellProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const signOutFormRef = useRef<HTMLFormElement>(null);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);

  // Close on a new address by adjusting state while rendering (no effect, so no extra render pass).
  const [shownPathname, setShownPathname] = useState(pathname);
  if (shownPathname !== pathname) {
    setShownPathname(pathname);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && open) {
      setOpen(false);
      buttonRef.current?.focus();
    }
  }

  return (
    <div className="min-h-screen md:flex">
      <aside onKeyDown={onKeyDown} className="border-b border-border bg-card md:sticky md:top-0 md:flex md:h-screen md:w-[248px] md:flex-none md:flex-col md:gap-5 md:overflow-y-auto md:border-b-0 md:border-r md:px-4 md:py-5">
        <div className="flex h-[60px] items-center justify-between pl-4 pr-2 md:h-auto md:justify-start md:p-0 md:px-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark className="size-7 text-base md:size-8 md:text-[17px]" />
            <div className="flex min-w-0 flex-col">
              <span className="font-display text-base font-bold leading-tight md:text-[17px] md:leading-[1.1]">WhiteBank</span>
              <span className="text-xs font-semibold text-muted-foreground md:text-[12.5px]">{consoleName}</span>
            </div>
          </div>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen((value) => !value)}
            className={cn(
              'inline-flex min-h-touch items-center gap-2 rounded-md border px-3 text-sm font-bold md:hidden',
              open ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground',
              FOCUS,
            )}
          >
            <span aria-hidden="true" className="flex flex-col gap-[3px]">
              <span className="h-0.5 w-4 rounded-[1px] bg-current" />
              <span className="h-0.5 w-4 rounded-[1px] bg-current" />
              <span className="h-0.5 w-4 rounded-[1px] bg-current" />
            </span>
            Menu
          </button>
        </div>

        <p className="border-t border-secondary bg-muted px-4 py-1.5 text-xs font-semibold text-muted-foreground md:m-0 md:mx-1 md:self-start md:rounded-sm md:border md:border-border md:bg-transparent md:px-2 md:py-[3px]">
          Prototype: services are simulated
        </p>

        <div
          id={menuId}
          className={cn(
            'flex-col gap-1 border-t border-secondary px-3 pb-4 pt-3 shadow-menu',
            'md:flex md:flex-1 md:gap-5 md:border-t-0 md:p-0 md:shadow-none',
            open ? 'flex' : 'hidden',
          )}
        >
          <nav aria-label="Main" className="flex flex-col gap-1">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                aria-current={link.current ? 'page' : undefined}
                onClick={() => setOpen(false)}
                className={cn(
                  'flex min-h-12 items-center rounded-md px-3 text-[15px] no-underline md:min-h-touch md:text-[14.5px]',
                  link.current ? 'bg-muted font-extrabold text-foreground' : 'font-semibold text-foreground hover:bg-background md:text-muted-foreground md:hover:text-foreground',
                  FOCUS,
                )}
              >
                {link.label}
              </a>
            ))}
          </nav>

          {itemsNotInRelease.length > 0 ? (
            <section aria-labelledby={`${menuId}-not-built`} className="mt-2 flex flex-col gap-2 border-t border-secondary px-3 pt-3 md:mt-0 md:gap-0.5 md:px-0">
              <h2 id={`${menuId}-not-built`} className="text-[12.5px] font-bold text-muted-foreground md:px-3 md:pb-1.5">
                Not in this release
              </h2>
              <ul role="list" className="flex flex-col gap-2 md:gap-0.5">
                {itemsNotInRelease.map((item) => (
                  <li key={item} className="text-sm font-semibold text-muted-foreground md:px-3 md:py-1.5 md:text-[13.5px]">
                    {item}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-secondary px-3 pt-3.5 md:mt-auto md:flex-col md:flex-nowrap md:items-start md:px-1 md:pt-4">
            <span className="basis-full text-[13px] text-muted-foreground">Signed in as</span>
            <span className="min-w-0 break-words text-[15px] font-bold">{user.name}</span>
            <span className="max-w-full break-words rounded-sm bg-muted px-2 py-[3px] text-[12.5px] font-semibold">{user.role}</span>
            <form ref={signOutFormRef} action={signOut} className="mt-1.5 basis-full self-stretch">
              <button
                type="button"
                onClick={() => setConfirmingSignOut(true)}
                className={cn(
                  'inline-flex min-h-touch w-full items-center justify-center rounded-md border border-border bg-card text-sm font-bold text-foreground hover:bg-muted',
                  FOCUS,
                )}
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>

      {/* One dialog for both layouts, outside the aside so Esc in it never reaches the menu's key handler. */}
      <ConfirmDialog
        open={confirmingSignOut}
        title="Sign out?"
        confirmLabel="Sign out"
        onCancel={() => setConfirmingSignOut(false)}
        onConfirm={() => {
          setConfirmingSignOut(false);
          signOutFormRef.current?.requestSubmit();
        }}
      >
        <p>You will need to sign in again to use the console.</p>
      </ConfirmDialog>

      <div data-shell-content className="flex min-w-0 flex-1 flex-col gap-6 px-4 pb-14 pt-5 md:px-11 md:pt-11">{children}</div>
    </div>
  );
}
