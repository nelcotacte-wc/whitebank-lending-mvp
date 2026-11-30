'use client';

import { ADMIN_ITEMS_NOT_IN_RELEASE, Shell, type ShellLink } from '@whitebank-lending-mvp/ui';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export interface ConsoleShellProps {
  readonly user: { readonly name: string; readonly role: string };
  readonly signOut: () => Promise<void>;
  readonly children: ReactNode;
}

/** Marks the page open now; any other address (Page not found) marks nothing as current. */
export function ConsoleShell({ user, signOut, children }: ConsoleShellProps) {
  const pathname = usePathname();
  const links: readonly ShellLink[] = [
    { label: 'Simulated services', href: '/', current: pathname === '/' },
    { label: 'Users and roles', href: '/users', current: pathname === '/users' },
    { label: 'Credit policy', href: '/credit-policy', current: pathname === '/credit-policy' },
  ];
  return (
    <Shell consoleName="Admin console" links={links} itemsNotInRelease={ADMIN_ITEMS_NOT_IN_RELEASE} user={user} signOut={signOut} pathname={pathname}>
      {children}
    </Shell>
  );
}
