'use client';

import { Shell, type ShellLink } from '@whitebank-lending-mvp/ui';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export interface FrameShellProps {
  readonly links: readonly { readonly label: string; readonly href: string }[];
  readonly user: { readonly name: string; readonly role: string };
  readonly signOut: () => Promise<void>;
  readonly children: ReactNode;
}

function isCurrent(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Marks the link of the page that is open; the server frame cannot know the address. */
export function FrameShell({ links, user, signOut, children }: FrameShellProps) {
  const pathname = usePathname();
  const marked: ShellLink[] = links.map((link) => ({ ...link, current: isCurrent(pathname, link.href) }));
  return (
    <Shell consoleName="Staff console" links={marked} user={user} signOut={signOut} pathname={pathname}>
      {children}
    </Shell>
  );
}
